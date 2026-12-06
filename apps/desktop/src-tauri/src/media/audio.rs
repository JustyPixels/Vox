use std::{
    collections::VecDeque,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use cpal::{
    SampleFormat, StreamConfig,
    traits::{DeviceTrait, HostTrait, StreamTrait},
};
use tauri::{AppHandle, Emitter};
use tokio::sync::{RwLock, mpsc};
use vox_protocol::{AudioDeviceDto, AudioDeviceListDto, AudioLevelEvent, VoiceSettingsDto};

use crate::media::{
    codec::{encode_pcmu, resample_mono},
    dsp::AudioDspProcessor,
};

const MAX_PLAYBACK_SAMPLES: usize = 48_000 / 2;

#[must_use]
pub fn list_audio_devices() -> AudioDeviceListDto {
    let host = cpal::default_host();
    let default_in = host.default_input_device().and_then(|d| d.name().ok());
    let default_out = host.default_output_device().and_then(|d| d.name().ok());

    let inputs = host
        .input_devices()
        .map(|devs| {
            devs.filter_map(|d| d.name().ok())
                .map(|name| AudioDeviceDto {
                    is_default: default_in.as_deref() == Some(name.as_str()),
                    id: name.clone(),
                    name,
                })
                .collect()
        })
        .unwrap_or_default();

    let outputs = host
        .output_devices()
        .map(|devs| {
            devs.filter_map(|d| d.name().ok())
                .map(|name| AudioDeviceDto {
                    is_default: default_out.as_deref() == Some(name.as_str()),
                    id: name.clone(),
                    name,
                })
                .collect()
        })
        .unwrap_or_default();

    AudioDeviceListDto { inputs, outputs }
}

pub struct AudioEngineHandle {
    stop_flag: Arc<AtomicBool>,
}

impl AudioEngineHandle {
    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::SeqCst);
    }
}

impl Drop for AudioEngineHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Clone)]
pub struct AudioPipelineConfig {
    pub app: Option<AppHandle>,
    pub settings: Arc<RwLock<VoiceSettingsDto>>,
    pub muted: Arc<AtomicBool>,
    pub deafened: Arc<AtomicBool>,
    pub ptt_active: Arc<AtomicBool>,
    pub loopback_enabled: bool,
    pub playback_buffer: Arc<Mutex<VecDeque<f32>>>,
    pub outbound_pcmu_tx: Option<mpsc::Sender<Vec<u8>>>,
}

/// Spawns a dedicated OS thread owning `cpal` input/output streams (safe on `!Send` backends).
pub fn start_audio_pipeline(cfg: AudioPipelineConfig) -> Result<AudioEngineHandle, String> {
    let host = cpal::default_host();
    let settings_snapshot = cfg.settings.blocking_read().clone();

    let input_device = if let Some(ref wanted) = settings_snapshot.input_device {
        host.input_devices()
            .ok()
            .and_then(|mut devs| devs.find(|d| d.name().ok().as_deref() == Some(wanted.as_str())))
            .or_else(|| host.default_input_device())
    } else {
        host.default_input_device()
    };

    let output_device = if let Some(ref wanted) = settings_snapshot.output_device {
        host.output_devices()
            .ok()
            .and_then(|mut devs| devs.find(|d| d.name().ok().as_deref() == Some(wanted.as_str())))
            .or_else(|| host.default_output_device())
    } else {
        host.default_output_device()
    };

    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);

    std::thread::spawn(move || {
        let mut _streams: Vec<cpal::Stream> = Vec::new();
        let playback_buf = Arc::clone(&cfg.playback_buffer);
        let settings_for_out = Arc::clone(&cfg.settings);
        let deafened_for_out = Arc::clone(&cfg.deafened);

        // Start output playback stream if available
        if let Some(out_dev) = output_device
            && let Ok(supported) = out_dev.default_output_config()
        {
            let channels = usize::from(supported.channels()).max(1);
            let stream_cfg: StreamConfig = supported.config();
            let err_fn = |err| tracing::warn!(?err, "cpal output stream error");
            let out_stream = match supported.sample_format() {
                SampleFormat::F32 => out_dev.build_output_stream(
                    &stream_cfg,
                    move |data: &mut [f32], _| {
                        let gain = settings_for_out
                            .try_read()
                            .map(|s| s.output_gain)
                            .unwrap_or(1.0);
                        let is_deaf = deafened_for_out.load(Ordering::Relaxed);
                        let mut buf = match playback_buf.lock() {
                            Ok(g) => g,
                            Err(p) => p.into_inner(),
                        };
                        for frame in data.chunks_mut(channels) {
                            let sample = if is_deaf {
                                let _ = buf.pop_front();
                                0.0
                            } else {
                                buf.pop_front().unwrap_or(0.0) * gain
                            };
                            for ch in frame.iter_mut() {
                                *ch = sample;
                            }
                        }
                    },
                    err_fn,
                    None,
                ),
                _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
            };
            if let Ok(stream) = out_stream
                && stream.play().is_ok()
            {
                _streams.push(stream);
            }
        }

        // Start input capture stream if available
        if let Some(in_dev) = input_device
            && let Ok(supported) = in_dev.default_input_config()
        {
            let in_rate = supported.sample_rate().0;
            let in_channels = usize::from(supported.channels()).max(1);
            let stream_cfg: StreamConfig = supported.config();
            let mut dsp = AudioDspProcessor::default();
            let mut accum_8k: Vec<f32> = Vec::with_capacity(320);
            let mut last_emit = Instant::now();
            let playback_for_in = Arc::clone(&cfg.playback_buffer);
            let settings_for_in = Arc::clone(&cfg.settings);
            let muted_for_in = Arc::clone(&cfg.muted);
            let ptt_for_in = Arc::clone(&cfg.ptt_active);
            let app_for_in = cfg.app.clone();
            let outbound_tx = cfg.outbound_pcmu_tx.clone();
            let loopback = cfg.loopback_enabled;

            let err_fn = |err| tracing::warn!(?err, "cpal input stream error");
            let in_stream = match supported.sample_format() {
                SampleFormat::F32 => in_dev.build_input_stream(
                    &stream_cfg,
                    move |data: &[f32], _| {
                        let mut mono = Vec::with_capacity(data.len() / in_channels);
                        for frame in data.chunks(in_channels) {
                            let sum: f32 = frame.iter().sum();
                            mono.push(sum / in_channels as f32);
                        }

                        let s = settings_for_in
                            .try_read()
                            .map(|g| g.clone())
                            .unwrap_or_default();
                        let (level_db, vad_speaking) = dsp.process_capture_frame(
                            &mut mono,
                            s.input_gain,
                            s.vad_threshold_db,
                            s.noise_gate_enabled,
                            s.agc_enabled,
                        );

                        let is_muted = muted_for_in.load(Ordering::Relaxed);
                        let gate_open = if is_muted {
                            false
                        } else if s.input_mode == "ptt" {
                            ptt_for_in.load(Ordering::Relaxed)
                        } else {
                            vad_speaking
                        };

                        if let Some(ref app) = app_for_in
                            && last_emit.elapsed() >= Duration::from_millis(60)
                        {
                            last_emit = Instant::now();
                            let _ = app.emit(
                                "vox://audio-level",
                                AudioLevelEvent {
                                    level_db,
                                    speaking: gate_open,
                                    loopback_active: loopback,
                                },
                            );
                        }

                        if loopback && gate_open {
                            let mut pb = match playback_for_in.lock() {
                                Ok(g) => g,
                                Err(p) => p.into_inner(),
                            };
                            for &sample in &mono {
                                if pb.len() >= MAX_PLAYBACK_SAMPLES {
                                    pb.pop_front();
                                }
                                pb.push_back(sample);
                            }
                        }

                        if let Some(ref tx) = outbound_tx {
                            let resampled = resample_mono(&mono, in_rate, 8_000);
                            if gate_open {
                                accum_8k.extend(resampled);
                            } else {
                                accum_8k.extend(std::iter::repeat_n(0.0_f32, resampled.len()));
                            }
                            while accum_8k.len() >= 160 {
                                let frame: Vec<f32> = accum_8k.drain(..160).collect();
                                let pcmu = encode_pcmu(&frame);
                                let _ = tx.try_send(pcmu);
                            }
                        }
                    },
                    err_fn,
                    None,
                ),
                _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
            };

            if let Ok(stream) = in_stream
                && stream.play().is_ok()
            {
                _streams.push(stream);
            }
        }

        while !thread_stop.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(40));
        }
    });

    Ok(AudioEngineHandle { stop_flag })
}

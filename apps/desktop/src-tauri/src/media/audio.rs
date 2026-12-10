use std::{
    collections::VecDeque,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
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
    pub settings_snapshot: VoiceSettingsDto,
    pub muted: Arc<AtomicBool>,
    pub deafened: Arc<AtomicBool>,
    pub ptt_active: Arc<AtomicBool>,
    pub loopback_enabled: bool,
    pub playback_buffer: Arc<Mutex<VecDeque<f32>>>,
    pub output_sample_rate: Arc<AtomicU32>,
    pub outbound_pcmu_tx: Option<mpsc::Sender<Vec<u8>>>,
}

fn fill_output_f32(
    data: &mut [f32],
    channels: usize,
    playback_buf: &Arc<Mutex<VecDeque<f32>>>,
    settings_for_out: &Arc<RwLock<VoiceSettingsDto>>,
    deafened_for_out: &Arc<AtomicBool>,
) {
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
            (buf.pop_front().unwrap_or(0.0) * gain).clamp(-1.0, 1.0)
        };
        for ch in frame.iter_mut() {
            *ch = sample;
        }
    }
}

fn fill_output_i16(
    data: &mut [i16],
    channels: usize,
    playback_buf: &Arc<Mutex<VecDeque<f32>>>,
    settings_for_out: &Arc<RwLock<VoiceSettingsDto>>,
    deafened_for_out: &Arc<AtomicBool>,
) {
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
            0_i16
        } else {
            let s = (buf.pop_front().unwrap_or(0.0) * gain).clamp(-1.0, 1.0);
            (s * f32::from(i16::MAX)) as i16
        };
        for ch in frame.iter_mut() {
            *ch = sample;
        }
    }
}

fn fill_output_u16(
    data: &mut [u16],
    channels: usize,
    playback_buf: &Arc<Mutex<VecDeque<f32>>>,
    settings_for_out: &Arc<RwLock<VoiceSettingsDto>>,
    deafened_for_out: &Arc<AtomicBool>,
) {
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
            u16::MAX / 2
        } else {
            let s = (buf.pop_front().unwrap_or(0.0) * gain).clamp(-1.0, 1.0);
            ((s + 1.0) * 0.5 * f32::from(u16::MAX)).round() as u16
        };
        for ch in frame.iter_mut() {
            *ch = sample;
        }
    }
}

struct InputProcessorState {
    in_rate: u32,
    in_channels: usize,
    dsp: AudioDspProcessor,
    accum_8k: Vec<f32>,
    last_emit: Instant,
    playback_for_in: Arc<Mutex<VecDeque<f32>>>,
    output_sample_rate: Arc<AtomicU32>,
    settings_for_in: Arc<RwLock<VoiceSettingsDto>>,
    muted_for_in: Arc<AtomicBool>,
    ptt_for_in: Arc<AtomicBool>,
    app_for_in: Option<AppHandle>,
    outbound_tx: Option<mpsc::Sender<Vec<u8>>>,
    loopback: bool,
}

impl InputProcessorState {
    fn process_mono(&mut self, mut mono: Vec<f32>) {
        let s = self
            .settings_for_in
            .try_read()
            .map(|g| g.clone())
            .unwrap_or_default();
        let (level_db, vad_speaking) = self.dsp.process_capture_frame(
            &mut mono,
            self.in_rate,
            s.input_gain,
            s.vad_threshold_db,
            s.rnnoise_enabled,
            s.noise_gate_enabled,
            s.agc_enabled,
        );

        let is_muted = self.muted_for_in.load(Ordering::Relaxed);
        let gate_open = if is_muted {
            false
        } else if s.input_mode == "ptt" {
            self.ptt_for_in.load(Ordering::Relaxed)
        } else {
            vad_speaking
        };

        if let Some(ref app) = self.app_for_in
            && self.last_emit.elapsed() >= Duration::from_millis(60)
        {
            self.last_emit = Instant::now();
            let _ = app.emit(
                "vox://audio-level",
                AudioLevelEvent {
                    level_db,
                    speaking: gate_open,
                    loopback_active: self.loopback,
                },
            );
        }

        if self.loopback && gate_open {
            let out_rate = self.output_sample_rate.load(Ordering::Relaxed).max(8_000);
            let samples = resample_mono(&mono, self.in_rate, out_rate);
            let mut pb = match self.playback_for_in.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            for sample in samples {
                if pb.len() >= MAX_PLAYBACK_SAMPLES {
                    pb.pop_front();
                }
                pb.push_back(sample);
            }
        }

        if let Some(ref tx) = self.outbound_tx {
            let resampled = resample_mono(&mono, self.in_rate, 8_000);
            if gate_open {
                self.accum_8k.extend(resampled);
            } else {
                self.accum_8k
                    .extend(std::iter::repeat_n(0.0_f32, resampled.len()));
            }
            while self.accum_8k.len() >= 160 {
                let frame: Vec<f32> = self.accum_8k.drain(..160).collect();
                let pcmu = encode_pcmu(&frame);
                let _ = tx.try_send(pcmu);
            }
        }
    }
}

/// Spawns a dedicated OS thread owning `cpal` input/output streams (safe on `!Send` backends).
/// Note: must NEVER call `.blocking_read()` on Tokio locks because callers run on Tokio tasks.
pub fn start_audio_pipeline(cfg: AudioPipelineConfig) -> Result<AudioEngineHandle, String> {
    let host = cpal::default_host();
    let settings_snapshot = cfg.settings_snapshot.clone();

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
        if let Some(out_dev) = output_device {
            let out_name = out_dev.name().unwrap_or_else(|_| String::from("default"));
            match out_dev.default_output_config() {
                Ok(supported) => {
                    let out_rate = supported.sample_rate().0;
                    cfg.output_sample_rate.store(out_rate, Ordering::Relaxed);
                    let channels = usize::from(supported.channels()).max(1);
                    let format = supported.sample_format();
                    let stream_cfg: StreamConfig = supported.config();
                    let err_fn = |err| tracing::warn!(?err, "cpal output stream error");

                    let out_stream = match format {
                        SampleFormat::F32 => {
                            let pb = Arc::clone(&playback_buf);
                            let so = Arc::clone(&settings_for_out);
                            let df = Arc::clone(&deafened_for_out);
                            out_dev.build_output_stream(
                                &stream_cfg,
                                move |data: &mut [f32], _| {
                                    fill_output_f32(data, channels, &pb, &so, &df);
                                },
                                err_fn,
                                None,
                            )
                        }
                        SampleFormat::I16 => {
                            let pb = Arc::clone(&playback_buf);
                            let so = Arc::clone(&settings_for_out);
                            let df = Arc::clone(&deafened_for_out);
                            out_dev.build_output_stream(
                                &stream_cfg,
                                move |data: &mut [i16], _| {
                                    fill_output_i16(data, channels, &pb, &so, &df);
                                },
                                err_fn,
                                None,
                            )
                        }
                        SampleFormat::U16 => {
                            let pb = Arc::clone(&playback_buf);
                            let so = Arc::clone(&settings_for_out);
                            let df = Arc::clone(&deafened_for_out);
                            out_dev.build_output_stream(
                                &stream_cfg,
                                move |data: &mut [u16], _| {
                                    fill_output_u16(data, channels, &pb, &so, &df);
                                },
                                err_fn,
                                None,
                            )
                        }
                        _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
                    };

                    match out_stream {
                        Ok(stream) => {
                            if let Err(err) = stream.play() {
                                tracing::warn!(?err, %out_name, "failed to start output stream");
                            } else {
                                tracing::info!(%out_name, out_rate, channels, ?format, "cpal output stream started");
                                _streams.push(stream);
                            }
                        }
                        Err(err) => {
                            tracing::warn!(?err, %out_name, ?format, "failed to build output stream");
                        }
                    }
                }
                Err(err) => {
                    tracing::warn!(?err, %out_name, "failed to get default output config");
                }
            }
        } else {
            tracing::warn!("no audio output device available");
        }

        // Start input capture stream if available
        if let Some(in_dev) = input_device {
            let in_name = in_dev.name().unwrap_or_else(|_| String::from("default"));
            match in_dev.default_input_config() {
                Ok(supported) => {
                    let in_rate = supported.sample_rate().0;
                    let in_channels = usize::from(supported.channels()).max(1);
                    let format = supported.sample_format();
                    let stream_cfg: StreamConfig = supported.config();
                    let state = Arc::new(Mutex::new(InputProcessorState {
                        in_rate,
                        in_channels,
                        dsp: AudioDspProcessor::default(),
                        accum_8k: Vec::with_capacity(320),
                        last_emit: Instant::now(),
                        playback_for_in: Arc::clone(&cfg.playback_buffer),
                        output_sample_rate: Arc::clone(&cfg.output_sample_rate),
                        settings_for_in: Arc::clone(&cfg.settings),
                        muted_for_in: Arc::clone(&cfg.muted),
                        ptt_for_in: Arc::clone(&cfg.ptt_active),
                        app_for_in: cfg.app.clone(),
                        outbound_tx: cfg.outbound_pcmu_tx.clone(),
                        loopback: cfg.loopback_enabled,
                    }));

                    let err_fn = |err| tracing::warn!(?err, "cpal input stream error");
                    let in_stream = match format {
                        SampleFormat::F32 => {
                            let st = Arc::clone(&state);
                            in_dev.build_input_stream(
                                &stream_cfg,
                                move |data: &[f32], _| {
                                    if let Ok(mut guard) = st.lock() {
                                        let ch = guard.in_channels;
                                        let mut mono = Vec::with_capacity(data.len() / ch);
                                        for frame in data.chunks(ch) {
                                            let sum: f32 = frame.iter().sum();
                                            mono.push(sum / ch as f32);
                                        }
                                        guard.process_mono(mono);
                                    }
                                },
                                err_fn,
                                None,
                            )
                        }
                        SampleFormat::I16 => {
                            let st = Arc::clone(&state);
                            in_dev.build_input_stream(
                                &stream_cfg,
                                move |data: &[i16], _| {
                                    if let Ok(mut guard) = st.lock() {
                                        let ch = guard.in_channels;
                                        let mut mono = Vec::with_capacity(data.len() / ch);
                                        for frame in data.chunks(ch) {
                                            let sum: f32 = frame
                                                .iter()
                                                .map(|&s| f32::from(s) / f32::from(i16::MAX))
                                                .sum();
                                            mono.push(sum / ch as f32);
                                        }
                                        guard.process_mono(mono);
                                    }
                                },
                                err_fn,
                                None,
                            )
                        }
                        SampleFormat::U16 => {
                            let st = Arc::clone(&state);
                            in_dev.build_input_stream(
                                &stream_cfg,
                                move |data: &[u16], _| {
                                    if let Ok(mut guard) = st.lock() {
                                        let ch = guard.in_channels;
                                        let mut mono = Vec::with_capacity(data.len() / ch);
                                        for frame in data.chunks(ch) {
                                            let sum: f32 = frame
                                                .iter()
                                                .map(|&s| {
                                                    (f32::from(s) / f32::from(u16::MAX)) * 2.0 - 1.0
                                                })
                                                .sum();
                                            mono.push(sum / ch as f32);
                                        }
                                        guard.process_mono(mono);
                                    }
                                },
                                err_fn,
                                None,
                            )
                        }
                        _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
                    };

                    match in_stream {
                        Ok(stream) => {
                            if let Err(err) = stream.play() {
                                tracing::warn!(?err, %in_name, "failed to start input stream");
                            } else {
                                tracing::info!(%in_name, in_rate, in_channels, ?format, "cpal input stream started");
                                _streams.push(stream);
                            }
                        }
                        Err(err) => {
                            tracing::warn!(?err, %in_name, ?format, "failed to build input stream");
                        }
                    }
                }
                Err(err) => {
                    tracing::warn!(?err, %in_name, "failed to get default input config");
                }
            }
        } else {
            tracing::warn!("no audio input device available");
        }

        while !thread_stop.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(40));
        }
    });

    Ok(AudioEngineHandle { stop_flag })
}

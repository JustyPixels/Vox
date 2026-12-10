use nnnoiseless::DenoiseState;

use crate::media::codec::resample_mono;

const RNNOISE_FRAME_SIZE: usize = DenoiseState::FRAME_SIZE; // 480 samples @ 48 kHz (10 ms)

pub struct AudioDspProcessor {
    hold_frames_remaining: u32,
    agc_gain: f32,
    denoiser: Box<DenoiseState<'static>>,
    rnnoise_in: Vec<f32>,
    rnnoise_out: Vec<f32>,
}

impl std::fmt::Debug for AudioDspProcessor {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AudioDspProcessor")
            .field("hold_frames_remaining", &self.hold_frames_remaining)
            .field("agc_gain", &self.agc_gain)
            .finish_non_exhaustive()
    }
}

impl Default for AudioDspProcessor {
    fn default() -> Self {
        Self {
            hold_frames_remaining: 0,
            agc_gain: 1.0,
            denoiser: DenoiseState::new(),
            rnnoise_in: Vec::with_capacity(RNNOISE_FRAME_SIZE * 2),
            rnnoise_out: Vec::with_capacity(RNNOISE_FRAME_SIZE * 2),
        }
    }
}

impl AudioDspProcessor {
    #[must_use]
    pub fn compute_level_db(samples: &[f32]) -> f32 {
        if samples.is_empty() {
            return -90.0;
        }
        let sum_sq: f32 = samples.iter().map(|s| s * s).sum();
        let rms = (sum_sq / samples.len() as f32).sqrt();
        if rms <= 1e-5 {
            -90.0
        } else {
            (20.0 * rms.log10()).clamp(-90.0, 0.0)
        }
    }

    fn apply_rnnoise(&mut self, samples: &mut Vec<f32>, sample_rate: u32) {
        if samples.is_empty() || sample_rate == 0 {
            return;
        }

        let is_48k = sample_rate == 48_000;
        let samples_48k = if is_48k {
            std::mem::take(samples)
        } else {
            resample_mono(samples, sample_rate, 48_000)
        };

        for s in samples_48k {
            self.rnnoise_in.push((s * 32768.0).clamp(-32768.0, 32767.0));
        }

        let mut in_frame = [0.0_f32; RNNOISE_FRAME_SIZE];
        let mut out_frame = [0.0_f32; RNNOISE_FRAME_SIZE];
        while self.rnnoise_in.len() >= RNNOISE_FRAME_SIZE {
            in_frame.copy_from_slice(&self.rnnoise_in[..RNNOISE_FRAME_SIZE]);
            self.rnnoise_in.drain(..RNNOISE_FRAME_SIZE);
            self.denoiser.process_frame(&mut out_frame, &in_frame);
            for &s in &out_frame {
                self.rnnoise_out.push((s / 32768.0).clamp(-1.0, 1.0));
            }
        }

        if is_48k {
            let take_len = self.rnnoise_out.len();
            *samples = self.rnnoise_out.drain(..take_len).collect();
        } else {
            let take_len = self.rnnoise_out.len();
            let denoised_48k: Vec<f32> = self.rnnoise_out.drain(..take_len).collect();
            *samples = resample_mono(&denoised_48k, 48_000, sample_rate);
        }
    }

    /// Applies input gain, optional RNNoise suppression, AGC/noise gate, and computes VAD speaking state.
    #[allow(clippy::too_many_arguments)]
    pub fn process_capture_frame(
        &mut self,
        samples: &mut Vec<f32>,
        sample_rate: u32,
        input_gain: f32,
        vad_threshold_db: f32,
        rnnoise_enabled: bool,
        noise_gate_enabled: bool,
        agc_enabled: bool,
    ) -> (f32, bool) {
        for s in samples.iter_mut() {
            *s = (*s * input_gain).clamp(-1.0, 1.0);
        }

        if rnnoise_enabled {
            self.apply_rnnoise(samples, sample_rate);
        }

        if agc_enabled && !samples.is_empty() {
            let peak = samples.iter().fold(0.0_f32, |acc, &s| acc.max(s.abs()));
            if peak > 0.01 {
                let target_gain = (0.65 / peak).clamp(0.5, 4.0);
                self.agc_gain = self.agc_gain * 0.9 + target_gain * 0.1;
            }
            for s in samples.iter_mut() {
                *s = (*s * self.agc_gain).tanh();
            }
        }

        let level_db = Self::compute_level_db(samples);
        let speaking = if level_db >= vad_threshold_db {
            self.hold_frames_remaining = 12;
            true
        } else if self.hold_frames_remaining > 0 {
            self.hold_frames_remaining -= 1;
            true
        } else {
            false
        };

        if noise_gate_enabled && !speaking {
            samples.fill(0.0);
        }

        (level_db, speaking)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vad_gates_silence_and_passes_loud_signal() {
        let mut dsp = AudioDspProcessor::default();
        let mut quiet = vec![0.0001_f32; 160];
        let (db_quiet, speaking_quiet) =
            dsp.process_capture_frame(&mut quiet, 48_000, 1.0, -45.0, false, true, false);
        assert!(db_quiet < -45.0);
        assert!(!speaking_quiet);
        assert!(quiet.iter().all(|&s| s == 0.0));

        let mut loud = vec![0.2_f32; 160];
        let (db_loud, speaking_loud) =
            dsp.process_capture_frame(&mut loud, 48_000, 1.0, -45.0, false, true, true);
        assert!(db_loud > -20.0);
        assert!(speaking_loud);
    }

    #[test]
    fn rnnoise_processes_480_sample_frames_cleanly() {
        let mut dsp = AudioDspProcessor::default();
        let mut frame: Vec<f32> = (0..480).map(|i| ((i as f32 * 0.05).sin()) * 0.25).collect();
        let (_db, _speaking) =
            dsp.process_capture_frame(&mut frame, 48_000, 1.0, -45.0, true, false, false);
        assert_eq!(frame.len(), 480);
        assert!(frame.iter().all(|s| s.is_finite()));
    }
}

#[derive(Debug, Clone)]
pub struct AudioDspProcessor {
    hold_frames_remaining: u32,
    agc_gain: f32,
}

impl Default for AudioDspProcessor {
    fn default() -> Self {
        Self {
            hold_frames_remaining: 0,
            agc_gain: 1.0,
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

    /// Applies input gain, optional AGC/noise gate, and computes VAD speaking state.
    pub fn process_capture_frame(
        &mut self,
        samples: &mut [f32],
        input_gain: f32,
        vad_threshold_db: f32,
        noise_gate_enabled: bool,
        agc_enabled: bool,
    ) -> (f32, bool) {
        for s in samples.iter_mut() {
            *s = (*s * input_gain).clamp(-1.0, 1.0);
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
            dsp.process_capture_frame(&mut quiet, 1.0, -45.0, true, false);
        assert!(db_quiet < -45.0);
        assert!(!speaking_quiet);
        assert!(quiet.iter().all(|&s| s == 0.0));

        let mut loud = vec![0.2_f32; 160];
        let (db_loud, speaking_loud) = dsp.process_capture_frame(&mut loud, 1.0, -45.0, true, true);
        assert!(db_loud > -20.0);
        assert!(speaking_loud);
    }
}

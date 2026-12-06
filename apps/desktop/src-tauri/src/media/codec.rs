const BIAS: i16 = 0x84;
const CLIP: i16 = 32635;

/// Encodes a 16-bit signed linear PCM sample into ITU-T G.711 u-law.
#[must_use]
pub fn linear_to_ulaw(mut sample: i16) -> u8 {
    let sign = if sample < 0 {
        sample = sample.saturating_neg();
        0x80_u8
    } else {
        0x00_u8
    };
    if sample > CLIP {
        sample = CLIP;
    }
    sample = sample.saturating_add(BIAS);

    let mut exponent = 7_u8;
    let mut exp_mask = 0x4000_i16;
    while (sample & exp_mask) == 0 && exponent > 0 {
        exponent -= 1;
        exp_mask >>= 1;
    }

    let mantissa = ((sample >> (exponent + 3)) & 0x0F) as u8;
    !(sign | (exponent << 4) | mantissa)
}

/// Decodes an ITU-T G.711 u-law byte into a 16-bit signed linear PCM sample.
#[must_use]
pub fn ulaw_to_linear(u_val: u8) -> i16 {
    let u = !u_val;
    let sign = u & 0x80;
    let exponent = (u >> 4) & 0x07;
    let mantissa = i16::from(u & 0x0F);
    let mut sample = ((mantissa << 3) + BIAS) << exponent;
    sample -= BIAS;
    if sign != 0 { -sample } else { sample }
}

/// Linearly resamples mono f32 PCM samples between `src_rate` and `dst_rate`.
#[must_use]
pub fn resample_mono(input: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if input.is_empty() || src_rate == 0 || dst_rate == 0 {
        return Vec::new();
    }
    if src_rate == dst_rate {
        return input.to_vec();
    }
    let out_len = ((input.len() as u64 * u64::from(dst_rate)) / u64::from(src_rate)) as usize;
    if out_len == 0 {
        return Vec::new();
    }
    let ratio = src_rate as f64 / dst_rate as f64;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let s0 = input.get(idx).copied().unwrap_or(0.0);
        let s1 = input.get(idx + 1).copied().unwrap_or(s0);
        out.push(s0 + (s1 - s0) * frac);
    }
    out
}

pub fn encode_pcmu(samples: &[f32]) -> Vec<u8> {
    samples
        .iter()
        .map(|&s| {
            let clamped = (s.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16;
            linear_to_ulaw(clamped)
        })
        .collect()
}

pub fn decode_pcmu(bytes: &[u8]) -> Vec<f32> {
    bytes
        .iter()
        .map(|&b| f32::from(ulaw_to_linear(b)) / f32::from(i16::MAX))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ulaw_roundtrip_preserves_sign_and_range() {
        for sample in [-24000_i16, -4096, -256, 0, 256, 4096, 24000] {
            let encoded = linear_to_ulaw(sample);
            let decoded = ulaw_to_linear(encoded);
            assert!(
                (sample - decoded).abs() < 800,
                "sample={sample} decoded={decoded}"
            );
        }
    }

    #[test]
    fn resamples_48khz_to_8khz_and_back() {
        let input = vec![0.25_f32; 480];
        let down = resample_mono(&input, 48_000, 8_000);
        assert_eq!(down.len(), 80);
        let up = resample_mono(&down, 8_000, 48_000);
        assert_eq!(up.len(), 480);
        assert!((up[10] - 0.25).abs() < 1e-4);
    }
}

import { useThemeStore } from "../stores/themeStore";

let activeRingtoneTimer: ReturnType<typeof setInterval> | null = null;
let activeRingtoneCtx: AudioContext | null = null;

function areUiSoundsEnabled(): boolean {
  try {
    return useThemeStore.getState().uiSoundsEnabled;
  } catch {
    return true;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.08,
  type: OscillatorType = "sine",
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t = ctx.currentTime + startOffset;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

function withTempContext(
  fn: (ctx: AudioContext) => void,
  closeDelayMs = 380,
  ignoreUiToggle = false,
): void {
  if (!ignoreUiToggle && !areUiSoundsEnabled()) return;
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    const ctx = new window.AudioContext();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    fn(ctx);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, closeDelayMs);
  } catch {
    // Ignore autoplay/headless restrictions
  }
}

export function playNotificationSound(): void {
  withTempContext(
    (ctx) => {
      playTone(ctx, 783.99, 0, 0.12, 0.07, "triangle");
      playTone(ctx, 1046.5, 0.09, 0.18, 0.07, "sine");
    },
    450,
    true,
  );
}

export function playCallJoinSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 523.25, 0, 0.1, 0.07, "sine");
    playTone(ctx, 659.25, 0.08, 0.14, 0.07, "sine");
  });
}

export function playCallLeaveSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 587.33, 0, 0.1, 0.07, "sine");
    playTone(ctx, 440.0, 0.08, 0.16, 0.07, "sine");
  });
}

export function playMuteSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 493.88, 0, 0.07, 0.055, "triangle");
    playTone(ctx, 349.23, 0.055, 0.09, 0.055, "sine");
  }, 260);
}

export function playUnmuteSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 392.0, 0, 0.07, 0.055, "sine");
    playTone(ctx, 587.33, 0.055, 0.09, 0.055, "triangle");
  }, 260);
}

export function playDeafenSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 440.0, 0, 0.08, 0.06, "triangle");
    playTone(ctx, 293.66, 0.07, 0.12, 0.06, "sine");
  }, 300);
}

export function playUndeafenSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 329.63, 0, 0.08, 0.06, "sine");
    playTone(ctx, 659.25, 0.07, 0.12, 0.06, "triangle");
  }, 300);
}

export function playCameraOnSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 698.46, 0, 0.06, 0.05, "sine");
    playTone(ctx, 932.33, 0.05, 0.09, 0.05, "sine");
  }, 250);
}

export function playCameraOffSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 783.99, 0, 0.06, 0.045, "sine");
    playTone(ctx, 523.25, 0.05, 0.09, 0.045, "sine");
  }, 250);
}

export function playScreenShareStartSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 523.25, 0, 0.07, 0.06, "triangle");
    playTone(ctx, 659.25, 0.06, 0.07, 0.06, "triangle");
    playTone(ctx, 1046.5, 0.12, 0.13, 0.06, "sine");
  }, 340);
}

export function playScreenShareStopSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 783.99, 0, 0.07, 0.055, "triangle");
    playTone(ctx, 493.88, 0.07, 0.12, 0.055, "sine");
  }, 300);
}

export function playMessageSendSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 622.25, 0, 0.05, 0.035, "sine");
    playTone(ctx, 830.61, 0.03, 0.06, 0.03, "sine");
  }, 180);
}

export function playUiClickSound(): void {
  withTempContext((ctx) => {
    playTone(ctx, 680, 0, 0.035, 0.025, "sine");
  }, 120);
}

export function startIncomingRingtone(): void {
  stopIncomingRingtone();
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    const ctx = new window.AudioContext();
    activeRingtoneCtx = ctx;

    // Warm low-pass filter so the marimba/bell ringtone sounds smooth & Discord-like
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2600, ctx.currentTime);
    filter.connect(ctx.destination);

    const playBellNote = (freq: number, offset: number, duration: number, vol: number) => {
      const t = ctx.currentTime + offset;
      const oscMain = ctx.createOscillator();
      const oscShimmer = ctx.createOscillator();
      const gain = ctx.createGain();
      const shimmerGain = ctx.createGain();

      oscMain.type = "triangle";
      oscMain.frequency.setValueAtTime(freq, t);

      oscShimmer.type = "sine";
      oscShimmer.frequency.setValueAtTime(freq * 2, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      shimmerGain.gain.setValueAtTime(0.0001, t);
      shimmerGain.gain.exponentialRampToValueAtTime(vol * 0.25, t + 0.01);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, t + duration * 0.55);

      oscMain.connect(gain);
      oscShimmer.connect(shimmerGain);
      shimmerGain.connect(gain);
      gain.connect(filter);

      oscMain.start(t);
      oscShimmer.start(t);
      oscMain.stop(t + duration + 0.02);
      oscShimmer.stop(t + duration + 0.02);
    };

    const playRingPattern = () => {
      if (!activeRingtoneCtx) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      // Soft B-minor / D-major pentatonic marimba motif (B4 -> D5 -> F#5 -> B5 -> A5 -> F#5 -> D5 -> E5)
      playBellNote(246.94, 0.0, 0.9, 0.035); // gentle B3 pad
      playBellNote(493.88, 0.0, 0.22, 0.085); // B4
      playBellNote(587.33, 0.16, 0.22, 0.085); // D5
      playBellNote(739.99, 0.32, 0.24, 0.09); // F#5
      playBellNote(987.77, 0.48, 0.34, 0.095); // B5
      playBellNote(880.0, 0.82, 0.22, 0.08); // A5
      playBellNote(739.99, 0.98, 0.22, 0.08); // F#5
      playBellNote(587.33, 1.14, 0.26, 0.08); // D5
      playBellNote(659.25, 1.32, 0.42, 0.085); // E5
    };

    playRingPattern();
    activeRingtoneTimer = setInterval(playRingPattern, 2700);
  } catch {
    // Ignore
  }
}

export function stopIncomingRingtone(): void {
  if (activeRingtoneTimer) {
    clearInterval(activeRingtoneTimer);
    activeRingtoneTimer = null;
  }
  if (activeRingtoneCtx) {
    void activeRingtoneCtx.close().catch(() => {});
    activeRingtoneCtx = null;
  }
}

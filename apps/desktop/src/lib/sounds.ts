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

    const playRingPattern = () => {
      if (!activeRingtoneCtx) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      // Gentle Discord-like melodic arpeggio
      playTone(ctx, 587.33, 0.0, 0.16, 0.09, "triangle");
      playTone(ctx, 739.99, 0.14, 0.16, 0.09, "triangle");
      playTone(ctx, 880.0, 0.28, 0.2, 0.09, "sine");
      playTone(ctx, 1174.66, 0.44, 0.28, 0.08, "sine");
    };

    playRingPattern();
    activeRingtoneTimer = setInterval(playRingPattern, 2100);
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

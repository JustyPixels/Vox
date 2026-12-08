let activeRingtoneTimer: ReturnType<typeof setInterval> | null = null;
let activeRingtoneCtx: AudioContext | null = null;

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
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export function playNotificationSound(): void {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    const ctx = new window.AudioContext();
    playTone(ctx, 783.99, 0, 0.12, 0.07, "triangle");
    playTone(ctx, 1046.5, 0.09, 0.18, 0.07, "sine");
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore autoplay/headless restrictions
  }
}

export function playCallJoinSound(): void {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    const ctx = new window.AudioContext();
    playTone(ctx, 523.25, 0, 0.1, 0.07, "sine");
    playTone(ctx, 659.25, 0.08, 0.14, 0.07, "sine");
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore
  }
}

export function playCallLeaveSound(): void {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    const ctx = new window.AudioContext();
    playTone(ctx, 587.33, 0, 0.1, 0.07, "sine");
    playTone(ctx, 440.0, 0.08, 0.16, 0.07, "sine");
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore
  }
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

import { isTauriRuntime, screenStartCapture, screenStopCapture } from "./ipc";
import { captureScreenStream } from "./sfuClient";

export interface NativeScreenShareOptions {
  sourceId: string;
  resolution: string;
  shareAudio: boolean;
}

function parseResolutionAndFps(resolution: string): { width: number; height: number; fps: number } {
  switch (resolution) {
    case "720p30":
      return { width: 1280, height: 720, fps: 30 };
    case "1080p60":
      return { width: 1920, height: 1080, fps: 60 };
    case "1080p30":
    default:
      return { width: 1920, height: 1080, fps: 30 };
  }
}

function toUint8Array(payload: unknown): Uint8Array | null {
  if (payload instanceof ArrayBuffer) {
    return new Uint8Array(payload);
  }
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (Array.isArray(payload)) {
    return new Uint8Array(payload as number[]);
  }
  return null;
}

let activeAudioCtx: AudioContext | null = null;
let activeCanvas: HTMLCanvasElement | null = null;
let activeDrawing = false;

async function decodeAndDrawBlob(
  blob: Blob,
  ctx2d: CanvasRenderingContext2D,
  width: number,
  height: number,
): Promise<void> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      if (activeDrawing) {
        ctx2d.drawImage(bitmap, 0, 0, width, height);
      }
      bitmap.close();
      return;
    } catch {
      // Fall back to Image + ObjectURL below
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (activeDrawing) {
          ctx2d.drawImage(img, 0, 0, width, height);
        }
        resolve();
      };
      img.onerror = () => reject(new Error("Image decode failed"));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function startNativeScreenShare(opts: NativeScreenShareOptions): Promise<MediaStream> {
  if (!isTauriRuntime()) {
    return captureScreenStream({ resolution: opts.resolution, audio: opts.shareAudio });
  }

  await stopNativeScreenShare();
  const { width, height, fps } = parseResolutionAndFps(opts.resolution);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  // WebView2/Chromium captureStream() requires the canvas to be attached to the DOM
  // and painted to reliably produce non-blank frames for WebRTC / LiveKit encoders.
  canvas.style.position = "fixed";
  canvas.style.left = "-99999px";
  canvas.style.top = "-99999px";
  canvas.style.width = "1px";
  canvas.style.height = "1px";
  canvas.style.opacity = "0.01";
  canvas.style.pointerEvents = "none";
  canvas.style.zIndex = "-1";
  document.body.appendChild(canvas);
  activeCanvas = canvas;

  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) {
    await stopNativeScreenShare();
    throw new Error("Could not initialize offscreen canvas for screen capture.");
  }

  ctx2d.fillStyle = "#0b0d12";
  ctx2d.fillRect(0, 0, width, height);

  const stream = canvas.captureStream(fps);
  const videoTrack = stream.getVideoTracks()[0];
  activeDrawing = true;

  let decoding = false;
  let pendingFrame: Uint8Array | null = null;

  const drawFrame = async (rawPayload: unknown) => {
    if (!activeDrawing) return;
    const bytes = toUint8Array(rawPayload);
    if (!bytes || bytes.byteLength === 0) return;

    if (decoding) {
      pendingFrame = bytes;
      return;
    }
    decoding = true;
    try {
      let current: Uint8Array | null = bytes;
      while (current && activeDrawing) {
        pendingFrame = null;
        const copy = new Uint8Array(current.byteLength);
        copy.set(current);
        const blob = new Blob([copy.buffer], { type: "image/jpeg" });
        await decodeAndDrawBlob(blob, ctx2d, width, height);
        if (videoTrack && activeDrawing) {
          (videoTrack as unknown as { requestFrame?: () => void }).requestFrame?.();
        }
        current = pendingFrame;
      }
    } catch {
      // Ignore transient frame decode failure
    } finally {
      decoding = false;
    }
  };

  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let nextStartTime = 0;

  if (opts.shareAudio && typeof window !== "undefined" && window.AudioContext) {
    const audioCtx = new window.AudioContext({ sampleRate: 48_000 });
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => {});
    }
    activeAudioCtx = audioCtx;
    audioDest = audioCtx.createMediaStreamDestination();
    const audioTrack = audioDest.stream.getAudioTracks()[0];
    if (audioTrack) {
      stream.addTrack(audioTrack);
    }
  }

  const handleAudioChunk = (rawPayload: unknown) => {
    if (!activeAudioCtx || !audioDest || !activeDrawing) return;
    const bytes = toUint8Array(rawPayload);
    if (!bytes) return;
    const totalFloats = Math.floor(bytes.byteLength / 4);
    const frameCount = Math.floor(totalFloats / 2);
    if (frameCount <= 0) return;

    const aligned = new Uint8Array(frameCount * 8);
    aligned.set(bytes.subarray(0, frameCount * 8));
    const interleaved = new Float32Array(aligned.buffer);
    const audioBuffer = activeAudioCtx.createBuffer(2, frameCount, 48_000);
    const left = audioBuffer.getChannelData(0);
    const right = audioBuffer.getChannelData(1);
    for (let i = 0; i < frameCount; i++) {
      left[i] = interleaved[i * 2];
      right[i] = interleaved[i * 2 + 1];
    }

    const src = activeAudioCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(audioDest);

    const now = activeAudioCtx.currentTime;
    if (nextStartTime < now || nextStartTime - now > 0.25) {
      nextStartTime = now + 0.02;
    }
    src.start(nextStartTime);
    nextStartTime += audioBuffer.duration;
  };

  await screenStartCapture(
    {
      sourceId: opts.sourceId,
      width,
      height,
      fps,
      shareAudio: opts.shareAudio,
    },
    (buf) => {
      void drawFrame(buf);
    },
    opts.shareAudio ? handleAudioChunk : undefined,
  );

  if (videoTrack) {
    videoTrack.addEventListener(
      "ended",
      () => {
        void stopNativeScreenShare();
      },
      { once: true },
    );
  }

  return stream;
}

export async function stopNativeScreenShare(): Promise<void> {
  activeDrawing = false;
  if (activeAudioCtx) {
    await activeAudioCtx.close().catch(() => {});
    activeAudioCtx = null;
  }
  if (activeCanvas) {
    activeCanvas.remove();
    activeCanvas = null;
  }
  await screenStopCapture().catch(() => {});
}

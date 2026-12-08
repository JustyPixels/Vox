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

let activeAudioCtx: AudioContext | null = null;
let activeDrawing = false;

export async function startNativeScreenShare(opts: NativeScreenShareOptions): Promise<MediaStream> {
  if (!isTauriRuntime()) {
    return captureScreenStream({ resolution: opts.resolution, audio: opts.shareAudio });
  }

  await stopNativeScreenShare();
  const { width, height, fps } = parseResolutionAndFps(opts.resolution);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) {
    throw new Error("Could not initialize offscreen canvas for screen capture.");
  }

  ctx2d.fillStyle = "#0b0d12";
  ctx2d.fillRect(0, 0, width, height);

  const stream = canvas.captureStream(fps);
  activeDrawing = true;

  let decoding = false;
  let pendingFrame: ArrayBuffer | null = null;

  const drawFrame = async (buf: ArrayBuffer) => {
    if (!activeDrawing) return;
    if (decoding) {
      pendingFrame = buf;
      return;
    }
    decoding = true;
    try {
      let current: ArrayBuffer | null = buf;
      while (current && activeDrawing) {
        pendingFrame = null;
        const blob = new Blob([current], { type: "image/jpeg" });
        const bitmap = await createImageBitmap(blob);
        if (activeDrawing) {
          ctx2d.drawImage(bitmap, 0, 0, width, height);
        }
        bitmap.close();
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

  const handleAudioChunk = (pcmBuf: ArrayBuffer) => {
    if (!activeAudioCtx || !audioDest || !activeDrawing) return;
    const totalFloats = Math.floor(pcmBuf.byteLength / 4);
    const frameCount = Math.floor(totalFloats / 2);
    if (frameCount <= 0) return;

    const interleaved = new Float32Array(pcmBuf, 0, frameCount * 2);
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

  const videoTrack = stream.getVideoTracks()[0];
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
  await screenStopCapture().catch(() => {});
}

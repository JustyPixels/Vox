import type {
  LocalTrack,
  LocalTrackPublication,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  VideoResolution,
} from "livekit-client";

export interface SfuVideoTrackInfo {
  key: string;
  participantIdentity: string;
  participantName: string;
  source: "camera" | "screen_share";
  isLocal: boolean;
  track?: LocalTrack | RemoteTrack;
  mediaStreamTrack?: MediaStreamTrack;
}

export interface SfuConnectOptions {
  canPublish: boolean;
  muted: boolean;
  deafened: boolean;
  onActiveSpeakers?: (speakerIds: string[]) => void;
  onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  onConnectionState?: (state: string) => void;
  onPingSample?: (rttMs: number) => void;
  onDisconnected?: () => void;
  onError?: (message: string) => void;
}

export interface CameraCaptureOptions {
  deviceId?: string | null;
  resolution?: string;
  simulcast?: boolean;
}

export interface ScreenCaptureOptions {
  resolution?: string;
  audio?: boolean;
  simulcast?: boolean;
  onEnded?: () => void;
}

function mapVideoPreset(resolution: string): VideoResolution {
  switch (resolution) {
    case "480p30":
      return { width: 854, height: 480, frameRate: 30 };
    case "1080p30":
      return { width: 1920, height: 1080, frameRate: 30 };
    case "1080p60":
      return { width: 1920, height: 1080, frameRate: 60 };
    case "720p30":
    default:
      return { width: 1280, height: 720, frameRate: 30 };
  }
}

function requireMediaDevices(): MediaDevices {
  if (typeof navigator === "undefined" || !navigator.mediaDevices) {
    throw new Error("Media devices API is unavailable in this window.");
  }
  return navigator.mediaDevices;
}

export async function captureCameraStream(opts?: CameraCaptureOptions): Promise<MediaStream> {
  const md = requireMediaDevices();
  if (!md.getUserMedia) {
    throw new Error("Camera capture (getUserMedia) is unavailable.");
  }
  const preset = mapVideoPreset(opts?.resolution ?? "720p30");
  const videoConstraints: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.frameRate ?? 30 },
    ...(opts?.deviceId ? { deviceId: { exact: opts.deviceId } } : {}),
  };

  try {
    return await md.getUserMedia({ video: videoConstraints, audio: false });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      return await md.getUserMedia({ video: true, audio: false });
    }
    throw err;
  }
}

export async function captureScreenStream(opts?: ScreenCaptureOptions): Promise<MediaStream> {
  const md = requireMediaDevices();
  if (!md.getDisplayMedia) {
    throw new Error("Screen sharing (getDisplayMedia) is unavailable in this runtime.");
  }
  const preset = mapVideoPreset(opts?.resolution ?? "1080p30");
  const videoConstraints: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.frameRate ?? 30 },
  };

  try {
    return await md.getDisplayMedia({
      video: videoConstraints,
      audio: opts?.audio ?? true,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "AbortError" || name === "NotAllowedError") {
      throw err;
    }
    if (opts?.audio ?? true) {
      return await md.getDisplayMedia({ video: true, audio: false });
    }
    throw err;
  }
}

export function isUserCancelledCapture(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === "AbortError" || err.name === "NotAllowedError";
  }
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name: unknown }).name);
    return name === "AbortError" || name === "NotAllowedError";
  }
  return false;
}

class LiveKitSfuClient {
  private room: Room | null = null;
  private audioElements = new Map<
    string,
    { identity: string; isScreenAudio: boolean; el: HTMLAudioElement }
  >();
  private volumes = new Map<string, number>();
  private screenAudioVolumes = new Map<string, number>();
  private videoTracks = new Map<string, SfuVideoTrackInfo>();
  private onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private deafened = false;

  private pendingCamera: { stream: MediaStream; opts?: CameraCaptureOptions } | null = null;
  private pendingScreen: { stream: MediaStream; opts?: ScreenCaptureOptions } | null = null;
  private activeCameraStream: MediaStream | null = null;
  private activeScreenStream: MediaStream | null = null;

  async connect(url: string, token: string, opts: SfuConnectOptions): Promise<void> {
    await this.disconnect(false);
    this.deafened = opts.deafened;
    this.onVideoTracksChanged = opts.onVideoTracksChanged;

    const { Room, RoomEvent, Track } = await import("livekit-client");

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });

    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      opts.onConnectionState?.(String(state));
    });

    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      opts.onActiveSpeakers?.(speakers.map((p) => p.identity));
    });

    room.on(
      RoomEvent.TrackSubscribed,
      (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Audio) {
          const isScreenAudio = pub.source === Track.Source.ScreenShareAudio;
          const el = track.attach() as HTMLAudioElement;
          el.autoplay = true;
          el.muted = this.deafened;
          const vol =
            (isScreenAudio
              ? this.screenAudioVolumes.get(participant.identity)
              : this.volumes.get(participant.identity)) ?? 1.0;
          el.volume = Math.max(0, Math.min(1, vol));
          const audioKey = `${participant.identity}:${pub.trackSid}`;
          this.audioElements.set(audioKey, {
            identity: participant.identity,
            isScreenAudio,
            el,
          });
          document.body.appendChild(el);
        } else if (track.kind === Track.Kind.Video) {
          const source: "camera" | "screen_share" =
            pub.source === Track.Source.ScreenShare ? "screen_share" : "camera";
          const key = `${participant.identity}:${source}`;
          this.videoTracks.set(key, {
            key,
            participantIdentity: participant.identity,
            participantName: participant.name || participant.identity,
            source,
            isLocal: false,
            track,
          });
          this.emitVideoTracks();
        }
      },
    );

    room.on(
      RoomEvent.TrackUnsubscribed,
      (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Audio) {
          track.detach().forEach((el) => el.remove());
          this.audioElements.delete(`${participant.identity}:${pub.trackSid}`);
        } else if (track.kind === Track.Kind.Video) {
          const source: "camera" | "screen_share" =
            pub.source === Track.Source.ScreenShare ? "screen_share" : "camera";
          this.videoTracks.delete(`${participant.identity}:${source}`);
          this.emitVideoTracks();
        }
      },
    );

    room.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
      if (pub.kind === Track.Kind.Video && pub.track) {
        const source: "camera" | "screen_share" =
          pub.source === Track.Source.ScreenShare ? "screen_share" : "camera";
        const key = `local:${source}`;
        this.videoTracks.set(key, {
          key,
          participantIdentity: room.localParticipant.identity,
          participantName: room.localParticipant.name || "You",
          source,
          isLocal: true,
          track: pub.track,
        });
        this.emitVideoTracks();
      }
    });

    room.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
      if (pub.kind === Track.Kind.Video) {
        const source: "camera" | "screen_share" =
          pub.source === Track.Source.ScreenShare ? "screen_share" : "camera";
        this.videoTracks.delete(`local:${source}`);
        this.emitVideoTracks();
      }
    });

    room.on(RoomEvent.Disconnected, () => {
      this.cleanupAllMedia(true);
      opts.onDisconnected?.();
    });

    await room.connect(url, token);
    this.room = room;
    this.startPingLoop(opts.onPingSample);

    if (opts.canPublish && !opts.muted && !opts.deafened) {
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
      } catch (err) {
        opts.onError?.(
          err instanceof Error
            ? `Microphone failed: ${err.message}`
            : "Failed to enable microphone.",
        );
      }
    }

    if (this.pendingCamera) {
      const pending = this.pendingCamera;
      this.pendingCamera = null;
      await this.publishCameraStream(pending.stream, pending.opts).catch((err) => {
        opts.onError?.(err instanceof Error ? err.message : "Failed to publish camera.");
      });
    }

    if (this.pendingScreen) {
      const pending = this.pendingScreen;
      this.pendingScreen = null;
      await this.publishScreenStream(pending.stream, pending.opts).catch((err) => {
        opts.onError?.(err instanceof Error ? err.message : "Failed to publish screen share.");
      });
    }
  }

  setPendingLocalCamera(stream: MediaStream, opts?: CameraCaptureOptions): void {
    this.clearPendingLocalCamera();
    this.pendingCamera = { stream, opts };
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      this.videoTracks.set("local:camera", {
        key: "local:camera",
        participantIdentity: "local",
        participantName: "You",
        source: "camera",
        isLocal: true,
        mediaStreamTrack: videoTrack,
      });
      this.emitVideoTracks();
    }
  }

  clearPendingLocalCamera(): void {
    if (this.pendingCamera) {
      this.pendingCamera.stream.getTracks().forEach((t) => t.stop());
      this.pendingCamera = null;
    }
    if (this.videoTracks.get("local:camera")?.mediaStreamTrack) {
      this.videoTracks.delete("local:camera");
      this.emitVideoTracks();
    }
  }

  setPendingLocalScreen(stream: MediaStream, opts?: ScreenCaptureOptions): void {
    this.clearPendingLocalScreen();
    this.pendingScreen = { stream, opts };
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      if (opts?.onEnded) {
        videoTrack.addEventListener("ended", () => opts.onEnded?.(), { once: true });
      }
      this.videoTracks.set("local:screen_share", {
        key: "local:screen_share",
        participantIdentity: "local",
        participantName: "You",
        source: "screen_share",
        isLocal: true,
        mediaStreamTrack: videoTrack,
      });
      this.emitVideoTracks();
    }
  }

  clearPendingLocalScreen(): void {
    if (this.pendingScreen) {
      this.pendingScreen.stream.getTracks().forEach((t) => t.stop());
      this.pendingScreen = null;
    }
    if (this.videoTracks.get("local:screen_share")?.mediaStreamTrack) {
      this.videoTracks.delete("local:screen_share");
      this.emitVideoTracks();
    }
  }

  async publishCameraStream(stream: MediaStream, opts?: CameraCaptureOptions): Promise<void> {
    if (!this.room) {
      this.setPendingLocalCamera(stream, opts);
      return;
    }
    await this.unpublishBySource("camera");
    const { Track } = await import("livekit-client");
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("No video track returned by camera.");
    }
    this.activeCameraStream = stream;
    await this.room.localParticipant.publishTrack(videoTrack, {
      source: Track.Source.Camera,
      simulcast: opts?.simulcast ?? true,
    });
  }

  async publishScreenStream(stream: MediaStream, opts?: ScreenCaptureOptions): Promise<void> {
    if (!this.room) {
      this.setPendingLocalScreen(stream, opts);
      return;
    }
    await this.unpublishBySource("screen_share");
    const { Track } = await import("livekit-client");
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("No video track returned by screen share.");
    }
    if (opts?.onEnded) {
      videoTrack.addEventListener("ended", () => opts.onEnded?.(), { once: true });
    }
    this.activeScreenStream = stream;
    await this.room.localParticipant.publishTrack(videoTrack, {
      source: Track.Source.ScreenShare,
      simulcast: false,
    });
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) {
      await this.room.localParticipant.publishTrack(audioTrack, {
        source: Track.Source.ScreenShareAudio,
      });
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setMicrophoneEnabled(!muted && !this.deafened);
  }

  async setDeafened(deafened: boolean, muted: boolean): Promise<void> {
    this.deafened = deafened;
    for (const entry of this.audioElements.values()) {
      entry.el.muted = deafened;
    }
    if (this.room) {
      await this.room.localParticipant.setMicrophoneEnabled(!deafened && !muted);
    }
  }

  async setCameraEnabled(enabled: boolean, opts?: CameraCaptureOptions): Promise<void> {
    if (!enabled) {
      this.clearPendingLocalCamera();
      await this.unpublishBySource("camera");
      return;
    }
    const stream = await captureCameraStream(opts);
    await this.publishCameraStream(stream, opts);
  }

  async setScreenShareEnabled(enabled: boolean, opts?: ScreenCaptureOptions): Promise<void> {
    if (!enabled) {
      this.clearPendingLocalScreen();
      await this.unpublishBySource("screen_share");
      return;
    }
    const stream = await captureScreenStream(opts);
    await this.publishScreenStream(stream, opts);
  }

  private async unpublishBySource(source: "camera" | "screen_share"): Promise<void> {
    if (source === "camera") {
      this.activeCameraStream?.getTracks().forEach((t) => t.stop());
      this.activeCameraStream = null;
    } else {
      this.activeScreenStream?.getTracks().forEach((t) => t.stop());
      this.activeScreenStream = null;
    }
    if (this.room) {
      const { Track } = await import("livekit-client");
      const targetSources =
        source === "camera"
          ? [Track.Source.Camera]
          : [Track.Source.ScreenShare, Track.Source.ScreenShareAudio];
      for (const pub of this.room.localParticipant.trackPublications.values()) {
        if (targetSources.includes(pub.source) && pub.track) {
          await this.room.localParticipant.unpublishTrack(pub.track, true);
        }
      }
    }
    this.videoTracks.delete(`local:${source}`);
    this.emitVideoTracks();
  }

  setParticipantVolume(identity: string, gain: number): void {
    const clamped = Math.max(0, Math.min(1, gain));
    this.volumes.set(identity, clamped);
    for (const entry of this.audioElements.values()) {
      if (entry.identity === identity && !entry.isScreenAudio) {
        entry.el.volume = clamped;
      }
    }
  }

  setScreenAudioVolume(identity: string, gain: number): void {
    const clamped = Math.max(0, Math.min(1, gain));
    this.screenAudioVolumes.set(identity, clamped);
    for (const entry of this.audioElements.values()) {
      if (entry.identity === identity && entry.isScreenAudio) {
        entry.el.volume = clamped;
      }
    }
  }

  async disconnect(clearPending = true): Promise<void> {
    const existing = this.room;
    this.room = null;
    if (existing) {
      await existing.disconnect();
    }
    this.cleanupAllMedia(clearPending);
  }

  private emitVideoTracks(): void {
    this.onVideoTracksChanged?.(Array.from(this.videoTracks.values()));
  }

  private startPingLoop(onPingSample?: (rttMs: number) => void): void {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (!onPingSample) return;
    this.statsTimer = setInterval(() => {
      const room = this.room as unknown as {
        engine?: {
          pcManager?: {
            publisher?: { getStats?: () => Promise<RTCStatsReport> };
            subscriber?: { getStats?: () => Promise<RTCStatsReport> };
          };
        };
      } | null;
      const transport = room?.engine?.pcManager?.subscriber ?? room?.engine?.pcManager?.publisher;
      if (!transport?.getStats) return;
      void transport
        .getStats()
        .then((stats) => {
          let rttMs: number | null = null;
          stats.forEach((raw) => {
            const r = raw as Record<string, unknown>;
            if (
              r.type === "candidate-pair" &&
              (r.nominated === true || r.state === "succeeded") &&
              typeof r.currentRoundTripTime === "number"
            ) {
              rttMs = r.currentRoundTripTime * 1000;
            }
          });
          if (rttMs != null && Number.isFinite(rttMs)) {
            onPingSample(rttMs);
          }
        })
        .catch(() => {});
    }, 1000);
  }

  private cleanupAllMedia(clearPending: boolean): void {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    for (const entry of this.audioElements.values()) {
      entry.el.remove();
    }
    this.audioElements.clear();
    this.activeCameraStream?.getTracks().forEach((t) => t.stop());
    this.activeCameraStream = null;
    this.activeScreenStream?.getTracks().forEach((t) => t.stop());
    this.activeScreenStream = null;
    if (clearPending) {
      this.pendingCamera?.stream.getTracks().forEach((t) => t.stop());
      this.pendingCamera = null;
      this.pendingScreen?.stream.getTracks().forEach((t) => t.stop());
      this.pendingScreen = null;
      this.videoTracks.clear();
      this.emitVideoTracks();
    } else {
      for (const key of Array.from(this.videoTracks.keys())) {
        if (!this.videoTracks.get(key)?.mediaStreamTrack) {
          this.videoTracks.delete(key);
        }
      }
      this.emitVideoTracks();
    }
  }
}

export const sfuClient = new LiveKitSfuClient();

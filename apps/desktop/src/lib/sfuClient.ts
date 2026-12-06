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
  track: LocalTrack | RemoteTrack;
}

export interface SfuConnectOptions {
  canPublish: boolean;
  muted: boolean;
  deafened: boolean;
  onActiveSpeakers?: (speakerIds: string[]) => void;
  onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  onConnectionState?: (state: string) => void;
  onDisconnected?: () => void;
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

class LiveKitSfuClient {
  private room: Room | null = null;
  private audioElements = new Map<string, HTMLAudioElement>();
  private volumes = new Map<string, number>();
  private videoTracks = new Map<string, SfuVideoTrackInfo>();
  private onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  private deafened = false;

  async connect(url: string, token: string, opts: SfuConnectOptions): Promise<void> {
    await this.disconnect();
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
          const el = track.attach() as HTMLAudioElement;
          el.autoplay = true;
          el.muted = this.deafened;
          const vol = this.volumes.get(participant.identity) ?? 1.0;
          el.volume = Math.max(0, Math.min(1, vol));
          this.audioElements.set(participant.identity, el);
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
          this.audioElements.delete(participant.identity);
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
      this.cleanupAllMedia();
      opts.onDisconnected?.();
    });

    await room.connect(url, token);
    this.room = room;

    if (opts.canPublish && !opts.muted && !opts.deafened) {
      await room.localParticipant.setMicrophoneEnabled(true);
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setMicrophoneEnabled(!muted && !this.deafened);
  }

  async setDeafened(deafened: boolean, muted: boolean): Promise<void> {
    this.deafened = deafened;
    for (const el of this.audioElements.values()) {
      el.muted = deafened;
    }
    if (this.room) {
      await this.room.localParticipant.setMicrophoneEnabled(!deafened && !muted);
    }
  }

  async setCameraEnabled(
    enabled: boolean,
    opts?: { deviceId?: string | null; resolution?: string; simulcast?: boolean },
  ): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setCameraEnabled(
      enabled,
      enabled
        ? {
            deviceId: opts?.deviceId || undefined,
            resolution: mapVideoPreset(opts?.resolution ?? "720p30"),
          }
        : undefined,
      enabled ? { simulcast: opts?.simulcast ?? true } : undefined,
    );
  }

  async setScreenShareEnabled(
    enabled: boolean,
    opts?: { resolution?: string; audio?: boolean; simulcast?: boolean },
  ): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setScreenShareEnabled(
      enabled,
      enabled
        ? {
            audio: opts?.audio ?? true,
            systemAudio: (opts?.audio ?? true) ? "include" : "exclude",
            resolution: mapVideoPreset(opts?.resolution ?? "1080p30"),
          }
        : undefined,
      enabled ? { simulcast: opts?.simulcast ?? true } : undefined,
    );
  }

  setParticipantVolume(identity: string, gain: number): void {
    const clamped = Math.max(0, Math.min(1, gain));
    this.volumes.set(identity, clamped);
    const el = this.audioElements.get(identity);
    if (el) {
      el.volume = clamped;
    }
  }

  async disconnect(): Promise<void> {
    const existing = this.room;
    this.room = null;
    if (existing) {
      await existing.disconnect();
    }
    this.cleanupAllMedia();
  }

  private emitVideoTracks(): void {
    this.onVideoTracksChanged?.(Array.from(this.videoTracks.values()));
  }

  private cleanupAllMedia(): void {
    for (const el of this.audioElements.values()) {
      el.remove();
    }
    this.audioElements.clear();
    this.videoTracks.clear();
    this.emitVideoTracks();
  }
}

export const sfuClient = new LiveKitSfuClient();

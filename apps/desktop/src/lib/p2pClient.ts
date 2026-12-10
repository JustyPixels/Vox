import {
  callSendAnswer,
  callSendIceCandidate,
  callSendOffer,
  type CallSessionDto,
  type IceServerDto,
  isTauriRuntime,
  voiceFetchIceServers,
  type VoiceDiagnosticsDto,
  type VoiceSettingsDto,
} from "./ipc";
import type { SfuVideoTrackInfo } from "./sfuClient";

export interface P2pConnectCallbacks {
  settings: VoiceSettingsDto;
  muted: boolean;
  deafened: boolean;
  onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  onDiagnostics?: (diag: VoiceDiagnosticsDto) => void;
  onError?: (message: string) => void;
}

interface PeerSlot {
  peerId: string;
  peerName: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  needsRenegotiate: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  audioSender: RTCRtpSender | null;
  cameraSender: RTCRtpSender | null;
  screenVideoSender: RTCRtpSender | null;
  screenAudioSender: RTCRtpSender | null;
  remoteVideoIds: Set<string>;
}

interface RemoteAudioEntry {
  peerId: string;
  isScreenAudio: boolean;
  el: HTMLAudioElement;
}

interface PeerMediaFlags {
  cameraOn: boolean;
  screenSharing: boolean;
}

function mapIceServers(servers: IceServerDto[]): RTCIceServer[] {
  return servers.map((s) => ({
    urls: s.urls,
    ...(s.username ? { username: s.username } : {}),
    ...(s.credential ? { credential: s.credential } : {}),
  }));
}

async function resolveInputDeviceId(wantedLabel: string | null): Promise<string | undefined> {
  if (
    !wantedLabel ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.enumerateDevices
  ) {
    return undefined;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const match = devices.find(
      (d) =>
        d.kind === "audioinput" &&
        (d.deviceId === wantedLabel || d.label.toLowerCase() === wantedLabel.toLowerCase()),
    );
    return match?.deviceId;
  } catch {
    return undefined;
  }
}

class P2pWebRtcClient {
  private callId: string | null = null;
  private myUserId: string | null = null;
  private iceServers: RTCIceServer[] = [];
  private relayOnly = false;
  private muted = false;
  private deafened = false;

  private localAudioStream: MediaStream | null = null;
  private cameraStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;

  private peers = new Map<string, PeerSlot>();
  private audioElements = new Map<string, RemoteAudioEntry>();
  private peerMediaFlags = new Map<string, PeerMediaFlags>();
  private volumes = new Map<string, number>();
  private screenAudioVolumes = new Map<string, number>();
  private videoTracks = new Map<string, SfuVideoTrackInfo>();
  private callbacks: P2pConnectCallbacks | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private syncPromise: Promise<void> = Promise.resolve();

  async syncCall(
    call: CallSessionDto,
    myUserId: string,
    callbacks: P2pConnectCallbacks,
  ): Promise<void> {
    this.syncPromise = this.syncPromise.then(() =>
      this.syncCallInternal(call, myUserId, callbacks),
    );
    return this.syncPromise;
  }

  private async syncCallInternal(
    call: CallSessionDto,
    myUserId: string,
    callbacks: P2pConnectCallbacks,
  ): Promise<void> {
    if (this.callId && this.callId !== call.call_id) {
      this.disconnect();
    }

    this.callbacks = callbacks;
    this.callId = call.call_id;
    this.myUserId = myUserId;
    this.muted = callbacks.muted;
    this.deafened = callbacks.deafened;
    this.relayOnly = callbacks.settings.hide_ip_relay_only;

    if (this.iceServers.length === 0 && isTauriRuntime()) {
      try {
        const resp = await voiceFetchIceServers();
        this.iceServers = mapIceServers(resp.ice_servers);
      } catch {
        this.iceServers = [];
      }
    }

    if (!this.localAudioStream) {
      await this.ensureLocalAudio(callbacks.settings);
    }

    for (const participant of call.participants) {
      if (participant.user_id === myUserId) continue;
      this.peerMediaFlags.set(participant.user_id, {
        cameraOn: Boolean(participant.camera_on),
        screenSharing: Boolean(participant.screen_sharing),
      });
      if (!this.peers.has(participant.user_id)) {
        this.createPeerSlot(participant.user_id, participant.display_name || participant.username);
      }
    }

    this.startStatsLoop();
  }

  private async ensureLocalAudio(settings: VoiceSettingsDto): Promise<void> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks?.onError?.("Microphone capture is unavailable in this runtime.");
      return;
    }

    const deviceId = await resolveInputDeviceId(settings.input_device);
    const constraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: (settings.rnnoise_enabled ?? true) || settings.noise_gate_enabled,
      autoGainControl: settings.agc_enabled,
      sampleRate: { ideal: 48000 },
      channelCount: { ideal: 1 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } else {
          throw err;
        }
      }
      this.localAudioStream = stream;
      this.applyMicEnabledState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to open microphone.";
      this.callbacks?.onError?.(`Microphone access failed: ${msg}`);
    }
  }

  private applyMicEnabledState(): void {
    const enabled = !this.muted && !this.deafened;
    if (this.localAudioStream) {
      for (const track of this.localAudioStream.getAudioTracks()) {
        track.enabled = enabled;
      }
    }
  }

  private createPeerSlot(peerId: string, peerName: string): PeerSlot {
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceTransportPolicy: this.relayOnly ? "relay" : "all",
    });

    const polite = (this.myUserId ?? "") > peerId;
    const slot: PeerSlot = {
      peerId,
      peerName,
      pc,
      polite,
      makingOffer: false,
      needsRenegotiate: false,
      ignoreOffer: false,
      pendingIce: [],
      audioSender: null,
      cameraSender: null,
      screenVideoSender: null,
      screenAudioSender: null,
      remoteVideoIds: new Set<string>(),
    };

    if (this.localAudioStream) {
      const micTrack = this.localAudioStream.getAudioTracks()[0];
      if (micTrack) {
        slot.audioSender = pc.addTrack(micTrack, this.localAudioStream);
      }
    }

    if (this.cameraStream) {
      const camTrack = this.cameraStream.getVideoTracks()[0];
      if (camTrack) {
        slot.cameraSender = pc.addTrack(camTrack, this.cameraStream);
      }
    }

    if (this.screenStream) {
      const scrVideo = this.screenStream.getVideoTracks()[0];
      if (scrVideo) {
        slot.screenVideoSender = pc.addTrack(scrVideo, this.screenStream);
      }
      const scrAudio = this.screenStream.getAudioTracks()[0];
      if (scrAudio) {
        slot.screenAudioSender = pc.addTrack(scrAudio, this.screenStream);
      }
    }

    pc.onnegotiationneeded = () => {
      void this.negotiate(slot);
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && this.callId) {
        void callSendIceCandidate(
          this.callId,
          peerId,
          event.candidate.candidate,
          event.candidate.sdpMid ?? null,
          event.candidate.sdpMLineIndex ?? null,
        ).catch(() => {});
      }
    };

    pc.ontrack = (event) => {
      const track = event.track;
      const stream = event.streams[0] ?? new MediaStream([track]);
      if (track.kind === "audio") {
        // Key by peerId:track.id so screen-share audio never overwrites the peer's mic element!
        const audioKey = `${peerId}:${track.id}`;
        let entry = this.audioElements.get(audioKey);
        if (!entry) {
          const hasMicAlready = Array.from(this.audioElements.values()).some(
            (e) => e.peerId === peerId && !e.isScreenAudio,
          );
          const el = document.createElement("audio");
          el.autoplay = true;
          el.setAttribute("playsinline", "true");
          document.body.appendChild(el);
          entry = { peerId, isScreenAudio: hasMicAlready, el };
          this.audioElements.set(audioKey, entry);
        }
        entry.el.srcObject = new MediaStream([track]);
        entry.el.muted = this.deafened;
        const vol =
          (entry.isScreenAudio ? this.screenAudioVolumes.get(peerId) : this.volumes.get(peerId)) ??
          1.0;
        entry.el.volume = Math.max(0, Math.min(1, vol));
        void entry.el.play().catch(() => {});

        const removeAudio = () => {
          const current = this.audioElements.get(audioKey);
          if (current) {
            current.el.srcObject = null;
            current.el.remove();
            this.audioElements.delete(audioKey);
          }
        };
        track.addEventListener("ended", removeAudio, { once: true });
        stream.addEventListener(
          "removetrack",
          (ev) => {
            if (ev.track.id === track.id) removeAudio();
          },
          { once: true },
        );
      } else if (track.kind === "video") {
        const flags = this.peerMediaFlags.get(peerId);
        const existingCount = slot.remoteVideoIds.size;
        let source: "camera" | "screen_share";
        if (flags?.screenSharing && !flags.cameraOn) {
          source = "screen_share";
        } else if (flags?.cameraOn && !flags.screenSharing) {
          source = "camera";
        } else {
          source = existingCount === 0 && !this.hasRemoteCamera(peerId) ? "camera" : "screen_share";
        }
        const key = `${peerId}:${track.id}`;
        slot.remoteVideoIds.add(key);
        this.videoTracks.set(key, {
          key,
          participantIdentity: peerId,
          participantName: peerName,
          source,
          isLocal: false,
          mediaStreamTrack: track,
        });
        this.emitVideoTracks();

        const removeTrackTile = () => {
          slot.remoteVideoIds.delete(key);
          this.videoTracks.delete(key);
          this.emitVideoTracks();
        };
        track.addEventListener("ended", removeTrackTile, { once: true });
        stream.addEventListener(
          "removetrack",
          (ev) => {
            if (ev.track.id === track.id) removeTrackTile();
          },
          { once: true },
        );
      }
    };

    this.peers.set(peerId, slot);
    return slot;
  }

  private hasRemoteCamera(peerId: string): boolean {
    for (const vt of this.videoTracks.values()) {
      if (vt.participantIdentity === peerId && vt.source === "camera") return true;
    }
    return false;
  }

  private async negotiate(slot: PeerSlot): Promise<void> {
    if (!this.callId) return;
    if (slot.makingOffer) {
      slot.needsRenegotiate = true;
      return;
    }
    try {
      slot.makingOffer = true;
      slot.needsRenegotiate = false;
      await slot.pc.setLocalDescription();
      if (slot.pc.localDescription?.sdp) {
        await callSendOffer(this.callId, slot.peerId, slot.pc.localDescription.sdp);
      }
    } catch (err) {
      this.callbacks?.onError?.(err instanceof Error ? err.message : "P2P negotiation failed.");
    } finally {
      slot.makingOffer = false;
      if (slot.needsRenegotiate && slot.pc.signalingState === "stable") {
        slot.needsRenegotiate = false;
        void this.negotiate(slot);
      }
    }
  }

  async handleOffer(callId: string, fromUserId: string, sdp: string): Promise<void> {
    await this.syncPromise;
    if (this.callId !== callId) return;

    let slot = this.peers.get(fromUserId);
    if (!slot) {
      slot = this.createPeerSlot(fromUserId, "Peer");
    }

    const offerCollision = slot.makingOffer || slot.pc.signalingState !== "stable";
    slot.ignoreOffer = !slot.polite && offerCollision;
    if (slot.ignoreOffer) return;

    try {
      await slot.pc.setRemoteDescription({ type: "offer", sdp });
      await this.flushPendingIce(slot);
      await slot.pc.setLocalDescription();
      if (slot.pc.localDescription?.sdp) {
        await callSendAnswer(callId, fromUserId, slot.pc.localDescription.sdp);
      }
    } catch (err) {
      this.callbacks?.onError?.(err instanceof Error ? err.message : "P2P offer handling failed.");
    }
  }

  async handleAnswer(callId: string, fromUserId: string, sdp: string): Promise<void> {
    await this.syncPromise;
    if (this.callId !== callId) return;
    const slot = this.peers.get(fromUserId);
    if (!slot) return;

    try {
      await slot.pc.setRemoteDescription({ type: "answer", sdp });
      await this.flushPendingIce(slot);
    } catch (err) {
      this.callbacks?.onError?.(err instanceof Error ? err.message : "P2P answer handling failed.");
    }
  }

  async handleIceCandidate(
    callId: string,
    fromUserId: string,
    candidate: string,
    sdpMid: string | null,
    sdpMLineIndex: number | null,
  ): Promise<void> {
    await this.syncPromise;
    if (this.callId !== callId) return;
    const slot = this.peers.get(fromUserId);
    if (!slot) return;

    const init: RTCIceCandidateInit = {
      candidate,
      sdpMid: sdpMid ?? undefined,
      sdpMLineIndex: sdpMLineIndex ?? undefined,
    };

    if (slot.pc.remoteDescription) {
      await slot.pc.addIceCandidate(init).catch(() => {});
    } else {
      slot.pendingIce.push(init);
    }
  }

  private async flushPendingIce(slot: PeerSlot): Promise<void> {
    const queued = slot.pendingIce.splice(0);
    for (const cand of queued) {
      await slot.pc.addIceCandidate(cand).catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMicEnabledState();
  }

  setDeafened(deafened: boolean, muted: boolean): void {
    this.deafened = deafened;
    this.muted = muted;
    for (const entry of this.audioElements.values()) {
      entry.el.muted = deafened;
    }
    this.applyMicEnabledState();
  }

  setParticipantVolume(userId: string, gain: number): void {
    const clamped = Math.max(0, Math.min(1, gain));
    this.volumes.set(userId, clamped);
    for (const entry of this.audioElements.values()) {
      if (entry.peerId === userId && !entry.isScreenAudio) {
        entry.el.volume = clamped;
      }
    }
  }

  setScreenAudioVolume(userId: string, gain: number): void {
    const clamped = Math.max(0, Math.min(1, gain));
    this.screenAudioVolumes.set(userId, clamped);
    for (const entry of this.audioElements.values()) {
      if (entry.peerId === userId && entry.isScreenAudio) {
        entry.el.volume = clamped;
      }
    }
  }

  updateParticipantMediaState(userId: string, cameraOn: boolean, screenSharing: boolean): void {
    this.peerMediaFlags.set(userId, { cameraOn, screenSharing });
    let changed = false;
    for (const [key, vt] of this.videoTracks.entries()) {
      if (!vt.isLocal && vt.participantIdentity === userId) {
        if (screenSharing && !cameraOn && vt.source !== "screen_share") {
          this.videoTracks.set(key, { ...vt, source: "screen_share" });
          changed = true;
        } else if (cameraOn && !screenSharing && vt.source !== "camera") {
          this.videoTracks.set(key, { ...vt, source: "camera" });
          changed = true;
        }
      }
    }
    if (changed) {
      this.emitVideoTracks();
    }
  }

  setCameraStream(stream: MediaStream | null): void {
    if (this.cameraStream && this.cameraStream !== stream) {
      this.cameraStream.getTracks().forEach((t) => t.stop());
    }
    this.cameraStream = stream;

    for (const slot of this.peers.values()) {
      if (slot.cameraSender) {
        try {
          slot.pc.removeTrack(slot.cameraSender);
        } catch {
          // Ignore if already removed
        }
        slot.cameraSender = null;
      }
      if (stream) {
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          slot.cameraSender = slot.pc.addTrack(videoTrack, stream);
        }
      }
    }

    if (stream) {
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        this.videoTracks.set("local:camera", {
          key: "local:camera",
          participantIdentity: this.myUserId ?? "local",
          participantName: "You",
          source: "camera",
          isLocal: true,
          mediaStreamTrack: videoTrack,
        });
      }
    } else {
      this.videoTracks.delete("local:camera");
    }
    this.emitVideoTracks();
  }

  setScreenStream(stream: MediaStream | null, onEnded?: () => void): void {
    if (this.screenStream && this.screenStream !== stream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
    }
    this.screenStream = stream;

    for (const slot of this.peers.values()) {
      if (slot.screenVideoSender) {
        try {
          slot.pc.removeTrack(slot.screenVideoSender);
        } catch {
          // Ignore if already removed
        }
        slot.screenVideoSender = null;
      }
      if (slot.screenAudioSender) {
        try {
          slot.pc.removeTrack(slot.screenAudioSender);
        } catch {
          // Ignore if already removed
        }
        slot.screenAudioSender = null;
      }
      if (stream) {
        const scrVideo = stream.getVideoTracks()[0];
        if (scrVideo) {
          slot.screenVideoSender = slot.pc.addTrack(scrVideo, stream);
        }
        const scrAudio = stream.getAudioTracks()[0];
        if (scrAudio) {
          slot.screenAudioSender = slot.pc.addTrack(scrAudio, stream);
        }
      }
    }

    if (stream) {
      const scrVideo = stream.getVideoTracks()[0];
      if (scrVideo) {
        if (onEnded) {
          scrVideo.addEventListener("ended", onEnded, { once: true });
        }
        this.videoTracks.set("local:screen_share", {
          key: "local:screen_share",
          participantIdentity: this.myUserId ?? "local",
          participantName: "You",
          source: "screen_share",
          isLocal: true,
          mediaStreamTrack: scrVideo,
        });
      }
    } else {
      this.videoTracks.delete("local:screen_share");
    }
    this.applyMicEnabledState();
    this.emitVideoTracks();
  }

  detachLocalMediaStreams(): {
    cameraStream: MediaStream | null;
    screenStream: MediaStream | null;
  } {
    const detached = {
      cameraStream: this.cameraStream,
      screenStream: this.screenStream,
    };
    this.cameraStream = null;
    this.screenStream = null;
    this.videoTracks.delete("local:camera");
    this.videoTracks.delete("local:screen_share");
    return detached;
  }

  private emitVideoTracks(): void {
    this.callbacks?.onVideoTracksChanged?.(Array.from(this.videoTracks.values()));
  }

  private startStatsLoop(): void {
    if (this.statsTimer) return;
    this.statsTimer = setInterval(() => {
      const first = this.peers.values().next().value as PeerSlot | undefined;
      if (!first || !this.callId) return;
      void this.collectDiagnostics(this.callId, first);
    }, 1000);
  }

  private async collectDiagnostics(callId: string, slot: PeerSlot): Promise<void> {
    try {
      const stats = await slot.pc.getStats();
      let candidateType = "none";
      let rttMs: number | null = null;
      let packetsSent = 0;
      let packetsReceived = 0;
      let packetsLost = 0;
      let codec = "opus/48000";

      const localCandidates = new Map<string, string>();
      const codecs = new Map<string, string>();
      let nominatedPair: Record<string, unknown> | null = null;

      stats.forEach((rawReport) => {
        const r = rawReport as Record<string, unknown>;
        if (r.type === "local-candidate" && typeof r.id === "string") {
          localCandidates.set(r.id, String(r.candidateType ?? "host"));
        } else if (
          r.type === "codec" &&
          typeof r.id === "string" &&
          typeof r.mimeType === "string"
        ) {
          const mime = r.mimeType.replace("audio/", "").replace("video/", "");
          const rate = r.clockRate ? `/${String(r.clockRate)}` : "";
          codecs.set(r.id, `${mime}${rate}`);
        } else if (
          r.type === "candidate-pair" &&
          (r.nominated === true || r.state === "succeeded")
        ) {
          if (r.nominated === true || !nominatedPair) {
            nominatedPair = r;
          }
        } else if (r.type === "outbound-rtp") {
          packetsSent += Number(r.packetsSent ?? 0);
          if (r.kind === "audio" && typeof r.codecId === "string" && codecs.has(r.codecId)) {
            codec = codecs.get(r.codecId) ?? codec;
          }
        } else if (r.type === "inbound-rtp") {
          packetsReceived += Number(r.packetsReceived ?? 0);
          packetsLost += Number(r.packetsLost ?? 0);
        }
      });

      if (nominatedPair) {
        const pair = nominatedPair as Record<string, unknown>;
        if (typeof pair.currentRoundTripTime === "number") {
          rttMs = pair.currentRoundTripTime * 1000;
        }
        if (typeof pair.localCandidateId === "string") {
          candidateType = localCandidates.get(pair.localCandidateId) ?? "host";
        }
      }

      this.callbacks?.onDiagnostics?.({
        call_id: callId,
        peer_user_id: slot.peerId,
        connection_state: slot.pc.connectionState,
        ice_connection_state: slot.pc.iceConnectionState,
        candidate_type: candidateType,
        rtt_ms: rttMs,
        packets_sent: packetsSent,
        packets_received: packetsReceived,
        packets_lost: packetsLost,
        codec,
        relay_only: this.relayOnly,
      });
    } catch {
      // Ignore transient stats errors while closing
    }
  }

  disconnect(): void {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    for (const slot of this.peers.values()) {
      try {
        slot.pc.onnegotiationneeded = null;
        slot.pc.onicecandidate = null;
        slot.pc.ontrack = null;
        slot.pc.close();
      } catch {
        // Ignore close errors
      }
    }
    this.peers.clear();

    for (const entry of this.audioElements.values()) {
      entry.el.srcObject = null;
      entry.el.remove();
    }
    this.audioElements.clear();
    this.peerMediaFlags.clear();

    this.localAudioStream?.getTracks().forEach((t) => t.stop());
    this.localAudioStream = null;
    this.cameraStream?.getTracks().forEach((t) => t.stop());
    this.cameraStream = null;
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;

    this.videoTracks.clear();
    this.callbacks?.onVideoTracksChanged?.([]);
    this.callId = null;
    this.myUserId = null;
    this.iceServers = [];
  }
}

export const p2pClient = new P2pWebRtcClient();

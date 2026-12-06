import { create } from "zustand";

import {
  callAccept,
  callHangup,
  callReject,
  callSetDeafen,
  callSetMute,
  callSetVideoState,
  callStart,
  voiceGetDiagnostics,
  voiceGetSettings,
  voiceJoinChannel,
  voiceLeaveChannel,
  voiceListCommunityStates,
  voiceListDevices,
  voiceSetChannelMediaState,
  voiceSetPttShortcut,
  voiceStartAudioTest,
  voiceStopAudioTest,
  voiceTeardownP2p,
  voiceUpdateSettings,
  type AudioDeviceListDto,
  type AudioLevelEvent,
  type CallSessionDto,
  type GatewayServerEvent,
  type VoiceChannelStateDto,
  type VoiceDiagnosticsDto,
  type VoiceSettingsDto,
} from "../lib/ipc";
import { sfuClient, type SfuVideoTrackInfo } from "../lib/sfuClient";

export interface IncomingCallInvite {
  call: CallSessionDto;
  from_user_id: string;
  from_display_name: string;
}

export interface SfuSessionState {
  mode: "channel" | "call";
  channelId?: string;
  callId?: string;
  roomName: string;
  channelName: string;
  communityName?: string;
  canPublish: boolean;
  canPublishVideo: boolean;
  canShareScreen: boolean;
  connectionState: string;
}

interface VoiceState {
  devices: AudioDeviceListDto;
  cameraDevices: MediaDeviceInfo[];
  settings: VoiceSettingsDto;
  activeCall: CallSessionDto | null;
  incomingInvite: IncomingCallInvite | null;
  sfuSession: SfuSessionState | null;
  voiceChannelStates: Record<string, VoiceChannelStateDto>;
  activeSpeakerIds: string[];
  videoTracks: SfuVideoTrackInfo[];
  participantVolumes: Record<string, number>;
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  loopbackActive: boolean;
  audioLevel: AudioLevelEvent;
  diagnostics: VoiceDiagnosticsDto | null;
  upgradeNotice: string | null;
  error: string | null;

  loadDevicesAndSettings: () => Promise<void>;
  refreshCameraDevices: () => Promise<void>;
  updateSettings: (next: VoiceSettingsDto) => Promise<void>;
  setPttShortcut: (shortcut: string | null) => Promise<void>;
  startAudioTest: () => Promise<void>;
  stopAudioTest: () => Promise<void>;
  startCall: (channelId: string, targetUserIds: string[]) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  hangupCall: () => Promise<void>;
  joinVoiceChannel: (
    channelId: string,
    channelName: string,
    communityName?: string,
  ) => Promise<void>;
  leaveVoiceChannel: () => Promise<void>;
  loadCommunityVoiceStates: (communityId: string) => Promise<void>;
  setParticipantVolume: (userId: string, volume: number) => void;
  handlePttState: (active: boolean) => void;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  setAudioLevel: (level: AudioLevelEvent) => void;
  setDiagnostics: (diag: VoiceDiagnosticsDto) => void;
  applyGatewayEvent: (event: GatewayServerEvent, myUserId?: string) => void;
  reset: () => void;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettingsDto = {
  input_device: null,
  output_device: null,
  input_gain: 1.0,
  output_gain: 1.0,
  input_mode: "vad",
  vad_threshold_db: -45.0,
  ptt_shortcut: "CommandOrControl+Shift+M",
  ptt_release_delay_ms: 180,
  hide_ip_relay_only: false,
  noise_gate_enabled: true,
  agc_enabled: true,
  routing_preference: "automatic",
  camera_device: null,
  camera_resolution: "720p30",
  screen_resolution: "1080p30",
  screen_share_audio: true,
  simulcast_enabled: true,
};

export const useVoiceStore = create<VoiceState>((set, get) => ({
  devices: { inputs: [], outputs: [] },
  cameraDevices: [],
  settings: DEFAULT_VOICE_SETTINGS,
  activeCall: null,
  incomingInvite: null,
  sfuSession: null,
  voiceChannelStates: {},
  activeSpeakerIds: [],
  videoTracks: [],
  participantVolumes: {},
  muted: false,
  deafened: false,
  cameraOn: false,
  screenSharing: false,
  loopbackActive: false,
  audioLevel: { level_db: -90, speaking: false, loopback_active: false },
  diagnostics: null,
  upgradeNotice: null,
  error: null,

  loadDevicesAndSettings: async () => {
    try {
      const [devices, settings] = await Promise.all([voiceListDevices(), voiceGetSettings()]);
      set({ devices, settings, error: null });
    } catch (e) {
      set({ error: String(e) });
    }
    await get().refreshCameraDevices();
  },

  refreshCameraDevices: async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      set({ cameraDevices: list.filter((d) => d.kind === "videoinput") });
    } catch {
      // Ignore permission/enumeration errors outside browser/webview media context
    }
  },

  updateSettings: async (next) => {
    const saved = await voiceUpdateSettings(next);
    set({ settings: saved, error: null });
  },

  setPttShortcut: async (shortcut) => {
    const saved = await voiceSetPttShortcut(shortcut);
    set({ settings: saved, error: null });
  },

  startAudioTest: async () => {
    await voiceStartAudioTest();
    set({ loopbackActive: true, error: null });
  },

  stopAudioTest: async () => {
    await voiceStopAudioTest();
    set({
      loopbackActive: false,
      audioLevel: { level_db: -90, speaking: false, loopback_active: false },
    });
  },

  startCall: async (channelId, targetUserIds) => {
    set({ error: null, upgradeNotice: null });
    await callStart(channelId, targetUserIds);
  },

  acceptIncomingCall: async () => {
    const invite = get().incomingInvite;
    if (!invite) return;
    await callAccept(invite.call.call_id);
    set({ incomingInvite: null, activeCall: invite.call, upgradeNotice: null });
  },

  rejectIncomingCall: async () => {
    const invite = get().incomingInvite;
    if (!invite) return;
    await callReject(invite.call.call_id);
    set({ incomingInvite: null });
  },

  hangupCall: async () => {
    const call = get().activeCall;
    if (get().sfuSession?.mode === "call") {
      await sfuClient.disconnect().catch(() => {});
    }
    if (!call) {
      set({
        sfuSession: null,
        videoTracks: [],
        cameraOn: false,
        screenSharing: false,
        diagnostics: null,
        upgradeNotice: null,
      });
      return;
    }
    await callHangup(call.call_id);
    set({
      activeCall: null,
      sfuSession: null,
      videoTracks: [],
      cameraOn: false,
      screenSharing: false,
      diagnostics: null,
      upgradeNotice: null,
    });
  },

  joinVoiceChannel: async (channelId, channelName, communityName) => {
    const prevChannelId = get().sfuSession?.channelId;
    if (prevChannelId === channelId) return;
    if (prevChannelId) {
      await voiceLeaveChannel(prevChannelId).catch(() => {});
    }
    if (get().activeCall) {
      await get()
        .hangupCall()
        .catch(() => {});
    }

    set({ error: null });
    const tokenResp = await voiceJoinChannel(channelId);
    const { muted, deafened } = get();
    set({
      cameraOn: false,
      screenSharing: false,
      videoTracks: [],
      sfuSession: {
        mode: "channel",
        channelId,
        roomName: tokenResp.room_name,
        channelName,
        communityName,
        canPublish: tokenResp.can_publish,
        canPublishVideo: tokenResp.can_publish_video ?? tokenResp.can_publish,
        canShareScreen: tokenResp.can_share_screen ?? tokenResp.can_publish,
        connectionState: "connecting",
      },
    });

    await sfuClient.connect(tokenResp.livekit_url, tokenResp.token, {
      canPublish: tokenResp.can_publish,
      muted: muted || !tokenResp.can_publish,
      deafened,
      onActiveSpeakers: (speakerIds) => set({ activeSpeakerIds: speakerIds }),
      onVideoTracksChanged: (videoTracks) => set({ videoTracks }),
      onConnectionState: (connectionState) =>
        set((s) => (s.sfuSession ? { sfuSession: { ...s.sfuSession, connectionState } } : s)),
      onDisconnected: () =>
        set((s) =>
          s.sfuSession?.channelId === channelId
            ? { sfuSession: null, videoTracks: [], cameraOn: false, screenSharing: false }
            : s,
        ),
    });
  },

  leaveVoiceChannel: async () => {
    const sfu = get().sfuSession;
    await sfuClient.disconnect().catch(() => {});
    if (sfu?.mode === "channel" && sfu.channelId) {
      await voiceLeaveChannel(sfu.channelId).catch(() => {});
    }
    set({
      sfuSession: null,
      activeSpeakerIds: [],
      videoTracks: [],
      cameraOn: false,
      screenSharing: false,
    });
  },

  loadCommunityVoiceStates: async (communityId) => {
    try {
      const list = await voiceListCommunityStates(communityId);
      set((s) => {
        const next = { ...s.voiceChannelStates };
        for (const item of list) {
          next[item.channel_id] = item;
        }
        return { voiceChannelStates: next };
      });
    } catch {
      // Ignore if offline or unauthenticated
    }
  },

  setParticipantVolume: (userId, volume) => {
    sfuClient.setParticipantVolume(userId, volume);
    set((s) => ({
      participantVolumes: { ...s.participantVolumes, [userId]: volume },
    }));
  },

  handlePttState: (active) => {
    const { settings, sfuSession, muted, deafened } = get();
    if (settings.input_mode !== "ptt" || !sfuSession || !sfuSession.canPublish) return;
    void sfuClient.setMuted(!active || muted || deafened).catch(() => {});
  },

  toggleMute: async () => {
    const nextMuted = !get().muted;
    const callId = get().activeCall?.call_id ?? null;
    const sfu = get().sfuSession;
    await callSetMute(callId, nextMuted).catch(() => {});
    if (sfu) {
      await sfuClient.setMuted(nextMuted).catch(() => {});
      if (sfu.mode === "channel" && sfu.channelId) {
        await voiceSetChannelMediaState(
          sfu.channelId,
          nextMuted,
          get().deafened,
          false,
          get().cameraOn,
          get().screenSharing,
        ).catch(() => {});
      }
    }
    set({ muted: nextMuted });
  },

  toggleDeafen: async () => {
    const nextDeafened = !get().deafened;
    const nextMuted = nextDeafened ? true : get().muted;
    const callId = get().activeCall?.call_id ?? null;
    const sfu = get().sfuSession;
    await callSetDeafen(callId, nextDeafened).catch(() => {});
    if (sfu) {
      await sfuClient.setDeafened(nextDeafened, nextMuted).catch(() => {});
      if (sfu.mode === "channel" && sfu.channelId) {
        await voiceSetChannelMediaState(
          sfu.channelId,
          nextMuted,
          nextDeafened,
          false,
          get().cameraOn,
          get().screenSharing,
        ).catch(() => {});
      }
    }
    set({ deafened: nextDeafened, muted: nextMuted });
  },

  toggleCamera: async () => {
    const { sfuSession, activeCall, cameraOn, screenSharing, muted, deafened, settings } = get();
    const nextCamera = !cameraOn;
    if (sfuSession) {
      if (nextCamera && !sfuSession.canPublishVideo) {
        set({ error: "Missing USE_CAMERA permission in this voice channel." });
        return;
      }
      await sfuClient.setCameraEnabled(nextCamera, {
        deviceId: settings.camera_device,
        resolution: settings.camera_resolution,
        simulcast: settings.simulcast_enabled,
      });
      if (sfuSession.mode === "channel" && sfuSession.channelId) {
        await voiceSetChannelMediaState(
          sfuSession.channelId,
          muted,
          deafened,
          false,
          nextCamera,
          screenSharing,
        ).catch(() => {});
      }
    }
    if (activeCall) {
      await callSetVideoState(activeCall.call_id, nextCamera, screenSharing).catch(() => {});
    }
    set({ cameraOn: nextCamera, error: null });
  },

  toggleScreenShare: async () => {
    const { sfuSession, activeCall, cameraOn, screenSharing, muted, deafened, settings } = get();
    const nextShare = !screenSharing;
    if (sfuSession) {
      if (nextShare && !sfuSession.canShareScreen) {
        set({ error: "Missing SHARE_SCREEN permission in this voice channel." });
        return;
      }
      await sfuClient.setScreenShareEnabled(nextShare, {
        resolution: settings.screen_resolution,
        audio: settings.screen_share_audio,
        simulcast: settings.simulcast_enabled,
      });
      if (sfuSession.mode === "channel" && sfuSession.channelId) {
        await voiceSetChannelMediaState(
          sfuSession.channelId,
          muted,
          deafened,
          false,
          cameraOn,
          nextShare,
        ).catch(() => {});
      }
    }
    if (activeCall) {
      await callSetVideoState(activeCall.call_id, cameraOn, nextShare).catch(() => {});
    }
    set({ screenSharing: nextShare, error: null });
  },

  stopScreenShare: async () => {
    if (!get().screenSharing) return;
    await get().toggleScreenShare();
  },

  refreshDiagnostics: async () => {
    const diag = await voiceGetDiagnostics();
    set({ diagnostics: diag });
  },

  setAudioLevel: (audioLevel) => {
    set({ audioLevel, loopbackActive: audioLevel.loopback_active });
  },

  setDiagnostics: (diagnostics) => {
    set({ diagnostics });
  },

  applyGatewayEvent: (event, myUserId) => {
    switch (event.t) {
      case "CALL_INCOMING": {
        const { call, from_user_id, from_display_name } = event.d;
        if (myUserId && from_user_id === myUserId) {
          set({ activeCall: call, upgradeNotice: null });
        } else {
          set({ incomingInvite: { call, from_user_id, from_display_name }, upgradeNotice: null });
        }
        break;
      }
      case "CALL_ACCEPTED": {
        const { call } = event.d;
        set((s) => ({
          activeCall:
            s.activeCall?.call_id === call.call_id ||
            s.incomingInvite?.call.call_id === call.call_id
              ? call
              : s.activeCall,
          incomingInvite: s.incomingInvite?.call.call_id === call.call_id ? null : s.incomingInvite,
        }));
        break;
      }
      case "CALL_MEDIA_STATE": {
        const { call_id, user_id, muted, deafened, speaking, camera_on, screen_sharing } = event.d;
        set((s) => {
          if (!s.activeCall || s.activeCall.call_id !== call_id) return s;
          return {
            activeCall: {
              ...s.activeCall,
              participants: s.activeCall.participants.map((p) =>
                p.user_id === user_id
                  ? {
                      ...p,
                      muted,
                      deafened,
                      speaking,
                      camera_on: camera_on ?? p.camera_on,
                      screen_sharing: screen_sharing ?? p.screen_sharing,
                    }
                  : p,
              ),
            },
          };
        });
        break;
      }
      case "CALL_REJECTED":
      case "CALL_ENDED": {
        const callId = event.d.call_id;
        if (get().sfuSession?.callId === callId) {
          void sfuClient.disconnect().catch(() => {});
        }
        set((s) => ({
          activeCall: s.activeCall?.call_id === callId ? null : s.activeCall,
          incomingInvite: s.incomingInvite?.call.call_id === callId ? null : s.incomingInvite,
          sfuSession: s.sfuSession?.callId === callId ? null : s.sfuSession,
          videoTracks: s.sfuSession?.callId === callId ? [] : s.videoTracks,
          cameraOn: s.sfuSession?.callId === callId ? false : s.cameraOn,
          screenSharing: s.sfuSession?.callId === callId ? false : s.screenSharing,
          diagnostics: s.activeCall?.call_id === callId ? null : s.diagnostics,
        }));
        break;
      }
      case "CALL_UPGRADE_REQUIRED": {
        set({
          upgradeNotice: event.d.reason,
        });
        break;
      }
      case "CALL_UPGRADE_TO_SFU": {
        const { call, livekit_url, room_name, token } = event.d;
        const { muted, deafened } = get();
        set({
          activeCall: call,
          incomingInvite: null,
          upgradeNotice: "Connected via LiveKit SFU.",
          sfuSession: {
            mode: "call",
            callId: call.call_id,
            roomName: room_name,
            channelName: "Group Call (SFU)",
            canPublish: true,
            canPublishVideo: true,
            canShareScreen: true,
            connectionState: "connecting",
          },
        });
        void sfuClient
          .connect(livekit_url, token, {
            canPublish: true,
            muted,
            deafened,
            onActiveSpeakers: (speakerIds) => set({ activeSpeakerIds: speakerIds }),
            onVideoTracksChanged: (videoTracks) => set({ videoTracks }),
            onConnectionState: (connectionState) =>
              set((s) => (s.sfuSession ? { sfuSession: { ...s.sfuSession, connectionState } } : s)),
          })
          .then(() => voiceTeardownP2p())
          .catch((e) => set({ error: String(e) }));
        break;
      }
      case "VOICE_CHANNEL_STATE": {
        const stateDto = event.d;
        set((s) => ({
          voiceChannelStates: {
            ...s.voiceChannelStates,
            [stateDto.channel_id]: stateDto,
          },
        }));
        break;
      }
      default:
        break;
    }
  },

  reset: () => {
    void sfuClient.disconnect().catch(() => {});
    set({
      activeCall: null,
      incomingInvite: null,
      sfuSession: null,
      voiceChannelStates: {},
      activeSpeakerIds: [],
      videoTracks: [],
      participantVolumes: {},
      muted: false,
      deafened: false,
      cameraOn: false,
      screenSharing: false,
      loopbackActive: false,
      audioLevel: { level_db: -90, speaking: false, loopback_active: false },
      diagnostics: null,
      upgradeNotice: null,
      error: null,
    });
  },
}));

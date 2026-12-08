import { useEffect, useRef } from "react";
import { Activity, Monitor, Radio, ShieldCheck, Video } from "lucide-react";

import type { SfuVideoTrackInfo } from "../../lib/sfuClient";
import { useAuthStore } from "../../stores/authStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, VoiceControls } from "../ui";

function VideoTile({ info }: { info: SfuVideoTrackInfo }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (info.track) {
      const attached = info.track;
      attached.attach(el);
      return () => {
        attached.detach(el);
      };
    }
    if (info.mediaStreamTrack) {
      el.srcObject = new MediaStream([info.mediaStreamTrack]);
      return () => {
        el.srcObject = null;
      };
    }
    return undefined;
  }, [info.track, info.mediaStreamTrack]);

  const isScreen = info.source === "screen_share";

  return (
    <div
      className={`relative overflow-hidden rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-black ${
        isScreen ? "sm:col-span-2 aspect-video" : "aspect-video"
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={info.isLocal}
        className="h-full w-full object-contain"
      />
      <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/70 px-2.5 py-1 text-xs text-white backdrop-blur-sm">
        {isScreen ? (
          <Monitor className="h-3.5 w-3.5 text-emerald-400" />
        ) : (
          <Video className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
        )}
        <span>
          {info.participantName}
          {isScreen ? " · Screen" : ""}
          {info.isLocal ? " (You)" : ""}
        </span>
      </div>
    </div>
  );
}

export function VoiceStageView({ channelName }: { channelName: string }) {
  const { user } = useAuthStore();
  const {
    currentUser,
    voiceSession,
    leaveVoiceChannel: leavePreviewVoice,
    toggleMute: togglePreviewMute,
    toggleDeafen: togglePreviewDeafen,
    toggleCamera,
    toggleScreenShare,
  } = useUiStore();

  const {
    activeCall,
    sfuSession,
    voiceChannelStates,
    activeSpeakerIds,
    videoTracks,
    participantVolumes,
    muted: liveMuted,
    deafened: liveDeafened,
    cameraOn: liveCameraOn,
    screenSharing: liveScreenSharing,
    diagnostics,
    upgradeNotice,
    error: voiceError,
    clearError,
    setParticipantVolume,
    toggleMute: toggleLiveMute,
    toggleDeafen: toggleLiveDeafen,
    toggleCamera: toggleLiveCamera,
    toggleScreenShare: toggleLiveScreenShare,
    stopScreenShare,
    leaveVoiceChannel: leaveLiveChannel,
    hangupCall,
  } = useVoiceStore();

  if (sfuSession) {
    const channelParticipants =
      sfuSession.mode === "channel" && sfuSession.channelId
        ? (voiceChannelStates[sfuSession.channelId]?.participants ?? [])
        : (activeCall?.participants ?? []);

    return (
      <div className="flex flex-1 flex-col justify-between bg-[var(--vox-bg-surface)] p-6 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--vox-text-secondary)]">
            <Radio className="h-4 w-4 text-[var(--vox-success)]" />
            <span>
              LiveKit SFU — {sfuSession.channelName}
              {sfuSession.communityName ? ` (${sfuSession.communityName})` : ""}
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-1 text-xs text-[var(--vox-text-secondary)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
            <span>
              LiveKit SFU · {sfuSession.connectionState} ({channelParticipants.length} connected)
            </span>
          </div>
        </div>

        {voiceError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 px-3.5 py-2 text-xs text-[var(--vox-danger)]"
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={clearError}
              className="underline hover:opacity-80 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {upgradeNotice && (
          <div className="rounded-[var(--vox-radius-md)] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300">
            {upgradeNotice}
          </div>
        )}

        {liveScreenSharing && (
          <div className="flex items-center justify-between gap-3 rounded-[var(--vox-radius-md)] border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs text-emerald-200">
            <span className="inline-flex items-center gap-2 font-medium">
              <Monitor className="h-4 w-4 text-emerald-400" />
              You are sharing your screen
            </span>
            <button
              type="button"
              onClick={() => void stopScreenShare()}
              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500 transition-colors"
            >
              Stop Sharing
            </button>
          </div>
        )}

        {videoTracks.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 max-w-5xl mx-auto w-full">
            {videoTracks.map((vt) => (
              <VideoTile key={vt.key} info={vt} />
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 my-auto max-w-4xl mx-auto w-full py-6">
          {channelParticipants.map((p) => {
            const speaking = activeSpeakerIds.includes(p.user_id) || p.speaking;
            const vol = participantVolumes[p.user_id] ?? 1.0;
            const isSelf = user?.id === p.user_id;
            return (
              <div
                key={p.user_id}
                className="flex flex-col items-center justify-center gap-3 rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-5"
              >
                <Avatar name={p.display_name} size="lg" isSpeaking={speaking && !p.muted} />
                <div className="text-center">
                  <p className="text-sm font-semibold">{p.display_name}</p>
                  <p className="text-xs text-[var(--vox-text-secondary)]">
                    {p.deafened
                      ? "Deafened"
                      : p.muted
                        ? "Muted"
                        : speaking
                          ? "Speaking"
                          : "Connected"}
                  </p>
                </div>
                {!isSelf && (
                  <label className="w-full max-w-[160px] text-[10px] text-[var(--vox-text-muted)] space-y-1">
                    <span className="flex justify-between">
                      <span>Volume</span>
                      <span>{Math.round(vol * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vol}
                      onChange={(e) => setParticipantVolume(p.user_id, Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <VoiceControls
            muted={liveMuted}
            deafened={liveDeafened}
            cameraOn={liveCameraOn}
            screenSharing={liveScreenSharing}
            onToggleMute={() => void toggleLiveMute()}
            onToggleDeafen={() => void toggleLiveDeafen()}
            onToggleCamera={() => void toggleLiveCamera()}
            onToggleScreenShare={() => void toggleLiveScreenShare()}
            onDisconnect={() => {
              if (sfuSession.mode === "call") {
                void hangupCall();
              } else {
                void leaveLiveChannel();
              }
            }}
          />
        </div>
      </div>
    );
  }

  if (activeCall) {
    return (
      <div className="flex flex-1 flex-col justify-between bg-[var(--vox-bg-surface)] p-6 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--vox-text-secondary)]">
            <Radio className="h-4 w-4 text-[var(--vox-success)]" />
            <span>P2P Voice Call — {channelName}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-1 text-xs text-[var(--vox-text-secondary)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
            <span>
              Direct P2P WebRTC · Opus 48kHz · {diagnostics?.relay_only ? "TURN Relay" : "P2P ICE"}{" "}
              ({activeCall.participants.length}/{activeCall.max_p2p_participants})
            </span>
          </div>
        </div>

        {voiceError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 px-3.5 py-2 text-xs text-[var(--vox-danger)]"
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={clearError}
              className="underline hover:opacity-80 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {upgradeNotice && (
          <div className="rounded-[var(--vox-radius-md)] border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
            {upgradeNotice}
          </div>
        )}

        {liveScreenSharing && (
          <div className="flex items-center justify-between gap-3 rounded-[var(--vox-radius-md)] border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs text-emerald-200">
            <span className="inline-flex items-center gap-2 font-medium">
              <Monitor className="h-4 w-4 text-emerald-400" />
              You are sharing your screen
            </span>
            <button
              type="button"
              onClick={() => void stopScreenShare()}
              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500 transition-colors"
            >
              Stop Sharing
            </button>
          </div>
        )}

        {videoTracks.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 max-w-5xl mx-auto w-full">
            {videoTracks.map((vt) => (
              <VideoTile key={vt.key} info={vt} />
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 my-auto max-w-4xl mx-auto w-full py-6">
          {activeCall.participants.map((p) => {
            const vol = participantVolumes[p.user_id] ?? 1.0;
            const isSelf = user?.id === p.user_id;
            return (
              <div
                key={p.user_id}
                className="flex flex-col items-center justify-center gap-3 rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-6"
              >
                <Avatar name={p.display_name} size="lg" isSpeaking={p.speaking && !p.muted} />
                <div className="text-center">
                  <p className="text-sm font-semibold">{p.display_name}</p>
                  <p className="text-xs text-[var(--vox-text-secondary)]">
                    {p.deafened ? "Deafened" : p.muted ? "Muted" : "Connected"}
                  </p>
                </div>
                {!isSelf && (
                  <label className="w-full max-w-[160px] text-[10px] text-[var(--vox-text-muted)] space-y-1">
                    <span className="flex justify-between">
                      <span>Volume</span>
                      <span>{Math.round(vol * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vol}
                      onChange={(e) => setParticipantVolume(p.user_id, Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>

        {diagnostics && (
          <div className="mx-auto flex flex-wrap items-center gap-4 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-4 py-2 text-[11px] text-[var(--vox-text-secondary)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--vox-text-primary)]">
              <Activity className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
              Diagnostics
            </span>
            <span>ICE: {diagnostics.ice_connection_state}</span>
            <span>Candidate: {diagnostics.candidate_type}</span>
            <span>
              RTT: {diagnostics.rtt_ms != null ? `${diagnostics.rtt_ms.toFixed(1)} ms` : "—"}
            </span>
            <span>Lost: {diagnostics.packets_lost}</span>
            <span>Codec: {diagnostics.codec}</span>
          </div>
        )}

        <div className="flex flex-col items-center gap-2">
          <VoiceControls
            muted={liveMuted}
            deafened={liveDeafened}
            cameraOn={liveCameraOn}
            screenSharing={liveScreenSharing}
            onToggleMute={() => void toggleLiveMute()}
            onToggleDeafen={() => void toggleLiveDeafen()}
            onToggleCamera={() => void toggleLiveCamera()}
            onToggleScreenShare={() => void toggleLiveScreenShare()}
            onDisconnect={() => void hangupCall()}
          />
        </div>
      </div>
    );
  }

  const muted = voiceSession?.muted ?? false;
  const deafened = voiceSession?.deafened ?? false;
  const cameraOn = voiceSession?.cameraOn ?? false;
  const screenSharing = voiceSession?.screenSharing ?? false;

  return (
    <div className="flex flex-1 flex-col justify-between bg-[var(--vox-bg-surface)] p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-[var(--vox-text-secondary)]">
          <Radio className="h-4 w-4 text-[var(--vox-success)]" />
          <span>Voice Stage Preview — {channelName}</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-1 text-xs text-[var(--vox-text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
          <span>Target: LiveKit SFU · Native Rust Media Engine (Phase 8–9)</span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 my-auto max-w-4xl mx-auto w-full py-8">
        <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-6">
          <Avatar
            name={currentUser.displayName}
            color={currentUser.color}
            size="lg"
            isSpeaking={!muted}
          />
          <div className="text-center">
            <p className="text-sm font-semibold">{currentUser.displayName}</p>
            <p className="text-xs text-[var(--vox-text-secondary)]">
              {muted ? "Muted" : "Speaking Preview"}
              {cameraOn ? " · Camera On" : ""}
              {screenSharing ? " · Sharing Screen" : ""}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        <VoiceControls
          muted={muted}
          deafened={deafened}
          cameraOn={cameraOn}
          screenSharing={screenSharing}
          onToggleMute={togglePreviewMute}
          onToggleDeafen={togglePreviewDeafen}
          onToggleCamera={toggleCamera}
          onToggleScreenShare={toggleScreenShare}
          onDisconnect={leavePreviewVoice}
        />
        <p className="text-[11px] text-[var(--vox-text-muted)]">
          UI controls preview only — sign in to a Vox server to join live voice channels.
        </p>
      </div>
    </div>
  );
}

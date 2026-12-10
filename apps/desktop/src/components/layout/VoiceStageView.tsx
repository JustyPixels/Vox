import { useEffect, useRef, useState } from "react";
import {
  Expand,
  Maximize2,
  Minimize2,
  Monitor,
  PictureInPicture2,
  Radio,
  ShieldCheck,
  Shrink,
  Video,
  Volume2,
} from "lucide-react";

import { isTauriRuntime } from "../../lib/ipc";
import type { SfuVideoTrackInfo } from "../../lib/sfuClient";
import { useAuthStore } from "../../stores/authStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, VoiceControls } from "../ui";
import { ScreenShareModal } from "./ScreenShareModal";

function TrackVideo({
  info,
  contain = false,
  videoRefExternal,
}: {
  info: SfuVideoTrackInfo;
  contain?: boolean;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = videoRefExternal ?? internalRef;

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
  }, [info.track, info.mediaStreamTrack, videoRef]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={info.isLocal}
      className={`h-full w-full ${contain ? "object-contain" : "object-cover"}`}
    />
  );
}

function useFullscreenToggle(containerRef: React.RefObject<HTMLDivElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [containerRef]);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  return { isFullscreen, toggleFullscreen };
}

function togglePictureInPicture(videoEl: HTMLVideoElement | null) {
  if (!videoEl || typeof document === "undefined") return;
  if (document.pictureInPictureElement === videoEl) {
    void document.exitPictureInPicture?.().catch(() => {});
  } else if (typeof videoEl.requestPictureInPicture === "function") {
    void videoEl.requestPictureInPicture().catch(() => {});
  }
}

interface StageParticipant {
  user_id: string;
  display_name: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
}

function ParticipantStageCard({
  participant,
  isSelf,
  speaking,
  cameraTrack,
  volume,
  onVolumeChange,
  spotlighted,
  onToggleSpotlight,
}: {
  participant: StageParticipant;
  isSelf: boolean;
  speaking: boolean;
  cameraTrack?: SfuVideoTrackInfo;
  volume: number;
  onVolumeChange: (v: number) => void;
  spotlighted: boolean;
  onToggleSpotlight: () => void;
}) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreenToggle(tileRef);
  const pipSupported = typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled);

  return (
    <div
      ref={tileRef}
      onDoubleClick={() => {
        if (cameraTrack) toggleFullscreen();
      }}
      className={`group relative flex flex-col items-center justify-center overflow-hidden rounded-[var(--vox-radius-lg)] border bg-[var(--vox-bg-elevated)] transition-all ${
        spotlighted ? "w-full max-w-4xl aspect-video" : "w-72 sm:w-80 aspect-video"
      } ${
        speaking && !participant.muted
          ? "border-emerald-400 ring-2 ring-emerald-400/35"
          : "border-[var(--vox-border-subtle)]"
      }`}
    >
      {cameraTrack ? (
        <>
          <TrackVideo info={cameraTrack} videoRefExternal={videoRef} />
          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {pipSupported && (
              <button
                type="button"
                onClick={() => togglePictureInPicture(videoRef.current)}
                aria-label="Pop out Picture-in-Picture"
                title="Picture-in-Picture"
                className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
            >
              {isFullscreen ? (
                <Shrink className="h-3.5 w-3.5" />
              ) : (
                <Expand className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onToggleSpotlight}
              aria-label={spotlighted ? "Exit spotlight" : "Spotlight video"}
              title={spotlighted ? "Exit Spotlight" : "Spotlight"}
              className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
            >
              {spotlighted ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm">
            <Video className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
            <span>
              {participant.display_name}
              {isSelf ? " (You)" : ""}
            </span>
          </div>
          {!isSelf && (
            <div className="absolute bottom-2 right-2 flex items-center gap-2 rounded-md bg-black/75 px-2.5 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
              <span>{Math.round(volume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-16"
              />
            </div>
          )}
        </>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 p-4">
          <Avatar
            name={participant.display_name}
            size="lg"
            isSpeaking={speaking && !participant.muted}
          />
          <div className="text-center">
            <p className="text-sm font-semibold">
              {participant.display_name}
              {isSelf ? " (You)" : ""}
            </p>
            <p className="text-xs text-[var(--vox-text-secondary)]">
              {participant.deafened
                ? "Deafened"
                : participant.muted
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
                <span>{Math.round(volume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-full"
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

function ScreenTile({
  info,
  spotlighted,
  onToggleSpotlight,
  screenVolume,
  onScreenVolumeChange,
}: {
  info: SfuVideoTrackInfo;
  spotlighted: boolean;
  onToggleSpotlight: () => void;
  screenVolume: number;
  onScreenVolumeChange: (v: number) => void;
}) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreenToggle(tileRef);
  const pipSupported = typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled);

  return (
    <div
      ref={tileRef}
      onDoubleClick={toggleFullscreen}
      className={`group relative overflow-hidden rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-black transition-all ${
        spotlighted ? "w-full max-w-4xl aspect-video" : "w-72 sm:w-80 aspect-video"
      }`}
    >
      <TrackVideo info={info} contain videoRefExternal={videoRef} />
      <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        {pipSupported && (
          <button
            type="button"
            onClick={() => togglePictureInPicture(videoRef.current)}
            aria-label="Pop out screen share"
            title="Picture-in-Picture"
            className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
        >
          {isFullscreen ? <Shrink className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleSpotlight}
          aria-label={spotlighted ? "Exit spotlight" : "Spotlight screen share"}
          title={spotlighted ? "Exit Spotlight" : "Spotlight"}
          className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
        >
          {spotlighted ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm">
        <Monitor className="h-3.5 w-3.5 text-emerald-400" />
        <span>
          {info.participantName} · Screen
          {info.isLocal ? " (You)" : ""}
        </span>
      </div>
      {!info.isLocal && (
        <div className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
          <Volume2 className="h-3 w-3 text-emerald-400 shrink-0" />
          <span>{Math.round(screenVolume * 100)}%</span>
          <input
            type="range"
            aria-label={`Screen audio volume for ${info.participantName}`}
            min={0}
            max={1}
            step={0.05}
            value={screenVolume}
            onChange={(e) => onScreenVolumeChange(Number(e.target.value))}
            className="w-16"
          />
        </div>
      )}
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
    screenAudioVolumes,
    settings,
    muted: liveMuted,
    deafened: liveDeafened,
    cameraOn: liveCameraOn,
    screenSharing: liveScreenSharing,
    setParticipantVolume,
    setScreenAudioVolume,
    toggleMute: toggleLiveMute,
    toggleDeafen: toggleLiveDeafen,
    toggleCamera: toggleLiveCamera,
    toggleScreenShare: toggleLiveScreenShare,
    startNativeScreenShareWithSelection,
    stopScreenShare,
    leaveVoiceChannel: leaveLiveChannel,
    hangupCall,
  } = useVoiceStore();

  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);

  const handleScreenShareButton = () => {
    if (liveScreenSharing) {
      void stopScreenShare();
    } else if (isTauriRuntime()) {
      setSharePickerOpen(true);
    } else {
      void toggleLiveScreenShare();
    }
  };

  if (sfuSession || activeCall) {
    const participants: StageParticipant[] =
      sfuSession?.mode === "channel" && sfuSession.channelId
        ? (voiceChannelStates[sfuSession.channelId]?.participants ?? [])
        : (activeCall?.participants ?? []);

    const screenTracks = videoTracks.filter((vt) => vt.source === "screen_share");
    const findCameraFor = (userId: string, isSelf: boolean) =>
      videoTracks.find(
        (vt) =>
          vt.source === "camera" && (vt.participantIdentity === userId || (isSelf && vt.isLocal)),
      );

    const spotlightedScreen = screenTracks.find((s) => s.key === spotlightKey) ?? null;
    const spotlightedCamParticipant = participants.find(
      (p) =>
        `cam:${p.user_id}` === spotlightKey && findCameraFor(p.user_id, user?.id === p.user_id),
    );

    return (
      <div className="flex flex-1 flex-col justify-between bg-[var(--vox-bg-surface)] p-6 gap-4 overflow-y-auto">
        {/* Centered Unified Stage */}
        <div className="my-auto flex flex-col items-center justify-center gap-4 w-full max-w-6xl mx-auto py-4">
          {spotlightedScreen && (
            <div className="flex w-full justify-center">
              <ScreenTile
                info={spotlightedScreen}
                spotlighted
                onToggleSpotlight={() => setSpotlightKey(null)}
                screenVolume={screenAudioVolumes[spotlightedScreen.participantIdentity] ?? 1.0}
                onScreenVolumeChange={(v) =>
                  setScreenAudioVolume(spotlightedScreen.participantIdentity, v)
                }
              />
            </div>
          )}

          {spotlightedCamParticipant && (
            <div className="flex w-full justify-center">
              <ParticipantStageCard
                participant={spotlightedCamParticipant}
                isSelf={user?.id === spotlightedCamParticipant.user_id}
                speaking={
                  activeSpeakerIds.includes(spotlightedCamParticipant.user_id) ||
                  spotlightedCamParticipant.speaking
                }
                cameraTrack={findCameraFor(
                  spotlightedCamParticipant.user_id,
                  user?.id === spotlightedCamParticipant.user_id,
                )}
                volume={participantVolumes[spotlightedCamParticipant.user_id] ?? 1.0}
                onVolumeChange={(v) => setParticipantVolume(spotlightedCamParticipant.user_id, v)}
                spotlighted
                onToggleSpotlight={() => setSpotlightKey(null)}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-4 w-full">
            {screenTracks
              .filter((st) => st.key !== spotlightKey)
              .map((st) => (
                <ScreenTile
                  key={st.key}
                  info={st}
                  spotlighted={false}
                  onToggleSpotlight={() => setSpotlightKey(st.key)}
                  screenVolume={screenAudioVolumes[st.participantIdentity] ?? 1.0}
                  onScreenVolumeChange={(v) => setScreenAudioVolume(st.participantIdentity, v)}
                />
              ))}

            {participants
              .filter((p) => `cam:${p.user_id}` !== spotlightKey)
              .map((p) => {
                const isSelf = user?.id === p.user_id;
                const speaking = activeSpeakerIds.includes(p.user_id) || p.speaking;
                const cam = findCameraFor(p.user_id, isSelf);
                return (
                  <ParticipantStageCard
                    key={p.user_id}
                    participant={p}
                    isSelf={isSelf}
                    speaking={speaking}
                    cameraTrack={cam}
                    volume={participantVolumes[p.user_id] ?? 1.0}
                    onVolumeChange={(v) => setParticipantVolume(p.user_id, v)}
                    spotlighted={false}
                    onToggleSpotlight={() => {
                      if (cam) setSpotlightKey(`cam:${p.user_id}`);
                    }}
                  />
                );
              })}
          </div>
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
            onToggleScreenShare={handleScreenShareButton}
            onDisconnect={() => {
              if (sfuSession?.mode === "channel") {
                void leaveLiveChannel();
              } else {
                void hangupCall();
              }
            }}
          />
        </div>

        <ScreenShareModal
          open={sharePickerOpen}
          onOpenChange={setSharePickerOpen}
          defaultResolution={settings.screen_resolution}
          defaultAudio={settings.screen_share_audio}
          onConfirm={async (sel) => {
            await startNativeScreenShareWithSelection(sel);
          }}
        />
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
          <span>Target: LiveKit SFU · Direct P2P WebRTC</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-4 my-auto max-w-4xl mx-auto w-full py-8">
        <div className="flex w-72 sm:w-80 aspect-video flex-col items-center justify-center gap-3 rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-6">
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

import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";

import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

export interface VoiceControlsProps {
  muted: boolean;
  deafened: boolean;
  cameraOn?: boolean;
  screenSharing?: boolean;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onDisconnect: () => void;
  compact?: boolean;
}

export function VoiceControls({
  muted,
  deafened,
  cameraOn = false,
  screenSharing = false,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onDisconnect,
  compact = false,
}: VoiceControlsProps) {
  const btnSize = compact ? "h-8 w-8" : "h-10 w-10";

  return (
    <div className="flex items-center gap-2">
      <Tooltip content={muted ? "Unmute Microphone" : "Mute Microphone"}>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
          className={cn(
            "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
            btnSize,
            muted
              ? "bg-[var(--vox-danger)]/20 border-[var(--vox-danger)]/50 text-[var(--vox-danger)]"
              : "bg-[var(--vox-bg-elevated)] border-[var(--vox-border-subtle)] text-[var(--vox-text-primary)] hover:border-[var(--vox-accent)]",
          )}
        >
          {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
      </Tooltip>

      <Tooltip content={deafened ? "Undeafen Audio" : "Deafen Audio"}>
        <button
          type="button"
          onClick={onToggleDeafen}
          aria-label={deafened ? "Undeafen" : "Deafen"}
          aria-pressed={deafened}
          className={cn(
            "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
            btnSize,
            deafened
              ? "bg-[var(--vox-danger)]/20 border-[var(--vox-danger)]/50 text-[var(--vox-danger)]"
              : "bg-[var(--vox-bg-elevated)] border-[var(--vox-border-subtle)] text-[var(--vox-text-primary)] hover:border-[var(--vox-accent)]",
          )}
        >
          {deafened ? <HeadphoneOff className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}
        </button>
      </Tooltip>

      {onToggleCamera && (
        <Tooltip content={cameraOn ? "Turn Off Camera" : "Turn On Camera"}>
          <button
            type="button"
            onClick={onToggleCamera}
            aria-label={cameraOn ? "Turn Off Camera" : "Turn On Camera"}
            aria-pressed={cameraOn}
            className={cn(
              "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
              btnSize,
              cameraOn
                ? "bg-[var(--vox-accent-subtle)] border-[var(--vox-accent)] text-[var(--vox-accent)]"
                : "bg-[var(--vox-bg-elevated)] border-[var(--vox-border-subtle)] text-[var(--vox-text-primary)] hover:border-[var(--vox-accent)]",
            )}
          >
            {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </button>
        </Tooltip>
      )}

      {onToggleScreenShare && (
        <Tooltip content={screenSharing ? "Stop Screen Share" : "Share Screen"}>
          <button
            type="button"
            onClick={onToggleScreenShare}
            aria-label={screenSharing ? "Stop Screen Share" : "Share Screen"}
            aria-pressed={screenSharing}
            className={cn(
              "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
              btnSize,
              screenSharing
                ? "bg-[var(--vox-accent-subtle)] border-[var(--vox-accent)] text-[var(--vox-accent)]"
                : "bg-[var(--vox-bg-elevated)] border-[var(--vox-border-subtle)] text-[var(--vox-text-primary)] hover:border-[var(--vox-accent)]",
            )}
          >
            <MonitorUp className="h-4 w-4" />
          </button>
        </Tooltip>
      )}

      <Tooltip content="Disconnect Voice">
        <button
          type="button"
          onClick={onDisconnect}
          aria-label="Disconnect Voice"
          className={cn(
            "inline-flex items-center justify-center rounded-full bg-[var(--vox-danger)] text-white hover:opacity-90 transition-opacity cursor-pointer",
            btnSize,
          )}
        >
          <PhoneOff className="h-4 w-4" />
        </button>
      </Tooltip>
    </div>
  );
}

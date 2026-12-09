import { useEffect, useRef, useState } from "react";
import { AlertTriangle, MonitorOff, PhoneOff, Server, ShieldCheck, Wifi } from "lucide-react";

import { cn } from "../../lib/cn";
import { useAuthStore } from "../../stores/authStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Button, Tooltip } from "../ui";

function PingSparkline({ samples }: { samples: number[] }) {
  if (samples.length < 2) {
    return (
      <div className="flex h-12 items-center justify-center rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)]/70 text-[11px] text-[var(--vox-text-muted)]">
        Collecting ping samples...
      </div>
    );
  }

  const width = 228;
  const height = 44;
  const max = Math.max(60, ...samples);
  const min = Math.min(...samples);
  const span = Math.max(10, max - min);

  const points = samples
    .map((v, i) => {
      const x = (i / (samples.length - 1)) * (width - 8) + 4;
      const y = height - 6 - ((v - min) / span) * (height - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)]/70 p-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-11 w-full overflow-visible"
        aria-label="Ping over time graph"
      >
        <polyline
          fill="none"
          stroke="var(--vox-accent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={points}
        />
      </svg>
    </div>
  );
}

export function ConnectionStatusDock() {
  const { serverUrl } = useAuthStore();
  const {
    activeCall,
    sfuSession,
    screenSharing,
    diagnostics,
    pingHistory,
    currentPingMs,
    upgradeNotice,
    error: voiceError,
    clearError,
    stopScreenShare,
    hangupCall,
    leaveVoiceChannel,
  } = useVoiceStore();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  if (!sfuSession && !activeCall) {
    return null;
  }

  const isSfu = Boolean(sfuSession);
  const rawState = isSfu
    ? (sfuSession?.connectionState ?? "connecting")
    : (diagnostics?.ice_connection_state ?? "connecting");
  const isConnected = rawState === "connected" || rawState === "completed";

  const pingColor =
    voiceError != null
      ? "text-[var(--vox-danger)]"
      : !isConnected
        ? "text-amber-400"
        : currentPingMs == null || currentPingMs < 80
          ? "text-[var(--vox-success)]"
          : currentPingMs < 180
            ? "text-amber-400"
            : "text-[var(--vox-danger)]";

  const transportLabel = isSfu
    ? "LiveKit SFU"
    : diagnostics?.relay_only
      ? "Direct P2P (TURN Relay)"
      : "Direct P2P WebRTC";

  const channelLabel = isSfu
    ? `${sfuSession?.channelName ?? "Voice"}${
        sfuSession?.communityName ? ` · ${sfuSession.communityName}` : ""
      }`
    : `${activeCall?.participants.length ?? 1} participant${
        (activeCall?.participants.length ?? 1) === 1 ? "" : "s"
      }`;

  const avgPing =
    pingHistory.length > 0
      ? Math.round(pingHistory.reduce((acc, v) => acc + v, 0) / pingHistory.length)
      : null;

  return (
    <div
      ref={containerRef}
      className="relative border-t border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)]/75 px-2.5 py-2"
    >
      {popoverOpen && (
        <div
          role="dialog"
          aria-label="Connection details"
          className="vox-animate-view absolute bottom-full left-2 right-2 mb-2 z-40 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] p-3 shadow-[var(--vox-shadow-lg)] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Wifi className={cn("h-3.5 w-3.5", pingColor)} />
              <span>{isConnected ? "Voice Connected" : `Status: ${rawState}`}</span>
            </div>
            {currentPingMs != null && (
              <span className={cn("font-mono text-xs font-semibold", pingColor)}>
                {currentPingMs} ms
              </span>
            )}
          </div>

          <div className="space-y-1 text-[11px] text-[var(--vox-text-secondary)]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[var(--vox-text-muted)]">
                <ShieldCheck className="h-3 w-3" />
                Transport
              </span>
              <span className="font-medium text-[var(--vox-text-primary)]">{transportLabel}</span>
            </div>
            {serverUrl && (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[var(--vox-text-muted)]">
                  <Server className="h-3 w-3" />
                  Server
                </span>
                <span className="truncate max-w-[140px] font-mono text-[10px]">
                  {serverUrl.replace(/^https?:\/\//, "")}
                </span>
              </div>
            )}
            {!isSfu && diagnostics && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--vox-text-muted)]">ICE / Candidate</span>
                  <span>
                    {diagnostics.ice_connection_state} · {diagnostics.candidate_type}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--vox-text-muted)]">Codec / Loss</span>
                  <span>
                    {diagnostics.codec} · {diagnostics.packets_lost} lost
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-[var(--vox-text-muted)]">
              <span>Ping over time</span>
              <span>{avgPing != null ? `avg ${avgPing} ms` : "—"}</span>
            </div>
            <PingSparkline samples={pingHistory} />
          </div>

          {upgradeNotice && (
            <div className="rounded-[var(--vox-radius-sm)] border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
              {upgradeNotice}
            </div>
          )}

          {voiceError && (
            <div className="flex items-start justify-between gap-2 rounded-[var(--vox-radius-sm)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 px-2.5 py-1.5 text-[11px] text-[var(--vox-danger)]">
              <span className="inline-flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{voiceError}</span>
              </span>
              <button
                type="button"
                onClick={clearError}
                className="underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-label="Inspect voice connection"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--vox-radius-sm)] px-1.5 py-1 text-left hover:bg-[var(--vox-bg-hover)] transition-colors cursor-pointer"
        >
          <Wifi className={cn("h-4 w-4 shrink-0", pingColor)} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className={cn("truncate text-xs font-semibold", pingColor)}>
                {isConnected ? "Voice Connected" : "Connecting..."}
              </span>
              {currentPingMs != null && (
                <span className="text-[10px] font-mono text-[var(--vox-text-muted)]">
                  {currentPingMs}ms
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-[var(--vox-text-secondary)]">{channelLabel}</p>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {screenSharing && (
            <Tooltip content="Stop Screen Share">
              <Button
                variant="icon"
                aria-label="Stop screen sharing"
                onClick={() => void stopScreenShare()}
                className="text-emerald-400 hover:bg-emerald-500/15"
              >
                <MonitorOff className="h-4 w-4" />
              </Button>
            </Tooltip>
          )}
          <Tooltip content={isSfu && sfuSession?.mode === "channel" ? "Disconnect" : "Hang up"}>
            <Button
              variant="icon"
              aria-label={
                isSfu && sfuSession?.mode === "channel"
                  ? "Disconnect voice channel"
                  : "Disconnect voice call"
              }
              onClick={() => {
                setPopoverOpen(false);
                if (sfuSession?.mode === "channel") {
                  void leaveVoiceChannel();
                } else {
                  void hangupCall();
                }
              }}
              className="text-[var(--vox-danger)] hover:bg-[var(--vox-danger)]/15"
            >
              <PhoneOff className="h-4 w-4" />
            </Button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

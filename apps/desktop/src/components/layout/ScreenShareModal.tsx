import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppWindow, Monitor, RefreshCw, Volume2 } from "lucide-react";

import { formatError, screenListSources, type ScreenSourceDto } from "../../lib/ipc";
import { Button, Modal, Switch } from "../ui";

export interface ScreenShareSelection {
  sourceId: string;
  resolution: string;
  shareAudio: boolean;
  label: string;
  kind: "screen" | "window";
}

export function ScreenShareModal({
  open,
  onOpenChange,
  defaultResolution,
  defaultAudio,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultResolution: string;
  defaultAudio: boolean;
  onConfirm: (selection: ScreenShareSelection) => Promise<void>;
}) {
  const [tab, setTab] = useState<"window" | "screen">("window");
  const [sources, setSources] = useState<ScreenSourceDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<string>(defaultResolution || "1080p30");
  const [shareAudio, setShareAudio] = useState<boolean>(defaultAudio);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refreshingRef = useRef(false);

  const loadSources = useCallback(async (silent = false) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const list = await screenListSources();
      setSources(list);
      const firstWin = list.find((s) => s.kind === "window");
      const firstScr = list.find((s) => s.kind === "screen");
      setSelectedId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return firstWin?.id ?? firstScr?.id ?? null;
      });
      if (!silent && !firstWin && firstScr) {
        setTab("screen");
      }
    } catch (err) {
      if (!silent) {
        setError(formatError(err, "Failed to enumerate screens and applications."));
      }
    } finally {
      refreshingRef.current = false;
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setResolution(defaultResolution || "1080p30");
    setShareAudio(defaultAudio);
    void loadSources(false);

    const timer = window.setInterval(() => {
      if (!starting) {
        void loadSources(true);
      }
    }, 2500);

    return () => {
      window.clearInterval(timer);
    };
  }, [open, defaultResolution, defaultAudio, starting, loadSources]);

  const filtered = useMemo(
    () => sources.filter((s) => (tab === "screen" ? s.kind === "screen" : s.kind === "window")),
    [sources, tab],
  );

  const selected = sources.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  const handleConfirm = async () => {
    if (!selected) return;
    setStarting(true);
    setError(null);
    try {
      await onConfirm({
        sourceId: selected.id,
        resolution,
        shareAudio,
        label: selected.title,
        kind: selected.kind === "screen" ? "screen" : "window",
      });
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err, "Failed to start screen share."));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Share Screen or Application"
      description="Native capture with isolated per-app audio or echo-free system audio"
      className="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-1">
            <button
              type="button"
              onClick={() => {
                setTab("window");
                const first = sources.find((s) => s.kind === "window");
                if (first) setSelectedId(first.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[var(--vox-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === "window"
                  ? "bg-[var(--vox-accent)] text-white"
                  : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)]"
              }`}
            >
              <AppWindow className="h-3.5 w-3.5" />
              <span>Applications</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("screen");
                const first = sources.find((s) => s.kind === "screen");
                if (first) setSelectedId(first.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[var(--vox-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === "screen"
                  ? "bg-[var(--vox-accent)] text-white"
                  : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)]"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Screens</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Auto-updating
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadSources(false)}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--vox-radius-sm)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 px-3 py-2 text-xs text-[var(--vox-danger)]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-72 overflow-y-auto pr-1">
          {filtered.map((src) => {
            const active = selected?.id === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => setSelectedId(src.id)}
                className={`group flex flex-col overflow-hidden rounded-[var(--vox-radius-md)] border text-left transition-all cursor-pointer ${
                  active
                    ? "border-[var(--vox-accent)] ring-2 ring-[var(--vox-accent)]/40 bg-[var(--vox-bg-elevated)]"
                    : "border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] hover:border-[var(--vox-accent)]/60"
                }`}
              >
                <div className="aspect-video w-full bg-black/80 overflow-hidden flex items-center justify-center">
                  {src.thumbnail_data_url ? (
                    <img
                      src={src.thumbnail_data_url}
                      alt={src.title}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Monitor className="h-6 w-6 text-[var(--vox-text-muted)]" />
                  )}
                </div>
                <div className="p-2 space-y-0.5">
                  <p className="truncate text-xs font-medium text-[var(--vox-text-primary)]">
                    {src.title}
                  </p>
                  <p className="truncate text-[10px] text-[var(--vox-text-muted)]">
                    {src.app_name ?? "Display"} · {src.width}×{src.height}
                  </p>
                </div>
              </button>
            );
          })}
          {!loading && filtered.length === 0 && (
            <p className="col-span-full py-8 text-center text-xs text-[var(--vox-text-muted)]">
              No {tab === "screen" ? "displays" : "visible application windows"} found.
            </p>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3">
          <div className="space-y-1.5">
            <label
              htmlFor="share-quality-select"
              className="block text-[11px] font-medium text-[var(--vox-text-secondary)]"
            >
              Stream Quality
            </label>
            <select
              id="share-quality-select"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--vox-text-primary)]"
            >
              <option value="720p30">720p · 30 FPS (Smooth / Low Bandwidth)</option>
              <option value="1080p30">1080p · 30 FPS (Crisp Text)</option>
              <option value="1080p60">1080p · 60 FPS (High Motion / Gaming)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--vox-text-primary)]">
                <Volume2 className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
                <span>{tab === "window" ? "Share Application Audio" : "Share System Audio"}</span>
              </div>
              <p className="text-[11px] text-[var(--vox-text-muted)]">
                {tab === "window"
                  ? "Captures only audio from the selected app."
                  : "Captures full desktop audio (excludes Vox voice echo)."}
              </p>
            </div>
            <Switch checked={shareAudio} onCheckedChange={setShareAudio} aria-label="Share Audio" />
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={starting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!selected || starting}
            loading={starting}
            onClick={() => void handleConfirm()}
          >
            Go Live
          </Button>
        </div>
      </div>
    </Modal>
  );
}

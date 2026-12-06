import { Hash, Volume2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { NotificationBadge } from "./NotificationBadge";

export interface ChannelItemProps {
  name: string;
  kind: "text" | "voice";
  active?: boolean;
  unread?: boolean;
  mentionCount?: number;
  connectedCount?: number;
  onClick: () => void;
}

export function ChannelItem({
  name,
  kind,
  active = false,
  unread = false,
  mentionCount = 0,
  connectedCount = 0,
  onClick,
}: ChannelItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex w-full items-center gap-2 rounded-[var(--vox-radius-sm)] px-2.5 py-1.5 text-sm transition-colors cursor-pointer text-left",
        active
          ? "bg-[var(--vox-bg-active)] text-[var(--vox-text-primary)] font-medium"
          : unread
            ? "text-[var(--vox-text-primary)] font-medium hover:bg-[var(--vox-bg-hover)]"
            : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)] hover:bg-[var(--vox-bg-hover)]",
      )}
    >
      {unread && !active && (
        <span
          aria-hidden="true"
          className="absolute left-0.5 h-2 w-1 rounded-full bg-[var(--vox-accent)]"
        />
      )}
      {kind === "text" ? (
        <Hash className="h-4 w-4 shrink-0 text-[var(--vox-text-muted)]" />
      ) : (
        <Volume2 className="h-4 w-4 shrink-0 text-[var(--vox-text-muted)]" />
      )}
      <span className="truncate flex-1">{name}</span>
      {mentionCount > 0 && <NotificationBadge count={mentionCount} />}
      {kind === "voice" && connectedCount > 0 && (
        <span className="text-[11px] font-mono text-[var(--vox-success)]">{connectedCount}</span>
      )}
    </button>
  );
}

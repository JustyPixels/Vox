import { cn } from "../../lib/cn";
import { useProfileMediaUrl } from "../../lib/profileMedia";

export type PresenceStatus = "online" | "idle" | "dnd" | "offline";
export type AvatarSize = "xs" | "sm" | "md" | "lg";

export interface AvatarProps {
  name: string;
  src?: string;
  userId?: string;
  avatarKey?: string;
  color?: string;
  size?: AvatarSize;
  status?: PresenceStatus;
  isSpeaking?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
};

const STATUS_DOT_CLASSES: Record<PresenceStatus, string> = {
  online: "bg-[var(--vox-success)]",
  idle: "bg-[var(--vox-warning)]",
  dnd: "bg-[var(--vox-danger)]",
  offline: "bg-[var(--vox-text-muted)]",
};

export function Avatar({
  name,
  src,
  userId,
  avatarKey,
  color = "#14b8a6",
  size = "md",
  status,
  isSpeaking = false,
  className,
}: AvatarProps) {
  const fetchedSrc = useProfileMediaUrl(userId, "avatar", avatarKey);
  const resolvedSrc = src ?? fetchedSrc;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      <div
        className={cn(
          "flex items-center justify-center rounded-full font-semibold text-white overflow-hidden select-none transition-shadow",
          SIZE_CLASSES[size],
          isSpeaking &&
            "ring-2 ring-[var(--vox-success)] ring-offset-2 ring-offset-[var(--vox-bg-surface)]",
        )}
        style={{ backgroundColor: resolvedSrc ? undefined : color }}
      >
        {resolvedSrc ? (
          <img src={resolvedSrc} alt={name} className="h-full w-full object-cover" />
        ) : (
          <span>{initials || "?"}</span>
        )}
      </div>
      {status && (
        <span
          title={status}
          aria-label={`Status: ${status}`}
          className={cn(
            "absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-[var(--vox-bg-sidebar)]",
            size === "xs" || size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3",
            STATUS_DOT_CLASSES[status],
          )}
        />
      )}
    </div>
  );
}

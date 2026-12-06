import { cn } from "../../lib/cn";

export function NotificationBadge({ count, className }: { count?: number; className?: string }) {
  if (count !== undefined && count <= 0) {
    return null;
  }

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-full bg-[var(--vox-danger)] text-white font-bold leading-none",
        count === undefined ? "h-2.5 w-2.5" : "min-w-[18px] h-[18px] px-1 text-[10px]",
        className,
      )}
    >
      {count !== undefined ? (count > 99 ? "99+" : count) : null}
    </span>
  );
}

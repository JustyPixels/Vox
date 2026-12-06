import type { ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";

import { Button } from "./Button";

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <Loader2 className="h-7 w-7 animate-spin text-[var(--vox-accent)]" />
      <p className="text-sm font-medium text-[var(--vox-text-secondary)]">{label}</p>
      <div className="mt-2 w-full max-w-md space-y-2.5">
        <div className="h-10 rounded-[var(--vox-radius-md)] bg-[var(--vox-bg-elevated)] animate-pulse" />
        <div className="h-10 w-5/6 rounded-[var(--vox-radius-md)] bg-[var(--vox-bg-elevated)] animate-pulse" />
      </div>
    </div>
  );
}

export function ErrorState({
  title = "Unable to load content",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--vox-danger)]/15 text-[var(--vox-danger)]">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <div className="max-w-sm space-y-1">
        <h3 className="text-sm font-semibold text-[var(--vox-text-primary)]">{title}</h3>
        <p className="text-xs text-[var(--vox-text-secondary)]">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--vox-bg-elevated)] text-[var(--vox-text-muted)] border border-[var(--vox-border-subtle)]">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <div className="max-w-sm space-y-1">
        <h3 className="text-sm font-semibold text-[var(--vox-text-primary)]">{title}</h3>
        <p className="text-xs text-[var(--vox-text-secondary)]">{description}</p>
      </div>
      {action}
    </div>
  );
}

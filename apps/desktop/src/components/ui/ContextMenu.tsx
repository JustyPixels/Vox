import type { ReactNode } from "react";
import * as RadixContextMenu from "@radix-ui/react-context-menu";

import { cn } from "../../lib/cn";

export function ContextMenu({ children, items }: { children: ReactNode; items: ReactNode }) {
  return (
    <RadixContextMenu.Root>
      <RadixContextMenu.Trigger asChild>{children}</RadixContextMenu.Trigger>
      <RadixContextMenu.Portal>
        <RadixContextMenu.Content className="z-50 min-w-[170px] rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-1.5 shadow-[var(--vox-shadow-lg)]">
          {items}
        </RadixContextMenu.Content>
      </RadixContextMenu.Portal>
    </RadixContextMenu.Root>
  );
}

export function ContextMenuItem({
  children,
  onSelect,
  destructive = false,
  icon,
}: {
  children: ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  icon?: ReactNode;
}) {
  return (
    <RadixContextMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex items-center gap-2 rounded-[var(--vox-radius-sm)] px-2.5 py-1.5 text-xs font-medium cursor-pointer outline-none select-none transition-colors",
        destructive
          ? "text-[var(--vox-danger)] focus:bg-[var(--vox-danger)]/15"
          : "text-[var(--vox-text-primary)] focus:bg-[var(--vox-bg-hover)]",
      )}
    >
      {icon}
      <span>{children}</span>
    </RadixContextMenu.Item>
  );
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className="my-1 h-px bg-[var(--vox-border-subtle)]" />;
}

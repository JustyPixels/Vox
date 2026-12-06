import * as RadixSwitch from "@radix-ui/react-switch";

import { cn } from "../../lib/cn";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
  id?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
  "aria-label": ariaLabel,
}: SwitchProps) {
  return (
    <RadixSwitch.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-[var(--vox-border-subtle)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        checked ? "bg-[var(--vox-accent)] border-[var(--vox-accent)]" : "bg-[var(--vox-bg-canvas)]",
      )}
    >
      <RadixSwitch.Thumb
        className={cn(
          "pointer-events-none block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-4.5" : "translate-x-0.5",
        )}
      />
    </RadixSwitch.Root>
  );
}

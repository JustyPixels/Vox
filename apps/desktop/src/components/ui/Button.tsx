import { type ButtonHTMLAttributes, forwardRef } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--vox-accent)] text-[var(--vox-accent-fg)] hover:bg-[var(--vox-accent-hover)] font-semibold shadow-sm",
  secondary:
    "bg-[var(--vox-bg-elevated)] text-[var(--vox-text-primary)] border border-[var(--vox-border-subtle)] hover:border-[var(--vox-border-strong)] hover:bg-[var(--vox-bg-hover)]",
  ghost:
    "bg-transparent text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)] hover:bg-[var(--vox-bg-hover)]",
  danger: "bg-[var(--vox-danger)] text-white hover:opacity-90 font-semibold shadow-sm",
  icon: "bg-transparent text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)] hover:bg-[var(--vox-bg-hover)] p-1.5",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-xs rounded-[var(--vox-radius-sm)] gap-1.5",
  md: "h-9 px-3.5 text-sm rounded-[var(--vox-radius-sm)] gap-2",
  lg: "h-10 px-5 text-sm rounded-[var(--vox-radius-md)] gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "secondary",
      size = "md",
      loading = false,
      disabled,
      children,
      type = "button",
      ...props
    },
    ref,
  ) => {
    const isIcon = variant === "icon";
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center font-medium transition-colors cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed",
          VARIANT_CLASSES[variant],
          isIcon ? "rounded-[var(--vox-radius-sm)]" : SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

Button.displayName = "Button";

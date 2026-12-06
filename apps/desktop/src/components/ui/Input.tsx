import { forwardRef, type InputHTMLAttributes, type ReactNode, useId } from "react";

import { cn } from "../../lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leadingIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, leadingIcon, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label htmlFor={inputId} className="text-xs font-medium text-[var(--vox-text-secondary)]">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leadingIcon && (
            <span className="pointer-events-none absolute left-3 text-[var(--vox-text-muted)]">
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            className={cn(
              "w-full h-9 rounded-[var(--vox-radius-sm)] border bg-[var(--vox-bg-canvas)] px-3 text-sm text-[var(--vox-text-primary)] placeholder:text-[var(--vox-text-muted)] transition-colors",
              error
                ? "border-[var(--vox-danger)]"
                : "border-[var(--vox-border-subtle)] focus:border-[var(--vox-accent)]",
              Boolean(leadingIcon) && "pl-9",
              className,
            )}
            {...props}
          />
        </div>
        {error && (
          <p role="alert" className="text-xs text-[var(--vox-danger)]">
            {error}
          </p>
        )}
        {!error && helperText && (
          <p className="text-xs text-[var(--vox-text-muted)]">{helperText}</p>
        )}
      </div>
    );
  },
);

Input.displayName = "Input";

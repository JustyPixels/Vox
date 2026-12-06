interface VoxLogoProps {
  className?: string;
}

export function VoxLogo({ className = "h-8 w-8" }: VoxLogoProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="11" fill="var(--vox-bg-elevated)" />
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="10"
        stroke="var(--vox-border-subtle)"
        strokeWidth="1.5"
      />
      <path
        d="M11.5 13L20 27.5L28.5 13"
        stroke="var(--vox-accent)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="13" r="2.2" fill="var(--vox-accent-hover)" />
    </svg>
  );
}

interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps["size"]>, { box: string; svg: string }> = {
  sm: { box: "h-7 w-7 rounded-lg", svg: "h-4 w-4" },
  md: { box: "h-9 w-9 rounded-xl", svg: "h-5 w-5" },
  lg: { box: "h-11 w-11 rounded-2xl shadow-xs", svg: "h-5 w-5" },
};

export function BrandMark({ size = "sm", className = "" }: BrandMarkProps) {
  const dims = SIZE_CLASSES[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center bg-ink text-surface-elevated ${dims.box} ${className}`.trim()}
    >
      <svg viewBox="0 0 20 20" className={`${dims.svg} fill-current`}>
        <rect x="3" y="7" width="2.2" height="6" rx="1.1" />
        <rect x="7" y="4" width="2.2" height="12" rx="1.1" />
        <rect x="11" y="6" width="2.2" height="8" rx="1.1" />
        <rect x="15" y="8" width="2.2" height="4" rx="1.1" />
      </svg>
    </span>
  );
}

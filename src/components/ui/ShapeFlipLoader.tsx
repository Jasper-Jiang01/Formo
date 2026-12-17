import type { CSSProperties } from "react";

export interface ShapeFlipLoaderProps {
  /** Picks one of four front/back geometric motif pairs so sibling cards feel distinct */
  variant?: number;
  /** Stagger delay in milliseconds so cards A / B / C flip in a coordinated wave */
  delayMs?: number;
  /** Visual size preset */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: { box: "h-7 w-7", icon: "h-3.5 w-3.5", radius: "rounded-lg", halo: "-inset-1 rounded-[10px]" },
  md: { box: "h-11 w-11", icon: "h-5 w-5", radius: "rounded-xl", halo: "-inset-1.5 rounded-[15px]" },
  lg: { box: "h-14 w-14", icon: "h-6 w-6", radius: "rounded-2xl", halo: "-inset-2 rounded-[20px]" },
} as const;

function GeometricGlyph({ kind, className }: { kind: number; className: string }) {
  switch (kind % 8) {
    case 0:
      // Modular poster grid
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <rect x="3.5" y="3.5" width="7.5" height="10" rx="2" fill="currentColor" opacity="0.92" />
          <rect x="13" y="3.5" width="7.5" height="5.5" rx="2" fill="currentColor" opacity="0.45" />
          <rect x="13" y="11" width="7.5" height="9.5" rx="2" fill="currentColor" opacity="0.72" />
          <rect x="3.5" y="15.5" width="7.5" height="5" rx="2" fill="currentColor" opacity="0.45" />
        </svg>
      );
    case 1:
      // Four-point diamond spark
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M12 2.5L14.8 9.2L21.5 12L14.8 14.8L12 21.5L9.2 14.8L2.5 12L9.2 9.2L12 2.5Z"
            fill="currentColor"
            opacity="0.9"
          />
        </svg>
      );
    case 2:
      // Concentric arch / composition rings
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.8" opacity="0.45" />
          <circle cx="12" cy="12" r="4.2" fill="currentColor" opacity="0.92" />
        </svg>
      );
    case 3:
      // Split Bauhaus semicircle + bar
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path d="M4 12a8 8 0 0 1 16 0H4Z" fill="currentColor" opacity="0.9" />
          <rect x="4" y="14.5" width="16" height="4.5" rx="2.25" fill="currentColor" opacity="0.48" />
        </svg>
      );
    case 4:
      // Formo 4-dot emblem
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="6.4" r="3.1" fill="currentColor" opacity="0.95" />
          <circle cx="17.6" cy="12" r="3.1" fill="currentColor" opacity="0.6" />
          <circle cx="12" cy="17.6" r="3.1" fill="currentColor" opacity="0.95" />
          <circle cx="6.4" cy="12" r="3.1" fill="currentColor" opacity="0.6" />
        </svg>
      );
    case 5:
      // Layered diagonal cards
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <rect x="4" y="4" width="11" height="11" rx="2.5" fill="currentColor" opacity="0.45" />
          <rect x="9" y="9" width="11" height="11" rx="2.5" fill="currentColor" opacity="0.92" />
        </svg>
      );
    case 6:
      // Rotated geometric square frame
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <rect
            x="12"
            y="3.5"
            width="12"
            height="12"
            rx="2.5"
            transform="rotate(45 12 3.5)"
            stroke="currentColor"
            strokeWidth="1.9"
            opacity="0.88"
          />
          <circle cx="12" cy="12" r="2.6" fill="currentColor" opacity="0.88" />
        </svg>
      );
    default:
      // Balanced triangle + dot
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path d="M12 4.5L20 18.5H4L12 4.5Z" fill="currentColor" opacity="0.86" />
          <circle cx="12" cy="14" r="2.1" fill="var(--al-surface)" />
        </svg>
      );
  }
}

export function ShapeFlipLoader({
  variant = 0,
  delayMs = 0,
  size = "md",
  className = "",
}: ShapeFlipLoaderProps) {
  const preset = SIZE_MAP[size];
  const pairIndex = ((variant % 4) + 4) % 4;
  const frontKind = pairIndex * 2;
  const backKind = pairIndex * 2 + 1;
  const delayStyle: CSSProperties | undefined =
    delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined;

  return (
    <div
      aria-hidden="true"
      className={`altera-shape-stage relative ${preset.box} ${className}`}
    >
      <div
        style={delayStyle}
        className={`altera-shape-halo pointer-events-none absolute border border-line/70 ${preset.halo}`}
      />
      <div className="altera-shape-card" style={delayStyle}>
        <div
          className={`altera-shape-face ${preset.radius} border border-line-strong bg-surface text-ink shadow-[0_6px_18px_rgba(0,0,0,0.28)]`}
        >
          <GeometricGlyph kind={frontKind} className={preset.icon} />
        </div>
        <div
          className={`altera-shape-face altera-shape-face-back ${preset.radius} border border-line-strong bg-surface-2 text-ink-2 shadow-[0_6px_18px_rgba(0,0,0,0.28)]`}
        >
          <GeometricGlyph kind={backKind} className={preset.icon} />
        </div>
      </div>
    </div>
  );
}

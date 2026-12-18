import { m } from "motion/react";

export interface AlteraLogoLoaderProps {
  /** Accessible label for screen readers */
  title?: string;
  /** Accessible secondary status for screen readers */
  subtitle?: string;
  /** Optional error message; pauses the animation and shows recovery action */
  error?: string | null;
  /** Retry / recovery callback shown when error is present */
  onRetry?: () => void;
  /** Label for the retry / recovery button */
  retryLabel?: string;
  /** Render as fixed full-viewport overlay so the canvas can hydrate underneath */
  overlay?: boolean;
}

const FORMO_SLICES = [
  {
    cls: "formo-silk-d3",
    d: "M4 100V97C4 81.54 16.54 69 32 69H49V85C49 93.28 42.28 100 34 100Z",
  },
  {
    cls: "formo-silk-d2",
    d: "M4 78V73C4 51.46 20.12 34 40 34H82V43C82 54.6 72.6 64 61 64H32C20.7 64 10.7 69.55 4 78Z",
  },
  {
    cls: "formo-silk-d1",
    d: "M4 56V30C4 13.43 17.43 0 34 0H78C87.94 0 96 8.06 96 18V29H40C23.1 29 9.5 40.4 4 56Z",
  },
] as const;

export function FormoKineticMark({
  className = "h-[60px] w-[60px]",
  paused = false,
}: {
  className?: string;
  paused?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`formo-silk-scene grid place-items-center text-ink ${paused ? "formo-kinetic-paused opacity-55" : ""}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="-4 -4 108 108"
        className={`formo-silk-svg overflow-visible ${className}`}
      >
        {FORMO_SLICES.map((slice) => (
          <path
            key={`fill-${slice.cls}`}
            className={`formo-silk-fill ${slice.cls}`}
            fill="currentColor"
            d={slice.d}
          />
        ))}
        {!paused &&
          FORMO_SLICES.map((slice) => (
            <path
              key={`stroke-${slice.cls}`}
              className={`formo-silk-stroke ${slice.cls}`}
              pathLength={1}
              d={slice.d}
            />
          ))}
      </svg>
    </div>
  );
}

export function AlteraLogoLoader({
  title = "Formo",
  subtitle = "正在加载画布",
  error,
  onRetry,
  retryLabel = "重试恢复",
  overlay = false,
}: AlteraLogoLoaderProps) {
  const hasError = Boolean(error);

  return (
    <m.div
      role={hasError ? "alert" : "status"}
      aria-live="polite"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={`${
        overlay ? "fixed inset-0 z-[90]" : "min-h-dvh w-full"
      } grid place-items-center bg-canvas px-6 text-ink select-none`}
    >
      <div className="flex flex-col items-center">
        <span className="sr-only">
          {title} — {error || subtitle}
        </span>

        <FormoKineticMark paused={hasError} />

        {/* Only show text & recovery action if an error actually occurs */}
        {hasError && (
          <div className="mt-6 flex flex-col items-center gap-3 text-center">
            <p className="max-w-sm text-xs text-amber-400">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-medium text-ink transition hover:bg-fill-hover"
              >
                {retryLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </m.div>
  );
}

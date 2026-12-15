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

export function AlteraLogoLoader({
  title = "Altera Studio",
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

        {/* Exact Altera 4-circle brand emblem with smooth quarter-turn pulse */}
        <svg
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`altera-mark-spin size-12 text-ink ${
            hasError ? "altera-loader-paused opacity-50" : ""
          }`}
        >
          <circle cx="10" cy="5.5" r="3.05" fill="currentColor" className="altera-dot-primary" />
          <circle cx="14.5" cy="10" r="3.05" fill="currentColor" className="altera-dot-secondary" />
          <circle cx="10" cy="14.5" r="3.05" fill="currentColor" className="altera-dot-primary" />
          <circle cx="5.5" cy="10" r="3.05" fill="currentColor" className="altera-dot-secondary" />
        </svg>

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

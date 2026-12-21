import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";

const loadedImageUrls = new Set<string>();

export function markImageLoaded(src: string) {
  if (src) loadedImageUrls.add(src);
}

export function isImageLoaded(src: string): boolean {
  return Boolean(src) && loadedImageUrls.has(src);
}

export function preloadImages(urls: readonly string[]) {
  if (typeof window === "undefined") return;
  for (const url of urls) {
    if (!url || loadedImageUrls.has(url)) continue;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      loadedImageUrls.add(url);
    };
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      loadedImageUrls.add(url);
    }
  }
}

function appendRetryParam(src: string, attempt: number): string {
  if (attempt <= 0 || src.startsWith("data:") || src.startsWith("blob:")) return src;
  const sep = src.includes("?") ? "&" : "?";
  return `${src}${sep}_r=${attempt}`;
}

interface SmoothImageProps {
  src: string;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  loading?: "eager" | "lazy";
  draggable?: boolean;
  timeoutMs?: number;
  style?: CSSProperties;
  onLoad?: (e: SyntheticEvent<HTMLImageElement>) => void;
}

/**
 * Prevents black-box flash and silent broken images across canvas nodes and template cards.
 * - First load: renders a visible warm-sand shimmer skeleton and fades the image in smoothly.
 * - Subsequent mounts of the same URL: renders at full opacity immediately from cache.
 * - Load failure: shows an explicit error state with a one-click retry button.
 */
export function SmoothImage({
  src,
  alt,
  className = "",
  placeholderClassName = "bg-gradient-to-br from-white/[0.06] via-white/[0.11] to-white/[0.04]",
  loading = "eager",
  draggable = false,
  timeoutMs = 15000,
  style,
  onLoad,
}: SmoothImageProps) {
  const [attempt, setAttempt] = useState(0);
  const resolvedSrc = appendRetryParam(src, attempt);
  const alreadyLoaded = attempt === 0 && isImageLoaded(src);
  const [loaded, setLoaded] = useState(alreadyLoaded);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
    if (isImageLoaded(src)) {
      setLoaded(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markImageLoaded(src);
      setLoaded(true);
      return;
    }
    setLoaded(false);
  }, [src]);

  useEffect(() => {
    if (loaded || failed || !src || timeoutMs <= 0) return;
    const timer = window.setTimeout(() => {
      const el = imgRef.current;
      if (el && el.complete && el.naturalWidth > 0) {
        markImageLoaded(src);
        setLoaded(true);
      } else {
        setFailed(true);
      }
    }, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [src, attempt, loaded, failed, timeoutMs]);

  return (
    <>
      {!loaded && !failed && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center justify-center animate-pulse ${placeholderClassName}`}
        >
          <span className="rounded-md bg-black/25 px-2 py-0.5 text-[10px] text-ink-2">
            图片加载中…
          </span>
        </div>
      )}
      {failed && (
        <div className="nodrag nopan absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-well/95 p-2 text-center">
          <span className="text-[11px] text-rose-300">图片加载失败</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFailed(false);
              setLoaded(false);
              setAttempt((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface px-2 py-1 text-[10.5px] font-medium text-ink transition hover:bg-fill-hover"
          >
            <RotateCcw className="h-3 w-3" />
            重试加载
          </button>
        </div>
      )}
      <img
        key={`${src}-${attempt}`}
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        loading={loading}
        decoding="async"
        draggable={draggable}
        style={style}
        onLoad={(e) => {
          markImageLoaded(src);
          setFailed(false);
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={() => {
          setLoaded(false);
          setFailed(true);
        }}
        className={`${className} ${
          failed
            ? "opacity-0"
            : alreadyLoaded
              ? "opacity-100"
              : loaded
                ? "opacity-100 transition-opacity duration-200"
                : "opacity-0"
        }`}
      />
    </>
  );
}

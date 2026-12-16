import { useEffect, useRef, useState } from "react";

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

interface SmoothImageProps {
  src: string;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  loading?: "eager" | "lazy";
}

/**
 * Prevents black-box flash when mounting or remounting images across route/tab switches.
 * - First load: renders a subtle warm-sand shimmer skeleton and fades the image in smoothly.
 * - Subsequent mounts of the same URL: renders at full opacity immediately from cache.
 */
export function SmoothImage({
  src,
  alt,
  className = "",
  placeholderClassName = "bg-white/[0.04]",
  loading = "eager",
}: SmoothImageProps) {
  const alreadyLoaded = isImageLoaded(src);
  const [loaded, setLoaded] = useState(alreadyLoaded);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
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

  return (
    <>
      {!loaded && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 animate-pulse ${placeholderClassName}`}
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading={loading}
        decoding="async"
        onLoad={() => {
          markImageLoaded(src);
          setLoaded(true);
        }}
        className={`${className} ${
          alreadyLoaded ? "opacity-100" : loaded ? "opacity-100 transition-opacity duration-200" : "opacity-0"
        }`}
      />
    </>
  );
}

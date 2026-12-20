import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { Check, Maximize2 } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { renderArtworkSvg, type ArtworkSpec, type LayerKey } from "@core/posterSvg.ts";
import type { DirectionItem } from "@core/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";

const ratioCache = new Map<string, string>();

function inferRatioFromSize(w: number, h: number): string {
  const ar = w / Math.max(1, h);
  if (ar > 1.25) return "16:9";
  if (ar > 0.88) return "1:1";
  if (ar < 0.65) return "9:16";
  return "3:4";
}

export function ArtworkStage({
  artwork,
  alt,
  scope,
  activeLayer = null,
}: {
  artwork: ArtworkSpec;
  alt: string;
  scope: string;
  activeLayer?: LayerKey | null;
}) {
  const isRawVisual =
    artwork.mode === "visual" &&
    Boolean(artwork.image) &&
    Boolean(artwork.isAiGeneratedImage || artwork.originalImage || artwork.nativeSize);

  const needsRatioDetect =
    artwork.mode === "visual" && Boolean(artwork.image) && !isRawVisual;

  const [detectedRatio, setDetectedRatio] = useState<string | undefined>(() =>
    needsRatioDetect && artwork.image ? ratioCache.get(artwork.image) : undefined,
  );

  useEffect(() => {
    if (!needsRatioDetect || !artwork.image) return;
    const cached = ratioCache.get(artwork.image);
    if (cached) {
      setDetectedRatio(cached);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled || !img.naturalWidth || !img.naturalHeight) return;
      const r = inferRatioFromSize(img.naturalWidth, img.naturalHeight);
      ratioCache.set(artwork.image!, r);
      setDetectedRatio(r);
    };
    img.src = artwork.image;
    return () => {
      cancelled = true;
    };
  }, [needsRatioDetect, artwork.image]);

  if (isRawVisual && artwork.image) {
    return (
      <div className="relative min-h-[140px] w-full overflow-hidden bg-well">
        <SmoothImage
          src={artwork.image}
          alt={alt}
          draggable={false}
          className="block h-auto w-full"
        />
      </div>
    );
  }

  const effectiveArtwork =
    needsRatioDetect && detectedRatio && detectedRatio !== artwork.ratio
      ? { ...artwork, ratio: detectedRatio }
      : artwork;

  return (
    <div
      dangerouslySetInnerHTML={{
        __html: renderArtworkSvg(effectiveArtwork, activeLayer, scope).replace(
          "<svg ",
          '<svg style="width:100%;height:auto;display:block" ',
        ),
      }}
    />
  );
}

export const DirectionTile = memo(function DirectionTile({
  nodeId,
  dir,
  idx,
  isSelected,
  grayscale,
  multiSelectMode,
  compact = false,
  onSelectDirection,
  onFocusDetail,
}: {
  nodeId: number;
  dir: DirectionItem;
  idx: number;
  isSelected: boolean;
  grayscale: boolean;
  multiSelectMode: boolean;
  compact?: boolean;
  onSelectDirection: (directionId: string, multi: boolean) => void;
  onFocusDetail: (idx: number) => void;
}) {
  const desktop = useDesktopCanvas();
  return (
    <div
      onClick={(e) => {
        if (multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
          e.stopPropagation();
          onSelectDirection(dir.id, true);
        }
      }}
      className="altera-tile-enter group/tile flex min-w-0 flex-col"
    >
      {/* Figma Artwork Preview Stage (209:13083 / 209:13097) */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
            onSelectDirection(dir.id, true);
          } else {
            onSelectDirection(dir.id, false);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onFocusDetail(idx);
        }}
        title={multiSelectMode ? "点击勾选/取消此方向" : "单击选中方向，双击查看大图并编辑副本"}
        tabIndex={desktop ? 0 : undefined}
        aria-label={"选中方向 " + dir.label}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.stopPropagation();
            e.preventDefault();
            onSelectDirection(dir.id, e.shiftKey || e.metaKey || e.ctrlKey);
          }
        }}
        className={`nodrag nopan relative cursor-pointer overflow-hidden rounded-[9px] bg-well transition ${
          grayscale ? "grayscale" : ""
        } ${
          isSelected
            ? "ring-[1.5px] ring-ink ring-offset-2 ring-offset-surface"
            : "hover:ring-1 hover:ring-line-strong"
        }`}
      >
        <ArtworkStage
          artwork={dir.artwork}
          alt={dir.concept || "探索方向"}
          scope={`gen-${nodeId}-${idx}`}
        />

        {/* Selected Top-Right Circular Check Badge (Figma 209:13105) */}
        {isSelected && (
          <div className="pointer-events-none absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-full bg-ink text-canvas shadow-md">
            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
          </div>
        )}

        {/* Hover Expand Preview Button (when not selected) */}
        {!isSelected && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusDetail(idx);
            }}
            title="在编辑节点中打开"
            aria-label="在编辑节点中打开"
            className="nodrag nopan absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-md bg-black/60 text-white/85 opacity-0 backdrop-blur-md transition group-hover/tile:opacity-100 hover:bg-black/80 hover:text-white"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Minimal Footer Label */}
      <div className="mt-1.5 flex h-[22px] items-center px-0.5">
        <span className="shrink-0 font-mono text-[12px] font-medium text-muted">
          {dir.label}
        </span>
        {desktop && !compact && <span className="ml-2 truncate text-[12px] text-ink-2" title={dir.rationale || dir.concept}>
          {dir.concept}
        </span>}
      </div>

      {dir.error && (
        <p className="mt-1 rounded-md bg-rose-500/12 px-1.5 py-0.5 text-[10px] text-rose-300">
          {dir.error}
        </p>
      )}
    </div>
  );
});

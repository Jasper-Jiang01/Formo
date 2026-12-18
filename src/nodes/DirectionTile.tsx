import * as Popover from "@radix-ui/react-popover";
import { AlertTriangle, Bookmark, Check, Maximize2, MoreHorizontal, RotateCcw, Sparkles } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { auditArtworkPaletteCompliance } from "@core/artworkQuality.ts";
import { renderArtworkSvg, type ArtworkSpec, type LayerKey } from "@core/posterSvg.ts";
import type { DirectionItem } from "@core/types.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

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
  isBorrow,
  isKeep,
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
  isBorrow: boolean;
  isKeep: boolean;
  grayscale: boolean;
  multiSelectMode: boolean;
  compact?: boolean;
  onSelectDirection: (directionId: string, multi: boolean) => void;
  onFocusDetail: (idx: number) => void;
}) {
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const saveDirectionToLibrary = useCanvasStore((s) => s.saveDirectionToLibrary);
  const isSavedInLibrary = useCanvasStore((s) =>
    Boolean(
      dir.artwork.image &&
        s.collections.some((c) => !c.board && c.items[0]?.image === dir.artwork.image),
    ),
  );
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const promoteDirectionToAsset = useCanvasStore((s) => s.promoteDirectionToAsset);
  const snapDirectionToLockedPalette = useCanvasStore((s) => s.snapDirectionToLockedPalette);
  const upstreamPalette = useCanvasStore(
    (s) => collectUpstreamNodes(s.nodes, s.edges, nodeId).find((n) => n.kind === "palette") ?? null,
  );
  const paletteAudit = useMemo(
    () =>
      auditArtworkPaletteCompliance(dir.artwork, {
        lockColor: upstreamPalette?.lockColor || dir.locks?.lockColor,
        lockedColors: upstreamPalette?.lockedColors?.length
          ? upstreamPalette.lockedColors
          : dir.locks?.lockedColors,
        paletteColors: upstreamPalette?.colors,
      }),
    [dir.artwork, dir.locks, upstreamPalette],
  );
  const isVisualTile = dir.artwork.mode === "visual" || Boolean(dir.artwork.isAiGeneratedImage);

  const [menuOpen, setMenuOpen] = useState(false);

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
        title={multiSelectMode ? "点击勾选/取消此方向" : "单击选中方向，双击查看大图"}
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
            title="查看大图"
            aria-label="查看大图"
            className="nodrag nopan absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-md bg-black/60 text-white/85 opacity-0 backdrop-blur-md transition group-hover/tile:opacity-100 hover:bg-black/80 hover:text-white"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Figma Clean Footer Row: [A] [深空漫游] [...] (209:13089) */}
      <div className="mt-1.5 flex h-[24px] items-center gap-1.5 px-0.5">
        <span className="shrink-0 font-mono text-[12px] font-medium text-muted">
          {dir.label}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFocusDetail(idx);
          }}
          className="nodrag nopan min-w-0 flex-1 truncate text-left text-[12.5px] font-medium text-ink transition hover:opacity-80"
        >
          {dir.concept || `方向 ${dir.label}`}
        </button>

        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              aria-label={`方向 ${dir.label} 更多操作`}
              className="nodrag nopan grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-ink"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="end"
              sideOffset={6}
              onClick={(e) => e.stopPropagation()}
              className="altera-glass nodrag nopan z-50 w-40 rounded-[12px] border border-line bg-surface-2 p-1 text-[12px] text-ink shadow-xl"
            >
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onFocusDetail(idx);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
              >
                <Maximize2 className="h-3.5 w-3.5 text-muted" />
                查看大图
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  branchDirection(nodeId, idx);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
              >
                <Sparkles className="h-3.5 w-3.5 text-muted" />
                继续发散
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  adoptToEdit(nodeId, idx);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
              >
                选进编辑副本
              </button>
              {isVisualTile ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    promoteDirectionToAsset(nodeId, idx);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                >
                  存为参考图
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setMixSelection(nodeId, "borrow", idx);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                  >
                    <span>借用此版配色</span>
                    {isBorrow && <Check className="h-3 w-3 text-accent-bright" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setMixSelection(nodeId, "keep", idx);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                  >
                    <span>保留此版构图</span>
                    {isKeep && <Check className="h-3 w-3 text-accent-bright" />}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void saveDirectionToLibrary(nodeId, idx);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
              >
                <Bookmark className={`h-3.5 w-3.5 ${isSavedInLibrary ? "fill-amber-400 text-amber-400" : "text-muted"}`} />
                {isSavedInLibrary ? "已收藏到资产库" : "收藏到资产库"}
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {dir.error && (
        <p className="mt-1 rounded-md bg-rose-500/12 px-1.5 py-0.5 text-[10px] text-rose-300">
          {dir.error}
        </p>
      )}

      {!compact && paletteAudit.hasLocks && !paletteAudit.compliant && (
        <div className="mt-1 flex items-center justify-between gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2 py-1 text-[10px] text-amber-200">
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="truncate">偏离锁定色</span>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              snapDirectionToLockedPalette(nodeId, idx);
            }}
            className="nodrag nopan inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 font-medium text-amber-100 transition hover:bg-amber-400/30"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            拉回
          </button>
        </div>
      )}
    </div>
  );
});

import { AlertTriangle, ArrowUpRight, Bookmark, Check, Maximize2, RotateCcw, Sparkles } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { QualityNote } from "@/components/nodes/VersionList.tsx";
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

  return (
    <div
      onClick={(e) => {
        if (multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
          e.stopPropagation();
          onSelectDirection(dir.id, true);
        }
      }}
      className={`altera-tile-enter group/tile flex min-w-0 flex-col border bg-well/65 hover:-translate-y-1 hover:bg-surface/85 hover:shadow-[0_18px_36px_-14px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.08)] ${
        compact ? "rounded-xl p-1.5" : "rounded-2xl p-2.5"
      } ${
        isSelected
          ? "border-primary ring-1 ring-primary/40"
          : "border-line hover:border-line-strong"
      }`}
    >
      {/* Card Header: [A] Badge + (Compact Concept) + Expand Arrow */}
      <div className={`${compact ? "mb-1.5" : "mb-2"} flex items-center justify-between gap-1.5 px-0.5`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectDirection(dir.id, multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey);
            }}
            title={isSelected ? "已选中此方向（可多选组合）" : "点击选中此方向，按住 Shift 多选"}
            className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md text-[10.5px] font-semibold transition duration-200 ${
              isSelected
                ? "bg-primary text-primary-foreground ring-1 ring-primary/50"
                : "bg-fill-selected text-ink hover:bg-fill-hover group-hover/tile:bg-primary/90 group-hover/tile:text-primary-foreground"
            }`}
          >
            {dir.label}
          </button>
          {compact && (
            <span className="truncate text-[10.5px] font-medium text-ink-2">
              {dir.concept || `方向 ${dir.label}`}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void saveDirectionToLibrary(nodeId, idx);
            }}
            title={isSavedInLibrary ? "已存入资产库" : "一键存入资产库"}
            aria-label={isSavedInLibrary ? "已存入资产库" : "一键存入资产库"}
            className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md transition ${
              isSavedInLibrary
                ? "text-amber-400 hover:bg-fill-hover"
                : "text-muted opacity-75 hover:bg-fill-hover hover:text-ink group-hover/tile:opacity-100"
            }`}
          >
            <Bookmark className={`h-3 w-3 ${isSavedInLibrary ? "fill-amber-400" : ""}`} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusDetail(idx);
            }}
            title="查看方向详情"
            className="nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md text-muted transition duration-200 hover:bg-fill-hover hover:text-ink group-hover/tile:text-ink-2"
          >
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-ui)] group-hover/tile:translate-x-0.5 group-hover/tile:-translate-y-0.5" />
          </button>
        </div>
      </div>

      {/* Artwork Preview */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
            onSelectDirection(dir.id, true);
          } else {
            onSelectDirection(dir.id, false);
            onFocusDetail(idx);
          }
        }}
        title={multiSelectMode ? "点击勾选/取消此方向" : "点击查看方向详情"}
        className={`nodrag nopan relative cursor-pointer overflow-hidden rounded-xl border border-line transition duration-300 group-hover/tile:border-line-strong hover:border-primary/60 ${
          grayscale ? "grayscale" : ""
        }`}
      >
        <div className="transition-transform duration-500 ease-[var(--ease-ui)] will-change-transform group-hover/tile:scale-[1.03]">
          <ArtworkStage
            artwork={dir.artwork}
            alt={dir.concept || "探索方向"}
            scope={`gen-${nodeId}-${idx}`}
          />
        </div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/18 via-transparent to-white/[0.04] opacity-0 transition-opacity duration-300 group-hover/tile:opacity-100" />
      </div>

      {dir.error && (
        <p className="mt-1 rounded-md bg-rose-500/12 px-1.5 py-0.5 text-[10px] text-rose-300">
          {dir.error}
        </p>
      )}
      {!compact && dir.artwork.mode !== "visual" && !dir.artwork.image && (
        <p className="mt-1 rounded-md border border-line bg-well px-1.5 py-0.5 text-[10px] text-muted">
          当前使用几何占位底图（未调用生图模型 · 可上传主图替换）
        </p>
      )}
      {!compact && paletteAudit.hasLocks && (
        <div
          className={`mt-1.5 flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[10px] ${
            paletteAudit.compliant
              ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/35 bg-amber-500/12 text-amber-200"
          }`}
        >
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            {paletteAudit.compliant ? (
              <Check className="h-3 w-3 shrink-0" />
            ) : (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            )}
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
              style={{ background: paletteAudit.lockedAccent || paletteAudit.missingHexes[0] }}
            />
            <span className="truncate">
              {paletteAudit.compliant
                ? `主色合规 ${paletteAudit.lockedAccent || ""}`
                : `偏离锁定色 ${paletteAudit.missingHexes[0] || ""}`}
            </span>
          </span>
          {!paletteAudit.compliant && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                snapDirectionToLockedPalette(nodeId, idx);
              }}
              className="nodrag nopan inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 font-medium text-amber-100 transition hover:bg-amber-400/30"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              一键拉回
            </button>
          )}
        </div>
      )}
      {!compact && <QualityNote report={dir.artwork.quality} />}

      {!compact && (
        <>
          {/* Bottom Action Row: 查看方向 / 继续探索 */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan mt-2.5 flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusDetail(idx);
              }}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-line bg-surface-2 px-2 text-[11.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
            >
              <Maximize2 className="h-3 w-3 shrink-0" />
              查看方向
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                branchDirection(nodeId, idx);
              }}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-primary px-2 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              继续探索
            </button>
          </div>

          {/* Secondary Action Row: visual cards get 选进编辑 / 存为参考; poster cards get 借配色 / 留版式 */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan mt-1.5 flex items-center gap-1 opacity-75 transition group-hover/tile:opacity-100"
          >
            {isVisualTile ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    adoptToEdit(nodeId, idx);
                  }}
                  className="flex-1 rounded-lg border border-line bg-surface py-0.5 text-[10.5px] font-medium text-muted transition hover:border-line-strong hover:text-ink"
                >
                  选进编辑
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    promoteDirectionToAsset(nodeId, idx);
                  }}
                  className="flex-1 rounded-lg border border-line bg-surface py-0.5 text-[10.5px] font-medium text-muted transition hover:border-line-strong hover:text-ink"
                >
                  存为参考
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMixSelection(nodeId, "borrow", idx);
                  }}
                  className={`flex-1 rounded-lg border py-0.5 text-[10.5px] font-medium transition ${
                    isBorrow
                      ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
                      : "border-line bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {isBorrow ? "✓ " : ""}借配色
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMixSelection(nodeId, "keep", idx);
                  }}
                  className={`flex-1 rounded-lg border py-0.5 text-[10.5px] font-medium transition ${
                    isKeep
                      ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
                      : "border-line bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {isKeep ? "✓ " : ""}留版式
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
});

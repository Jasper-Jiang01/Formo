import { ArrowUpRight, Maximize2, Sparkles } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { QualityNote } from "@/components/nodes/VersionList.tsx";
import { renderArtworkSvg, type ArtworkSpec, type LayerKey } from "@core/posterSvg.ts";
import type { DirectionItem } from "@core/types.ts";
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
      <img
        src={artwork.image}
        alt={alt}
        draggable={false}
        className="block h-auto w-full"
      />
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
  onSelectDirection: (directionId: string, multi: boolean) => void;
  onFocusDetail: (idx: number) => void;
}) {
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const inlineEditDirectionTitle = useCanvasStore((s) => s.inlineEditDirectionTitle);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(dir.artwork.title);

  const commitTitle = () => {
    setEditingTitle(false);
    if (titleDraft.trim() && titleDraft.trim() !== dir.artwork.title) {
      inlineEditDirectionTitle(nodeId, idx, titleDraft);
    } else {
      setTitleDraft(dir.artwork.title);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
          e.stopPropagation();
          onSelectDirection(dir.id, true);
        }
      }}
      className={`altera-tile-enter group/tile flex min-w-0 flex-col rounded-2xl border bg-well/65 p-2.5 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-12px_rgba(0,0,0,0.65)] ${
        isSelected
          ? "border-[#31d1e9] ring-1 ring-[#31d1e9]/45"
          : "border-line hover:border-line-strong"
      }`}
    >
      {/* Card Header: [A] Concept + Expand Arrow */}
      <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectDirection(dir.id, multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey);
            }}
            title={isSelected ? "已选中此方向（可多选组合）" : "点击选中此方向，按住 Shift 多选"}
            className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md text-[10.5px] font-semibold transition ${
              isSelected
                ? "bg-[#31d1e9]/20 text-[#31d1e9] ring-1 ring-[#31d1e9]/60"
                : "bg-[#8b74ff]/20 text-[#c4b5fd] hover:bg-[#8b74ff]/30"
            }`}
          >
            {dir.label}
          </button>
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitle();
                if (e.key === "Escape") {
                  setTitleDraft(dir.artwork.title);
                  setEditingTitle(false);
                }
              }}
              className="nodrag nopan w-full rounded border border-[#a594ff] bg-surface px-1.5 py-0.5 text-[12px] font-medium text-ink focus:outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (dir.artwork.mode === "visual") return;
                setTitleDraft(dir.artwork.title);
                setEditingTitle(true);
              }}
              title="双击可微调标题"
              className="concept nodrag nopan truncate text-[12.5px] font-medium text-ink"
            >
              {dir.concept}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFocusDetail(idx);
          }}
          title="查看方向详情"
          className="nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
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
        className={`nodrag nopan relative cursor-pointer overflow-hidden rounded-xl border border-line transition hover:border-[#a594ff]/70 ${
          grayscale ? "grayscale" : ""
        }`}
      >
        <ArtworkStage
          artwork={dir.artwork}
          alt={dir.concept || "探索方向"}
          scope={`gen-${nodeId}-${idx}`}
        />
      </div>

      {/* Rationale */}
      <p className="mt-2 line-clamp-2 min-h-[30px] px-0.5 text-[11px] leading-relaxed text-ink-2">
        {dir.rationale}
      </p>

      {dir.error && (
        <p className="mt-1 rounded-md bg-rose-500/12 px-1.5 py-0.5 text-[10px] text-rose-300">
          {dir.error}
        </p>
      )}
      <QualityNote report={dir.artwork.quality} />

      {/* Bottom Action Row: 查看方向 / 继续探索 */}
      <div className="nodrag nopan mt-2.5 flex items-center gap-1.5">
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
          className="inline-flex h-8 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-accent/40 bg-accent/14 px-2 text-[11.5px] font-medium text-accent-bright transition hover:bg-accent/24"
        >
          <Sparkles className="h-3 w-3 shrink-0" />
          继续探索
        </button>
      </div>

      {/* Subtle Cross-Branch Remix Pills */}
      <div className="nodrag nopan mt-1.5 flex items-center gap-1 opacity-75 transition group-hover/tile:opacity-100">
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
      </div>
    </div>
  );
});

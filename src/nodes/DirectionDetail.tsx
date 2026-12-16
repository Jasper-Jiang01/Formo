import {
  ArrowLeft,
  Bookmark,
  Download,
  FolderHeart,
  Image as ImageIcon,
  Layers,
  Lock,
  MousePointerClick,
  Palette,
  Pencil,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { layerShortLabel } from "@core/commandBar.ts";
import { LAYER_LABELS, renderArtworkSvg, type LayerKey } from "@core/posterSvg.ts";
import { ArtworkStage } from "./DirectionTile.tsx";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export default function DirectionDetail({ node, focusedDir, focusedIdx, grayscale, setFocusedIdx }: {
  node: CanvasNode;
  focusedDir: DirectionItem;
  focusedIdx: number;
  grayscale: boolean;
  setFocusedIdx: (idx: number | null) => void;
}) {
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const retryDirectionSlot = useCanvasStore((s) => s.retryDirectionSlot);
  const promoteDirectionToAsset = useCanvasStore((s) => s.promoteDirectionToAsset);
  const extractPaletteFromDirection = useCanvasStore((s) => s.extractPaletteFromDirection);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const saveDirectionToLibrary = useCanvasStore((s) => s.saveDirectionToLibrary);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const showToast = useCanvasStore((s) => s.showToast);
  const selectDirectionTarget = useCanvasStore((s) => s.selectDirectionTarget);
  const selectLayerTarget = useCanvasStore((s) => s.selectLayerTarget);
  const clearSubSelection = useCanvasStore((s) => s.clearSubSelection);
  const selectedLayer = useCanvasStore((s) => s.selectedLayer?.nodeId === node.id ? s.selectedLayer : null);
  const directions = node.directions || [];

  return (
    <div className="p-4 text-xs">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setFocusedIdx(null);
            clearSubSelection();
          }}
          className="nodrag nopan inline-flex h-7 items-center gap-1.5 rounded-xl border border-line bg-well px-2.5 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          全部方向
        </button>
        <span className="text-[11px] text-muted">
          方向 {focusedDir.label} · v{focusedDir.version ?? 1}
        </span>
      </div>

      <div className="grid grid-cols-[1.15fr_1fr] gap-4">
        {/* Left: Large Artwork + Thumb Switcher */}
        <div>
          {(() => {
            const activeLayer =
              selectedLayer?.nodeId === node.id && selectedLayer.directionId === focusedDir.id
                ? selectedLayer.layer
                : null;
            const canPickLayer = focusedDir.artwork.mode !== "visual";
            const lockedColor = activeLayer
              ? activeLayer === "bg"
                ? focusedDir.artwork.layerColors?.bg || focusedDir.artwork.bg
                : activeLayer === "cta" || activeLayer === "badge"
                  ? focusedDir.artwork.layerColors?.[activeLayer] || focusedDir.artwork.accent
                  : focusedDir.artwork.layerColors?.[activeLayer] || focusedDir.artwork.fg
              : undefined;
            return (
              <>
                <div
                  onClick={(e) => {
                    if (!canPickLayer) return;
                    const el = (e.target as HTMLElement).closest("[data-layer]") as HTMLElement | null;
                    const key = el?.dataset.layer as LayerKey | undefined;
                    if (key) {
                      e.stopPropagation();
                      selectLayerTarget(node.id, focusedDir.id, key);
                    }
                  }}
                  title={canPickLayer ? "点击画稿中的文字、按钮或底色以锁定局部修改" : undefined}
                  className={`nodrag nopan overflow-hidden rounded-2xl border bg-well transition ${
                    activeLayer ? "border-primary/70" : "border-line"
                  } ${grayscale ? "grayscale" : ""}`}
                >
                  <ArtworkStage
                    artwork={focusedDir.artwork}
                    alt={focusedDir.concept || "方向预览"}
                    scope={`gen-focus-${node.id}-${focusedIdx}`}
                    activeLayer={activeLayer}
                  />
                </div>
                {canPickLayer && (
                  <div className="nodrag nopan mt-2 flex flex-wrap items-center justify-center gap-1">
                    {(["cta", "title", "sub", "badge", "bg"] as LayerKey[]).map((key) => {
                      if (key !== "bg" && !focusedDir.artwork[key]) return null;
                      const active = activeLayer === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => selectLayerTarget(node.id, focusedDir.id, key)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] transition ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-line bg-surface-2 text-muted hover:border-line-strong hover:text-ink"
                          }`}
                        >
                          {active && <Lock className="h-2.5 w-2.5" />}
                          {layerShortLabel(key, focusedDir.artwork.cta)}
                        </button>
                      );
                    })}
                    {activeLayer && (
                      <span className="ml-1 text-[10px] text-muted" data-color={lockedColor}>
                        · {LAYER_LABELS[activeLayer]}
                      </span>
                    )}
                  </div>
                )}
              </>
            );
          })()}
          {directions.length > 1 && (
            <div className="nodrag nopan mt-2.5 flex items-center justify-center gap-2">
              {directions.map((d, i) => (
                <button
                  key={d.id}
                  type="button"
                  aria-label={`切换到方向 ${d.label}`}
                  onClick={() => {
                    setFocusedIdx(i);
                    selectDirectionTarget(node.id, d.id, false);
                  }}
                  className={`h-11 w-9 overflow-hidden rounded-lg border transition ${
                    i === focusedIdx
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-line opacity-65 hover:opacity-100"
                  }`}
                >
                  <span
                    className="pointer-events-none block h-full w-full"
                    dangerouslySetInnerHTML={{
                      __html: renderArtworkSvg(d.artwork, null, `gen-th-${node.id}-${i}`).replace(
                        "<svg ",
                        '<svg style="width:100%;height:100%;object-fit:cover;display:block" ',
                      ),
                    }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Focused Actions Panel */}
        <div className="nodrag nopan flex flex-col justify-between rounded-2xl border border-line bg-well/70 p-3.5">
          <div>
            {selectedLayer?.nodeId === node.id &&
            selectedLayer.directionId === focusedDir.id ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-ink">
                    <Lock className="h-3.5 w-3.5 text-ink" />
                    <span>仅改{layerShortLabel(selectedLayer.layer, focusedDir.artwork.cta)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectDirectionTarget(node.id, focusedDir.id, false)}
                    className="rounded-md px-1.5 py-0.5 text-[10.5px] text-muted hover:bg-fill-hover hover:text-ink"
                  >
                    退出选区
                  </button>
                </div>
                <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-2">
                  保留其他文字、位置和大小不变。在底部指令栏输入修改即可仅作用于该图层。
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                  <Layers className="h-4 w-4 text-ink-2" />
                  <span>
                    {focusedDir.label} · {focusedDir.concept}
                  </span>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
                  {focusedDir.rationale}
                </p>
                {focusedDir.artwork.mode !== "visual" && focusedDir.artwork.cta && (
                  <button
                    type="button"
                    onClick={() => selectLayerTarget(node.id, focusedDir.id, "cta")}
                    className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2 px-2.5 text-[11.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <MousePointerClick className="h-3.5 w-3.5" />
                    选中{layerShortLabel("cta", focusedDir.artwork.cta)}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="mt-4 space-y-2 border-t border-line pt-3.5">
            <button
              type="button"
              onClick={() => branchDirection(node.id, focusedIdx)}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              继续探索
            </button>
            {focusedDir.artwork.mode !== "visual" && (
              <button type="button" onClick={() => branchDirection(node.id, focusedIdx, "palette")}
                className="nodrag nopan h-9 w-full rounded-xl border border-line bg-well text-xs text-ink hover:bg-fill-hover">
                只改配色 · 生成两个本机分支方向
              </button>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void retryDirectionSlot(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <RefreshCw className="h-3 w-3" />
                换一版
              </button>
              <button
                type="button"
                onClick={() => extractPaletteFromDirection(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Palette className="h-3 w-3" />
                提取配色
              </button>
              <button
                type="button"
                onClick={() => promoteDirectionToAsset(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <ImageIcon className="h-3 w-3" />
                作为参考
              </button>
              <button
                type="button"
                onClick={() => adoptToEdit(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Pencil className="h-3 w-3" />
                局部编辑
              </button>
              <button
                type="button"
                onClick={() => void saveDirectionToLibrary(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <FolderHeart className="h-3 w-3" />
                存资产库
              </button>
              <button
                type="button"
                onClick={() => {
                  saveCurrentAsTechnique(node.id);
                  showToast(`已收藏方向 ${focusedDir.label} 为技法卡`);
                }}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Bookmark className="h-3 w-3" />
                存技法卡
              </button>
              <button
                type="button"
                onClick={() => void exportNodeImage(node.id, "png", focusedIdx)}
                className="col-span-2 inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Download className="h-3 w-3" />
                导出 PNG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

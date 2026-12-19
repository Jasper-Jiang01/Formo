import {
  buildCssFilter,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CROP_STATE,
  hasNonDefaultAdjustments,
  renderAdjustedImage,
  renderCroppedImage,
  type CropRatioOption,
  type ImageAdjustments,
  type ImageCropState,
} from "@core/assetTransforms.ts";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import { editImagePatch } from "@core/editInputs.ts";
import { runNeuralCutout } from "@core/smartCutout.ts";
import {
  Check,
  Columns2,
  Crop,
  Download,
  FlipHorizontal2,
  FolderHeart,
  Loader2,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
} from "lucide-react";
import { memo, useState } from "react";
import { VersionList } from "@/components/nodes/VersionList.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { selectNodes } from "@/store/graphIndex.ts";

type EditPanelMode = "adjust" | "crop" | "cutout" | null;

const ADJUST_SLIDERS: Array<{
  key: keyof ImageAdjustments;
  label: string;
  min: number;
  max: number;
  unit?: string;
  trackClass?: string;
}> = [
  { key: "brightness", label: "亮度", min: -50, max: 50 },
  { key: "contrast", label: "对比度", min: -50, max: 50 },
  { key: "saturation", label: "饱和度", min: -100, max: 100 },
  {
    key: "hue",
    label: "色相",
    min: -180,
    max: 180,
    unit: "°",
    trackClass: "bg-gradient-to-r from-[#f87171] via-[#4ade80] via-[#38bdf8] to-[#f472b6]",
  },
  {
    key: "temperature",
    label: "色温",
    min: -50,
    max: 50,
    trackClass: "bg-gradient-to-r from-[#3b82f6] via-[#e5e5e3] to-[#f59e0b]",
  },
];

const CROP_RATIOS: Array<{ id: CropRatioOption; label: string }> = [
  { id: "original", label: "原比例" },
  { id: "1:1", label: "1:1" },
  { id: "4:3", label: "4:3" },
  { id: "3:4", label: "3:4" },
  { id: "16:9", label: "16:9" },
];

async function rasterizeArtworkSvg(art: ArtworkSpec, prefix: string): Promise<string> {
  const svg = renderArtworkSvg(art, null, prefix);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片加载失败"));
      el.src = url;
    });
    const w = Math.max(1, img.naturalWidth || 900);
    const h = Math.max(1, img.naturalHeight || 1200);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画布上下文不可用");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const EditNode = memo(function EditNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const selectNode = useCanvasStore((s) => s.selectNode);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const saveEditToLibrary = useCanvasStore((s) => s.saveEditToLibrary);
  const selectDirection = useCanvasStore((s) => s.selectEditDirection);
  const showToast = useCanvasStore((s) => s.showToast);

  const [panel, setPanel] = useState<EditPanelMode>(null);
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [crop, setCrop] = useState<ImageCropState>(DEFAULT_CROP_STATE);
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [applying, setApplying] = useState(false);
  const [cuttingOut, setCuttingOut] = useState(false);

  const link = node.editLink;
  const origins = node.origins;
  const single =
    origins &&
    origins.layout.nodeId === origins.color.nodeId &&
    origins.layout.directionId === origins.color.directionId &&
    origins.layout.version === origins.color.version
      ? origins.layout
      : undefined;
  const sourceId = link?.sourceId ?? (single && !single.detached ? single.nodeId : undefined);
  const source = useCanvasStore((s) =>
    sourceId === undefined ? undefined : selectNodes(s.nodes).byId.get(sourceId),
  );
  const options = link && source?.kind === "generate" ? source.directions : undefined;

  const togglePanel = (next: Exclude<EditPanelMode, null>) => {
    selectNode(node.id);
    setComparingOriginal(false);
    setPanel((prev) => (prev === next ? null : next));
  };

  const resolveRasterSource = async (): Promise<string | null> => {
    if (node.artwork && node.artwork.mode !== "visual" && !node.artwork.image) {
      showToast("这份排版稿没有独立底图，请在编辑器中修改文字和版式");
      return null;
    }
    const direct = node.artwork?.image || node.image;
    if (direct) return direct;
    if (!node.artwork) return null;
    return rasterizeArtworkSvg(node.artwork, `edit-raster-${node.id}`);
  };

  const commitImageResult = (nextDataUrl: string, reason: string, ratioLabel?: string) => {
    const latest = useCanvasStore.getState().nodes.find((n) => n.id === node.id);
    if (!latest || latest.artwork !== node.artwork || latest.image !== node.image || latest.stale) {
      showToast("原稿已变化，请确认最新预览后重试");
      return;
    }
    updateNode(
      node.id,
      {
        ...editImagePatch(node.artwork, nextDataUrl, ratioLabel),
        reason,
      },
      `已完成${reason}`,
    );
  };

  const handleApplyAdjust = async () => {
    if (!node.artwork && !node.image) return;
    setApplying(true);
    try {
      const src = await resolveRasterSource();
      if (!src) return;
      const nextUrl = await renderAdjustedImage(src, adjustments);
      commitImageResult(nextUrl, "调色（亮度/对比度/饱和度/色相）");
      setAdjustments(DEFAULT_ADJUSTMENTS);
      setComparingOriginal(false);
      setPanel(null);
    } catch {
      showToast("图像调色渲染失败，请重试");
    } finally {
      setApplying(false);
    }
  };

  const handleApplyCrop = async () => {
    if (!node.artwork && !node.image) return;
    setApplying(true);
    try {
      const src = await resolveRasterSource();
      if (!src) return;
      const { dataUrl, ratioLabel } = await renderCroppedImage(src, crop);
      commitImageResult(dataUrl, "裁剪与旋转", ratioLabel);
      setCrop(DEFAULT_CROP_STATE);
      setPanel(null);
    } catch {
      showToast("图像裁剪失败，请重试");
    } finally {
      setApplying(false);
    }
  };

  const handleCutout = async () => {
    if (cuttingOut || applying) return;
    if (!node.artwork && !node.image) return;
    setCuttingOut(true);
    try {
      const src = await resolveRasterSource();
      if (!src) return;
      showToast("正在使用本机神经网络一键抠图（0 积分）…");
      const { dataUrl } = await runNeuralCutout(src, {
        onProgress: (msg) => showToast(msg),
      });
      commitImageResult(dataUrl, "一键抠图（透明底 PNG）");
      setPanel(null);
    } catch (err) {
      showToast(`抠图失败：${err instanceof Error ? err.message : "请重试"}`);
    } finally {
      setCuttingOut(false);
    }
  };

  const hasContent = Boolean(node.artwork || node.image);
  const adjustDirty = hasNonDefaultAdjustments(adjustments);
  const cropDirty = crop.ratio !== "original" || crop.rotation !== 0 || crop.flipX;
  const liveFilter =
    panel === "adjust" && !comparingOriginal && adjustDirty
      ? buildCssFilter(adjustments)
      : undefined;
  const liveTransform =
    panel === "crop" && cropDirty
      ? `${crop.rotation ? `rotate(${crop.rotation}deg)` : ""} ${crop.flipX ? "scaleX(-1)" : ""}`.trim() ||
        undefined
      : undefined;

  const toolbarActions = hasContent && (
    <>
      <button
        type="button"
        onClick={() => togglePanel("adjust")}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
          panel === "adjust"
            ? "bg-fill-selected font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        调色
      </button>
      <button
        type="button"
        onClick={() => togglePanel("crop")}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
          panel === "crop"
            ? "bg-fill-selected font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <Crop className="h-3.5 w-3.5" />
        裁剪
      </button>
      <button
        type="button"
        onClick={() => togglePanel("cutout")}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
          panel === "cutout"
            ? "bg-fill-selected font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <Scissors className="h-3.5 w-3.5" />
        抠图
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        onClick={() => void saveEditToLibrary(node.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <FolderHeart className="h-3.5 w-3.5" />
        存库
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
      >
        <Download className="h-3.5 w-3.5" />
        导出 PNG
      </button>
    </>
  );

  const footer =
    !link && node.reason ? (
      <div className="mt-1.5 px-1 text-[11px] text-emerald-400">✓ {node.reason}</div>
    ) : null;

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      toolbarActions={toolbarActions}
      footer={footer}
      disableEditDialog
      onQuickExtend={() => addNodeConnected(node.id, "generate", node.x + node.width + 72, node.y)}
      quickExtendTitle="基于此稿继续探索"
    >
      {hasContent ? (
        <div className="p-[7px]" onDoubleClick={(e) => e.stopPropagation()}>
          {node.artwork && node.artwork.mode !== "visual" && (
            <p className="px-2 pb-2 text-xs text-muted">
              {node.artwork.image ? "图像操作只修改底图，保留文字层和画幅" : "纯排版稿没有可调色或裁剪的底图"}
            </p>
          )}
          {/* Image preview with subtle checkerboard for transparent cutouts */}
          <div className="relative overflow-hidden rounded-[9px] bg-[linear-gradient(45deg,rgba(255,255,255,0.05)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.05)_75%),linear-gradient(45deg,rgba(255,255,255,0.05)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.05)_75%)] bg-[length:14px_14px] bg-[position:0_0,7px_7px]">
            {node.image ||
            (node.artwork?.mode === "visual" &&
              node.artwork.image &&
              (node.artwork.isAiGeneratedImage || node.artwork.originalImage)) ? (
              <img
                src={node.image || node.artwork?.image}
                alt={node.reason || "图像编辑预览"}
                draggable={false}
                style={{ filter: liveFilter, transform: liveTransform }}
                className="block h-auto w-full select-none transition-[filter,transform] duration-150"
              />
            ) : (
              node.artwork && (
                <div
                  style={{ filter: liveFilter, transform: liveTransform }}
                  className="transition-[filter,transform] duration-150"
                  dangerouslySetInnerHTML={{
                    __html: renderArtworkSvg(node.artwork, null, `edit-${node.id}`).replace(
                      "<svg ",
                      '<svg style="width:100%;height:auto;display:block" ',
                    ),
                  }}
                />
              )
            )}

            {cuttingOut && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-xs text-white backdrop-blur-[2px]">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>本机神经网络抠图中…</span>
              </div>
            )}
          </div>

          {/* PS-style Tool Tabs (click any tab to expand controls downward inline) */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan mt-1.5 grid grid-cols-3 gap-1 text-[11.5px]"
          >
            <button
              type="button"
              onClick={() => togglePanel("adjust")}
              aria-expanded={panel === "adjust"}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border transition ${
                panel === "adjust"
                  ? "border-line-strong bg-fill-selected font-medium text-ink"
                  : "border-transparent bg-well/75 text-ink-2 hover:border-line hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>调色</span>
            </button>
            <button
              type="button"
              onClick={() => togglePanel("crop")}
              aria-expanded={panel === "crop"}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border transition ${
                panel === "crop"
                  ? "border-line-strong bg-fill-selected font-medium text-ink"
                  : "border-transparent bg-well/75 text-ink-2 hover:border-line hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <Crop className="h-3.5 w-3.5" />
              <span>裁剪</span>
            </button>
            <button
              type="button"
              onClick={() => togglePanel("cutout")}
              aria-expanded={panel === "cutout"}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border transition ${
                panel === "cutout"
                  ? "border-line-strong bg-fill-selected font-medium text-ink"
                  : "border-transparent bg-well/75 text-ink-2 hover:border-line hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {cuttingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Scissors className="h-3.5 w-3.5" />
              )}
              <span>抠图</span>
            </button>
          </div>

          {/* Inline Downward Accordion Drawer */}
          {panel === "adjust" && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="nodrag nopan mt-2 rounded-xl border border-line bg-well/90 px-3.5 py-3 text-xs text-ink"
            >
              <div className="space-y-3">
                {ADJUST_SLIDERS.map((s) => {
                  const val = adjustments[s.key];
                  const pct = ((val - s.min) / (s.max - s.min)) * 100;
                  const fillLeft = Math.min(50, pct);
                  const fillWidth = Math.abs(pct - 50);
                  const isChanged = val !== 0;
                  const resetSingle = () =>
                    setAdjustments((prev) => ({
                      ...prev,
                      [s.key]: 0,
                    }));

                  return (
                    <div key={s.key} className="space-y-1.5">
                      <div className="flex items-center justify-between leading-none">
                        <span
                          onDoubleClick={resetSingle}
                          title="双击归零"
                          className="cursor-default select-none text-[11.5px] font-medium text-ink-2"
                        >
                          {s.label}
                        </span>
                        <span
                          onDoubleClick={resetSingle}
                          title="双击归零"
                          className={`min-w-[44px] cursor-default select-none text-right font-mono text-[11px] tabular-nums transition-colors ${
                            isChanged ? "font-medium text-ink" : "text-muted/80"
                          }`}
                        >
                          {val > 0 ? `+${val}` : val}
                          {s.unit ?? ""}
                        </span>
                      </div>
                      <div className="relative flex h-4 items-center">
                        <div
                          className={`pointer-events-none relative h-1 w-full overflow-hidden rounded-full ${
                            s.trackClass ?? "bg-white/[0.11]"
                          }`}
                        >
                          {!s.trackClass && fillWidth > 0 && (
                            <div
                              className="absolute inset-y-0 rounded-full bg-white/75"
                              style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
                            />
                          )}
                        </div>
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute left-1/2 top-1/2 h-2 w-px -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25"
                        />
                        <input
                          type="range"
                          aria-label={s.label}
                          min={s.min}
                          max={s.max}
                          step={1}
                          value={val}
                          onDoubleClick={resetSingle}
                          onChange={(e) =>
                            setAdjustments((prev) => ({
                              ...prev,
                              [s.key]: Number(e.target.value),
                            }))
                          }
                          className="altera-slider relative z-10 h-4 w-full cursor-pointer"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line/80 pt-3">
                <button
                  type="button"
                  disabled={!adjustDirty}
                  onClick={() => setComparingOriginal((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[11.5px] font-medium transition disabled:opacity-40 ${
                    comparingOriginal
                      ? "border-line-strong bg-fill-selected text-ink"
                      : "border-line bg-surface/65 text-ink-2 hover:border-line-strong hover:bg-surface hover:text-ink"
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  原图
                </button>
                <button
                  type="button"
                  disabled={!adjustDirty || applying}
                  onClick={() => void handleApplyAdjust()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
                >
                  {applying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  应用
                </button>
              </div>
            </div>
          )}

          {panel === "crop" && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="nodrag nopan mt-2 space-y-2.5 rounded-xl border border-line bg-well/90 p-3 text-xs text-ink"
            >
              <div>
                <div className="mb-1.5 text-[11px] text-ink-2">画面比例</div>
                <div className="grid grid-cols-5 gap-1">
                  {CROP_RATIOS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCrop((prev) => ({ ...prev, ratio: opt.id }))}
                      className={`h-7 rounded-lg border text-[11px] transition ${
                        crop.ratio === opt.id
                          ? "border-line-strong bg-fill-selected font-medium text-ink"
                          : "border-line bg-surface text-ink-2 hover:text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] text-ink-2">旋转与翻转</div>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setCrop((prev) => ({ ...prev, rotation: (prev.rotation + 270) % 360 }))
                    }
                    className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-line bg-surface text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    左旋
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCrop((prev) => ({ ...prev, rotation: (prev.rotation + 90) % 360 }))
                    }
                    className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-line bg-surface text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <RotateCw className="h-3 w-3" />
                    右旋
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop((prev) => ({ ...prev, flipX: !prev.flipX }))}
                    className={`inline-flex h-7 items-center justify-center gap-1 rounded-lg border text-[11px] transition ${
                      crop.flipX
                        ? "border-line-strong bg-fill-selected font-medium text-ink"
                        : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    <FlipHorizontal2 className="h-3 w-3" />
                    镜像
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5 border-t border-line pt-2">
                <button
                  type="button"
                  disabled={!cropDirty}
                  onClick={() => setCrop(DEFAULT_CROP_STATE)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  重置
                </button>
                <button
                  type="button"
                  disabled={!cropDirty || applying}
                  onClick={() => void handleApplyCrop()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-3 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
                >
                  {applying ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  应用
                </button>
              </div>
            </div>
          )}

          {panel === "cutout" && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="nodrag nopan mt-2 space-y-2.5 rounded-xl border border-line bg-well/90 p-3 text-xs text-ink"
            >
              <p className="text-[11px] leading-relaxed text-ink-2">
                本机神经网络自动识别前景主体并去除背景，输出透明底 PNG（0 积分，可随时在版本历史恢复原图）。
              </p>
              <button
                type="button"
                disabled={cuttingOut || applying}
                onClick={() => void handleCutout()}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
              >
                {cuttingOut ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    正在抠出主体…
                  </>
                ) : (
                  <>
                    <Scissors className="h-3.5 w-3.5" />
                    一键抠出主体（透明底）
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid h-44 place-items-center bg-well text-xs text-muted">
          {link ? node.reason : "连入探索或参考图开始调色、裁剪与抠图"}
        </div>
      )}

      {/* Always-visible Compact Direction Switcher when connected to a Generate node */}
      {options?.length ? (
        <div
          className="nodrag nopan space-y-1.5 border-t border-line bg-well/50 px-2.5 py-2 text-[11px] text-ink-2"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-muted">切换跟随方向</span>
            <div
              role="group"
              aria-label="编辑卡跟随方向"
              className="flex flex-wrap justify-end gap-0.5 rounded-lg bg-surface p-0.5"
            >
              {options.map((d, idx) => (
                <button
                  type="button"
                  key={d.id || `${d.label}-${idx}`}
                  disabled={!!source?.disabled}
                  aria-label={"跟随方向 " + d.label}
                  aria-pressed={link?.label === d.label}
                  title={d.label + " · " + d.concept}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPanel(null);
                    setAdjustments(DEFAULT_ADJUSTMENTS);
                    setCrop(DEFAULT_CROP_STATE);
                    setComparingOriginal(false);
                    selectDirection(node.id, d.label);
                  }}
                  className="h-6 min-w-6 cursor-pointer rounded-md border border-transparent px-1.5 font-medium text-muted transition hover:text-ink aria-pressed:border-accent-bright aria-pressed:bg-fill-selected aria-pressed:text-ink"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {selected && <VersionList node={node} />}
    </NodeFrame>
  );
});

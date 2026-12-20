import { Crop, Loader2, Scissors, SlidersHorizontal, Wand2 } from "lucide-react";
import { lazy, useEffect, useRef, useState } from "react";
import { buildCssFilter, computeInitialNormalizedCropRect, DEFAULT_ADJUSTMENTS, DEFAULT_CROP_STATE,
  renderAdjustedImage, renderCroppedImage, type ImageCropState } from "@core/assetTransforms.ts";
import type { CanvasNode } from "@core/types.ts";
import { editImagePatch } from "@core/editInputs.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { AssetCropOverlay } from "./AssetCropOverlay.tsx";
import type { AssetPanelMode } from "./AssetPanels.tsx";

const Adjust = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetAdjustPanel })));
const CropPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetCropPanel })));

export function ImageToolButtons({ panel, toggle, repaint }: {
  panel: AssetPanelMode;
  toggle: (mode: "crop" | "adjust" | "cutout") => void;
  repaint?: () => void;
}) {
  const tools = [["crop", "裁剪与旋转", Crop], ["adjust", "调色与曝光", SlidersHorizontal],
    ["cutout", "智能抠图", Scissors]] as const;
  const style = "grid size-8 shrink-0 place-items-center rounded-[10px] text-ink-2 transition hover:bg-fill-hover hover:text-ink aria-pressed:bg-fill-selected aria-pressed:text-ink";
  return <>
    {tools.map(([key, label, Icon]) =>
      <button key={key} type="button" title={label} aria-label={label} aria-pressed={panel === key}
        className={style} onClick={() => toggle(key)}><Icon size={16} /></button>)}
    {repaint && <button type="button" title="局部重绘" aria-label="局部重绘" className={style}
      onClick={repaint}><Wand2 size={16} /></button>}
  </>;
}

export function useImageTools(node: CanvasNode, imageSize?: [number, number], rasterize?: () => Promise<string>) {
  const [panel, setPanel] = useState<AssetPanelMode>(null);
  const [adjustments, setAdjustments] = useState(DEFAULT_ADJUSTMENTS);
  const [crop, setCrop] = useState<ImageCropState>(DEFAULT_CROP_STATE);
  const [comparing, setComparing] = useState(false);
  const [applying, setApplying] = useState(false);
  const active = useRef<AbortController | null>(null);
  const source = node.kind === "asset" ? node.image : node.artwork?.image ?? node.image;

  function close() {
    active.current?.abort();
    active.current = null;
    setApplying(false);
    setPanel(null);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setComparing(false);
    setCrop(DEFAULT_CROP_STATE);
  }
  useEffect(() => {
    close();
    return () => active.current?.abort();
  }, [node.id, source, node.artwork]);

  const toggle = (mode: NonNullable<AssetPanelMode>) => {
    if (applying) return;
    close();
    if (panel !== mode) setPanel(mode);
  };
  const rectFor = (value: ImageCropState) => {
    const [w, h] = imageSize ?? [4, 3];
    const rotated = value.rotation === 90 || value.rotation === 270;
    return computeInitialNormalizedCropRect(rotated ? h : w, rotated ? w : h, value.ratio);
  };

  const apply = async () => {
    if (active.current || !panel || panel === "color") return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const { projectId, showToast } = useCanvasStore.getState();
    setApplying(true);
    try {
      const image = source || await rasterize?.();
      if (!image || signal.aborted) return;
      const label = panel === "crop" ? "裁剪与旋转" : panel === "adjust" ? "图片调整" : "智能抠图";
      let result: string;
      let ratio: string | undefined;
      if (panel === "crop") {
        const rendered = await renderCroppedImage(image, crop);
        result = rendered.dataUrl;
        ratio = rendered.ratioLabel;
      } else if (panel === "adjust") {
        result = await renderAdjustedImage(image, adjustments);
      } else {
        const { runNeuralCutout } = await import("@core/smartCutout.ts");
        if (signal.aborted) return;
        result = (await runNeuralCutout(image, { signal, onProgress: (msg) => {
          if (!signal.aborted) showToast(msg);
        } })).dataUrl;
      }
      const state = useCanvasStore.getState();
      if (signal.aborted || state.projectId !== projectId) return;
      const current = state.nodes.find((n) => n.id === node.id);
      if (!current || current.stale || current.image !== node.image || current.artwork !== node.artwork)
        return showToast("原稿已变化，请确认最新预览后重试");
      if (node.kind === "asset") {
        await state.applyAssetImageTransform(node.id, result, label, ratio);
      } else {
        state.updateNode(node.id, { ...editImagePatch(node.artwork, result, ratio), reason: label }, "已完成" + label);
      }
      if (!signal.aborted) close();
    } catch (error) {
      if (!signal.aborted) showToast(error instanceof Error ? error.message : "图像处理失败，请重试");
    } finally {
      if (active.current === controller) {
        setApplying(false);
        active.current = null;
      }
    }
  };

  const style = {
    filter: panel === "adjust" && !comparing ? buildCssFilter(adjustments) : undefined,
    transform: panel === "crop" ? `rotate(${crop.rotation}deg) scaleX(${crop.flipX ? -1 : 1})` : undefined,
  };
  const overlay = panel === "crop" && <AssetCropOverlay rect={crop.rect ?? rectFor(crop)}
    ratio={crop.ratio} naturalSize={imageSize} onChange={(rect) => setCrop({ ...crop, rect })} />;
  const controls = panel && panel !== "color" && (
    <DeferredPanel key={panel} onClose={close}>
      {panel === "adjust" ? <Adjust adjustments={adjustments} comparingOriginal={comparing}
        applying={applying} onChange={setAdjustments} onToggleCompare={() => setComparing(!comparing)}
        onReset={() => setAdjustments(DEFAULT_ADJUSTMENTS)} onApply={apply} onClose={close} />
        : panel === "crop" ? <CropPanel crop={crop} applying={applying} onChange={(next) => {
          setCrop(next.ratio !== crop.ratio || next.rotation !== crop.rotation || !next.rect
            ? { ...next, rect: rectFor(next) } : next);
        }} onCancel={close} onApply={apply} />
        : <div className="nodrag nopan absolute left-[calc(100%+20px)] top-0 z-30 w-60 space-y-3 rounded-2xl border border-line bg-surface p-4 text-xs text-ink shadow-xl">
          <strong>智能抠图</strong>
          <p className="leading-relaxed text-muted">本机移除背景，保留透明底。修改当前{node.kind === "asset" ? "主图" : "副本"}，可撤销。</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="px-2" onClick={close}>取消</button>
            <button type="button" disabled={applying} onClick={apply}
              className="flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-primary-foreground">
              {applying && <Loader2 size={14} className="animate-spin" />}抠出主体
            </button>
          </div>
        </div>}
    </DeferredPanel>
  );
  return { panel, toggle, close, style, overlay, controls };
}

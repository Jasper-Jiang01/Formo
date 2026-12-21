import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Columns2,
  Copy,
  Crop,
  FlipHorizontal2,
  GitBranch,
  Layers,
  Loader2,
  Lock,
  Minus,
  Palette,
  Pipette,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  X,
} from "lucide-react";
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CROP_STATE,
  formatBorrowCtaLabel,
  type CropRatioOption,
  type ImageAdjustments,
  type ImageCropState,
} from "@core/assetTransforms.ts";
import {
  buildLocalDecomposition,
  DECONSTRUCT_INTENTS,
  type DeconstructIntent,
} from "@core/designDeconstruct.ts";
import type { BorrowDimension, CanvasNode } from "@core/types.ts";

export type AssetPanelMode = "adjust" | "crop" | "color" | "cutout" | null;

const RATIO_OPTIONS: { id: CropRatioOption; label: string }[] = [
  { id: "free", label: "自由" },
  { id: "original", label: "原比例" },
  { id: "1:1", label: "1:1" },
  { id: "4:3", label: "4:3" },
  { id: "3:4", label: "3:4" },
  { id: "16:9", label: "16:9" },
];

export function AssetAdjustPanel({
  adjustments,
  comparingOriginal,
  applying,
  onChange,
  onToggleCompare,
  onReset,
  onApply,
  onClose,
}: {
  adjustments: ImageAdjustments;
  comparingOriginal: boolean;
  applying: boolean;
  onChange: (next: ImageAdjustments) => void;
  onToggleCompare: () => void;
  onReset: () => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const sliders: {
    key: keyof ImageAdjustments;
    label: string;
    min: number;
    max: number;
    unit?: string;
    trackClass?: string;
  }[] = [
    { key: "brightness", label: "亮度", min: -50, max: 50 },
    { key: "contrast", label: "对比度", min: -50, max: 50 },
    { key: "saturation", label: "饱和度", min: -100, max: 100 },
    {
      key: "hue",
      label: "色相",
      min: -180,
      max: 180,
      unit: "°",
      trackClass:
        "bg-gradient-to-r from-[#f87171] via-[#4ade80] via-[#38bdf8] to-[#f472b6]",
    },
    {
      key: "temperature",
      label: "色温",
      min: -50,
      max: 50,
      trackClass: "bg-gradient-to-r from-[#3b82f6] via-[#e5e5e3] to-[#f59e0b]",
    },
  ];

  const isDefault =
    adjustments.brightness === DEFAULT_ADJUSTMENTS.brightness &&
    adjustments.contrast === DEFAULT_ADJUSTMENTS.contrast &&
    adjustments.saturation === DEFAULT_ADJUSTMENTS.saturation &&
    adjustments.hue === DEFAULT_ADJUSTMENTS.hue &&
    adjustments.temperature === DEFAULT_ADJUSTMENTS.temperature;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[264px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg p-4 text-xs text-node-ink shadow-[var(--al-shadow-float)]"
    >
      <div className="mb-3.5 flex items-center justify-between border-b border-line pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <SlidersHorizontal className="h-3.5 w-3.5 text-accent-bright" />
          图片调整
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭图片调整"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3.5">
        {sliders.map((s) => {
          const val = adjustments[s.key];
          const formatted = `${val > 0 ? "+" : ""}${val}${s.unit || ""}`;
          return (
            <div key={s.key} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-ink-2">{s.label}</span>
                <span className="min-w-[44px] rounded-lg border border-line bg-well px-2 py-0.5 text-center font-mono text-[11px] tabular-nums text-ink-2">
                  {formatted}
                </span>
              </div>
              <input
                type="range"
                aria-label={s.label}
                min={s.min}
                max={s.max}
                value={val}
                onChange={(e) =>
                  onChange({ ...adjustments, [s.key]: Number(e.target.value) })
                }
                className={`h-1.5 w-full cursor-pointer appearance-none rounded-full accent-accent-bright ${
                  s.trackClass || "bg-line-strong"
                }`}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onToggleCompare}
          className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-[12px] transition ${
            comparingOriginal
              ? "border-accent-bright bg-accent/18 text-accent-bright"
              : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
          }`}
        >
          <Columns2 className="h-3.5 w-3.5 shrink-0" />
          {comparingOriginal ? "正在看原图" : "对比原图"}
        </button>
        <button
          type="button"
          disabled={isDefault}
          onClick={onReset}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-[12px] text-muted transition hover:bg-fill-hover hover:text-ink disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3 shrink-0" />
          重置
        </button>
      </div>

      <button
        type="button"
        disabled={applying || isDefault}
        onClick={onApply}
        className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {applying ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Check className="h-3.5 w-3.5" />
        )}
        完成调整
      </button>
    </div>
  );
}

export function AssetCropPanel({
  crop,
  applying,
  onChange,
  onCancel,
  onApply,
}: {
  crop: ImageCropState;
  applying: boolean;
  onChange: (next: ImageCropState) => void;
  onCancel: () => void;
  onApply: () => void;
}) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[264px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg p-4 text-xs text-node-ink shadow-[var(--al-shadow-float)]"
    >
      <div className="mb-3.5 flex items-center justify-between border-b border-line pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <Crop className="h-3.5 w-3.5 text-accent-bright" />
          裁剪与旋转
        </span>
        <button
          type="button"
          onClick={onCancel}
          aria-label="关闭裁剪"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-2 text-[11.5px] text-muted">裁剪比例</div>
      <div className="grid grid-cols-3 gap-1.5">
        {RATIO_OPTIONS.map((opt) => {
          const active = crop.ratio === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange({ ...crop, ratio: opt.id })}
              className={`h-8 rounded-xl border text-[12px] font-medium transition ${
                active
                  ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                  : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className="my-3.5 h-px bg-line" />

      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          title="逆时针旋转 90°"
          onClick={() => onChange({ ...crop, rotation: (crop.rotation + 270) % 360 })}
          className="grid h-8 place-items-center rounded-xl border border-line bg-well text-ink-2 transition hover:border-line-strong hover:text-ink"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="顺时针旋转 90°"
          onClick={() => onChange({ ...crop, rotation: (crop.rotation + 90) % 360 })}
          className="grid h-8 place-items-center rounded-xl border border-line bg-well text-ink-2 transition hover:border-line-strong hover:text-ink"
        >
          <RotateCw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="水平翻转"
          onClick={() => onChange({ ...crop, flipX: !crop.flipX })}
          className={`grid h-8 place-items-center rounded-xl border transition ${
            crop.flipX
              ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
              : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
          }`}
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="重置裁剪"
          onClick={() => onChange({ ...DEFAULT_CROP_STATE })}
          className="grid h-8 place-items-center rounded-xl border border-line bg-well text-muted transition hover:border-line-strong hover:text-ink"
        >
          <span className="text-[11px]">重置</span>
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-9 shrink-0 whitespace-nowrap rounded-xl px-3 text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          取消
        </button>
        <button
          type="button"
          disabled={applying}
          onClick={onApply}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
        >
          {applying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          完成裁剪
        </button>
      </div>
    </div>
  );
}

export function AssetColorPanel({
  colors,
  lockColor,
  eyedropperActive,
  onCountChange,
  onToggleLock,
  onCopyHex,
  onToggleEyedropper,
  onCreatePaletteNode,
  onClose,
}: {
  colors: string[];
  lockColor?: string;
  eyedropperActive: boolean;
  onCountChange: (count: number) => void;
  onToggleLock: (hex: string) => void;
  onCopyHex: (hex: string) => void;
  onToggleEyedropper: () => void;
  onCreatePaletteNode: () => void;
  onClose: () => void;
}) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[264px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg p-4 text-xs text-node-ink shadow-[var(--al-shadow-float)]"
    >
      <div className="mb-3.5 flex items-center justify-between border-b border-line pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <Pipette className="h-3.5 w-3.5 text-accent-bright" />
          提取色彩
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭提取色彩"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12px] text-ink-2">颜色数量</span>
        <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-well px-1 py-0.5">
          <button
            type="button"
            disabled={colors.length <= 3}
            onClick={() => onCountChange(Math.max(3, colors.length - 1))}
            className="grid h-6 w-6 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-35"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="min-w-[22px] text-center font-mono text-[12px] tabular-nums text-ink">
            {colors.length}
          </span>
          <button
            type="button"
            disabled={colors.length >= 7}
            onClick={() => onCountChange(Math.min(7, colors.length + 1))}
            className="grid h-6 w-6 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-35"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Connected Swatch Preview */}
      <div className="mb-3 flex h-7 overflow-hidden rounded-lg border border-line">
        {colors.map((c, i) => (
          <div key={`${c}-${i}`} className="flex-1" style={{ background: c }} />
        ))}
      </div>

      {/* Color Rows */}
      <div className="space-y-2">
        {colors.map((c, idx) => {
          const hex = c.toUpperCase();
          const isLocked = lockColor?.toUpperCase() === hex;
          return (
            <div key={`${hex}-${idx}`} className="flex items-center gap-2.5">
              <span
                className="h-6 w-6 shrink-0 rounded-md border border-white/15"
                style={{ background: hex }}
              />
              <span className="flex-1 font-mono text-[12px] text-ink-2">{hex}</span>
              <button
                type="button"
                onClick={() => onToggleLock(hex)}
                title={isLocked ? "取消锁定主色" : "锁定为主色"}
                className={`grid h-6 w-6 place-items-center rounded-lg transition ${
                  isLocked
                    ? "bg-accent/18 text-accent-bright"
                    : "text-muted hover:bg-fill-hover hover:text-ink"
                }`}
              >
                <Lock className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onCopyHex(hex)}
                title="复制色值"
                className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onToggleEyedropper}
        className={`mt-4 inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border text-[12px] font-medium transition ${
          eyedropperActive
            ? "border-accent-bright bg-accent/25 text-accent-bright"
            : "border-accent/35 bg-accent/12 text-accent-bright hover:bg-accent/20"
        }`}
      >
        <Pipette className="h-3.5 w-3.5 shrink-0" />
        {eyedropperActive ? "点击左侧图片取色中…" : "吸管取色"}
      </button>

      <button
        type="button"
        onClick={onCreatePaletteNode}
        className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <Palette className="h-3.5 w-3.5 shrink-0" />
        创建配色节点
      </button>
    </div>
  );
}

export function AssetAnalyzePanel({
  node,
  activeDims,
  colors,
  deconstructing,
  cuttingOut,
  onToggleDim,
  onRunDeepDeconstruct,
  onExtractPalette,
  onCutoutSubject,
  onApplyIntent,
  onConnectExplore,
  onClose,
}: {
  node: CanvasNode;
  activeDims: BorrowDimension[];
  colors: string[];
  deconstructing: boolean;
  cuttingOut: boolean;
  onToggleDim: (dim: BorrowDimension) => void;
  onRunDeepDeconstruct: () => void;
  onExtractPalette: () => void;
  onCutoutSubject: (spawnNode: boolean) => void;
  onApplyIntent: (intent: DeconstructIntent) => void;
  onConnectExplore: () => void;
  onClose: () => void;
}) {
  const isMain = node.role === "作为主图";
  const decomp = node.decomposition ?? buildLocalDecomposition(node);
  const displayColors = colors.length > 0 ? colors : decomp.palette.colors;
  const paletteChecked = activeDims.includes("palette");
  const layoutChecked = activeDims.includes("composition");
  const textureChecked = activeDims.includes("texture") || activeDims.includes("mood");
  const panelRef = useRef<HTMLDivElement>(null);
  const [openLeft, setOpenLeft] = useState(false);

  useLayoutEffect(() => {
    const el = panelRef.current;
    const host = el?.parentElement;
    if (!host || typeof window === "undefined") return;
    const rect = host.getBoundingClientRect();
    const panelWidth = 328;
    const gap = 20;
    const rightSpace = window.innerWidth - rect.right;
    const leftSpace = rect.left;
    setOpenLeft(rightSpace < panelWidth + gap + 16 && leftSpace > rightSpace);
  }, [node.x, node.width]);

  return (
    <div
      ref={panelRef}
      onPointerDown={(e) => e.stopPropagation()}
      className={`altera-toolbar-enter nodrag nopan absolute top-0 ${
        openLeft ? "right-[calc(100%+20px)]" : "left-[calc(100%+20px)]"
      } z-30 max-h-[82vh] w-[328px] overflow-y-auto rounded-[24px] border-[1.5px] border-node-border bg-node-bg p-4 text-xs text-node-ink shadow-[var(--al-shadow-float)]`}
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-accent-bright" />
          <span className="text-[13px] font-medium text-ink">设计解构</span>
          <span className="rounded-md border border-line bg-well px-1.5 py-0.5 text-[10px] text-muted">
            {decomp.source === "vlm" ? "AI 视觉解构" : "本机即时解构"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={deconstructing}
            onClick={onRunDeepDeconstruct}
            title="调用视觉模型深度解构配色、排版、主体、字体与光影"
            className="inline-flex h-6 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 text-[10.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-50"
          >
            {deconstructing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3 text-accent-bright" />
            )}
            {deconstructing ? "解构中…" : "AI 深度解构"}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设计解构"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 5-Dimension Design Gene Breakdown */}
      <div className="space-y-2">
        {/* 1. Palette */}
        <div
          className={`rounded-xl border p-2.5 transition ${
            paletteChecked
              ? "border-accent-bright/55 bg-[var(--al-accent-tint)]"
              : "border-line bg-well"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onToggleDim("palette")}
              className="inline-flex items-center gap-2 text-[12px] font-medium text-ink"
            >
              <span
                className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${
                  paletteChecked
                    ? "border-accent-bright bg-accent text-white"
                    : "border-line-strong bg-transparent"
                }`}
              >
                {paletteChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              配色 · {decomp.palette.name}
            </button>
            <button
              type="button"
              onClick={onExtractPalette}
              className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2 transition hover:border-line-strong hover:text-ink"
            >
              <Palette className="h-2.5 w-2.5" />
              拆出色板
            </button>
          </div>
          <div className="mt-1.5 flex h-4 overflow-hidden rounded-md border border-line">
            {displayColors.slice(0, 5).map((c, i) => (
              <span key={`${c}-${i}`} className="flex-1" style={{ background: c }} title={c} />
            ))}
          </div>
        </div>

        {/* 2. Layout */}
        <button
          type="button"
          onClick={() => onToggleDim("composition")}
          className={`block w-full rounded-xl border p-2.5 text-left transition ${
            layoutChecked
              ? "border-accent-bright/55 bg-[var(--al-accent-tint)]"
              : "border-line bg-well hover:border-line-strong"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[12px] font-medium text-ink">
              <span
                className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${
                  layoutChecked
                    ? "border-accent-bright bg-accent text-white"
                    : "border-line-strong bg-transparent"
                }`}
              >
                {layoutChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              排版 · {decomp.layout.skeleton}
            </span>
            <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
              {decomp.layout.ratio}
            </span>
          </div>
          <div className="mt-1 pl-6 text-[11px] text-muted">
            {decomp.layout.summary || "构图未识别"}
          </div>
        </button>

        {/* 3. Subject & Background */}
        <div className="rounded-xl border border-line bg-well p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink">
              <Scissors className="h-3.5 w-3.5 text-ink-2" />
              主体 · {decomp.subject.label}
            </span>
            <button
              type="button"
              disabled={cuttingOut}
              onClick={() => onCutoutSubject(Boolean(decomp.subject.cutoutImage))}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              {cuttingOut ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
              ) : (
                <Scissors className="h-2.5 w-2.5" />
              )}
              {cuttingOut
                ? "抠图中…"
                : decomp.subject.cutoutImage
                  ? "拆出主体节点"
                  : "一键抠出主体"}
            </button>
          </div>
          <div className="mt-1 flex items-center gap-2 pl-5">
            {decomp.subject.cutoutImage && (
              <img
                src={decomp.subject.cutoutImage}
                alt="主体抠图预览"
                className="h-9 w-9 shrink-0 rounded-md border border-line bg-[repeating-conic-gradient(#262624_0%_25%,#1a1a18_0%_50%)] bg-[length:8px_8px] object-contain"
              />
            )}
            <div className="text-[11px] text-muted">背景：{decomp.subject.background}</div>
          </div>
        </div>

        {/* 4. Typography */}
        <div className="rounded-xl border border-line bg-well p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink">
              <Type className="h-3.5 w-3.5 text-ink-2" />
              字体 · {decomp.typography.style || "未识别"}
            </span>
            <span className="text-[10px] text-muted">{decomp.typography.tone}</span>
          </div>
          <div className="mt-1 pl-5 text-[11px] text-muted">{decomp.typography.hierarchy}</div>
        </div>

        {/* 5. Lighting & Texture */}
        <button
          type="button"
          onClick={() => {
            onToggleDim("texture");
            if (activeDims.includes("texture") === activeDims.includes("mood")) {
              onToggleDim("mood");
            }
          }}
          className={`block w-full rounded-xl border p-2.5 text-left transition ${
            textureChecked
              ? "border-accent-bright/55 bg-[var(--al-accent-tint)]"
              : "border-line bg-well hover:border-line-strong"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[12px] font-medium text-ink">
              <span
                className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${
                  textureChecked
                    ? "border-accent-bright bg-accent text-white"
                    : "border-line-strong bg-transparent"
                }`}
              >
                {textureChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              光影与质感
            </span>
            <Sun className="h-3 w-3 text-muted" />
          </div>
          <div className="mt-1 pl-6 text-[11px] text-muted">
            {[decomp.texture.lighting, decomp.texture.material].filter(Boolean).join(" · ") || "未识别"}
          </div>
          {decomp.texture.moodTags.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1 pl-6">
              {decomp.texture.moodTags.slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </button>
      </div>

      {/* 4 Flagship Direct-Use Intents */}
      <div className="mt-3.5 border-t border-line pt-3">
        <div className="mb-2 text-[11px] font-medium text-ink-2">选中某一部分，直接这样用</div>
        <div className="grid grid-cols-1 gap-1.5">
          {DECONSTRUCT_INTENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onApplyIntent(item.id)}
              title={item.description}
              className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/80 px-2.5 py-2 text-left transition hover:border-line-strong hover:bg-fill-hover"
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-ink">{item.label}</div>
                <div className="truncate text-[10px] text-muted">{item.description}</div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted transition group-hover:text-ink" />
            </button>
          ))}
        </div>
      </div>

      <p className="mt-3 text-[10.5px] text-muted">
        {isMain
          ? "当前设为「作为主图」，原图将直接进入探索画面。"
          : "只传递已勾选的解构基因，原图不会直接放入成稿。"}
      </p>

      <button
        type="button"
        onClick={onConnectExplore}
        className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <GitBranch className="h-3.5 w-3.5 shrink-0" />
        {formatBorrowCtaLabel(activeDims, node.role)}
      </button>
    </div>
  );
}

import { selectNodes } from "@/store/graphIndex.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Crop,
  ImagePlus,
  LayoutGrid,
  MoreHorizontal,
  Palette,
  Pipette,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { lazy, memo, useRef, useState, type ChangeEvent, type DragEvent, type MouseEvent } from "react";
import {
  buildCssFilter,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CROP_STATE,
  renderAdjustedImage,
  renderCroppedImage,
  sampleImagePixelHex,
  type ImageAdjustments,
  type ImageCropState,
} from "@core/assetTransforms.ts";
import type { AssetPanelMode } from "./AssetPanels.tsx";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const AssetAdjustPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetAdjustPanel })));
const AssetAnalyzePanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetAnalyzePanel })));
const AssetColorPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetColorPanel })));
const AssetCropPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetCropPanel })));

const ROLE_OPTIONS = [
  { value: "只作参考", label: "整图参考", tip: "只传递已选特征，原图不入稿" },
  { value: "作为主图", label: "作为主图", tip: "原图作为画面主体进入探索" },
  { value: "Logo", label: "Logo", tip: "保持图形比例与品牌原色" },
  { value: "已有原稿", label: "已有原稿", tip: "在独立副本试色或精修" },
] as const;

const FALLBACK_COLORS = ["#101633", "#243272", "#5C65BB", "#A49AE8", "#E5DEFF"];

export const AssetNode = memo(function AssetNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);
  const toggleAssetDimension = useCanvasStore((s) => s.toggleAssetDimension);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const updateAssetPalette = useCanvasStore((s) => s.updateAssetPalette);
  const applyAssetImageTransform = useCanvasStore((s) => s.applyAssetImageTransform);
  const startExploreFromAsset = useCanvasStore((s) => s.startExploreFromAsset);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const saveCollection = useCanvasStore((s) => s.saveCollection);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const showToast = useCanvasStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [panel, setPanel] = useState<AssetPanelMode>(null);
  const [roleOpen, setRoleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [starred, setStarred] = useState(false);

  // Adjust panel state
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [applyingTransform, setApplyingTransform] = useState(false);

  // Crop panel state
  const [crop, setCrop] = useState<ImageCropState>(DEFAULT_CROP_STATE);

  // Eyedropper state
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [eyedropperPreview, setEyedropperPreview] = useState<{
    x: number;
    y: number;
    hex: string;
  } | null>(null);

  const activeDims = node.dimensions ?? ["palette", "composition", "mood"];
  const colors = node.analyzedColors?.length ? node.analyzedColors : FALLBACK_COLORS;
  const roleOption =
    ROLE_OPTIONS.find((r) => r.value === node.role) || ROLE_OPTIONS[0];
  const isIsolatedMember = useCanvasStore((s) => {
    if (node.groupId == null) return false;
    const board = selectNodes(s.nodes).byId.get(node.groupId);
    return board?.kind === "style" && !board.collapsed;
  });
  const shortImageName = (node.name || "当前参考图").replace(/\.[^.]+$/, "");

  const togglePanel = (mode: Exclude<AssetPanelMode, null>) => {
    setEyedropperActive(false);
    setEyedropperPreview(null);
    setComparingOriginal(false);
    setPanel((prev) => (prev === mode ? null : mode));
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void uploadAssetImage(node.id, f);
    e.target.value = "";
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    void uploadAssetImage(node.id, f);
  };

  const handleApplyAdjust = async () => {
    if (!node.image) return;
    setApplyingTransform(true);
    try {
      const nextUrl = await renderAdjustedImage(node.image, adjustments);
      await applyAssetImageTransform(node.id, nextUrl, "图片调整");
      setAdjustments(DEFAULT_ADJUSTMENTS);
      setComparingOriginal(false);
      setPanel(null);
    } catch {
      showToast("图片调整渲染失败，请重试");
    } finally {
      setApplyingTransform(false);
    }
  };

  const handleApplyCrop = async () => {
    if (!node.image) return;
    setApplyingTransform(true);
    try {
      const { dataUrl, ratioLabel } = await renderCroppedImage(node.image, crop);
      await applyAssetImageTransform(node.id, dataUrl, "裁剪与旋转", ratioLabel);
      setCrop(DEFAULT_CROP_STATE);
      setPanel(null);
    } catch {
      showToast("图片裁剪失败，请重试");
    } finally {
      setApplyingTransform(false);
    }
  };

  const handleColorCountChange = (count: number) => {
    const base = [...colors];
    while (base.length < count) {
      base.push(FALLBACK_COLORS[base.length % FALLBACK_COLORS.length]!);
    }
    updateAssetPalette(node.id, base.slice(0, count), node.analyzedLock);
  };

  const handleEyedropperMove = async (e: MouseEvent<HTMLDivElement>) => {
    if (!eyedropperActive || !node.image) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const hex = await sampleImagePixelHex(node.image, nx, ny);
    if (hex) {
      setEyedropperPreview({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        hex,
      });
    }
  };

  const handleEyedropperClick = async (e: MouseEvent<HTMLDivElement>) => {
    if (!eyedropperActive || !node.image) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const hex = await sampleImagePixelHex(node.image, nx, ny);
    if (!hex) return;
    const next = colors.includes(hex) ? colors : [hex, ...colors.slice(0, Math.max(2, colors.length - 1))];
    updateAssetPalette(node.id, next, hex);
    setEyedropperActive(false);
    setEyedropperPreview(null);
    showToast(`已吸取并锁定主色 ${hex}`);
  };

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(hex);
    }
    showToast(`已复制色值 ${hex}`);
  };

  const headerRight = node.image ? (
    <Popover.Root open={roleOpen} onOpenChange={setRoleOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <span>{roleOption.label}</span>
          <ChevronDown className="h-3 w-3 text-muted" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="end"
          className="altera-glass z-50 w-52 rounded-xl border border-line p-1 text-xs text-ink"
        >
          {ROLE_OPTIONS.map((opt) => {
            const active = roleOption.value === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setRoleOpen(false);
                  updateNode(node.id, { role: opt.value }, `已切换为「${opt.label}」`);
                }}
                className={`block w-full rounded-lg px-2.5 py-1.5 text-left transition ${
                  active ? "bg-accent/18 text-accent-bright" : "hover:bg-fill-hover"
                }`}
              >
                <div className="text-[12px] font-medium">{opt.label}</div>
                <div className="text-[10.5px] text-muted">{opt.tip}</div>
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  ) : null;

  const customToolbar = (
    <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-2xl border border-line px-1.5 py-1 text-[12px] font-normal text-ink">
      {node.image && (
        <>
          <button
            type="button"
            onClick={() => togglePanel("analyze")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "analyze"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI 分析
          </button>

          <button
            type="button"
            onClick={() => togglePanel("adjust")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "adjust"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {isIsolatedMember ? "调整图片" : "调整"}
          </button>

          <button
            type="button"
            onClick={() => togglePanel("crop")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "crop"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Crop className="h-3.5 w-3.5" />
            裁剪
          </button>

          <button
            type="button"
            onClick={() => togglePanel("color")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "color"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Pipette className="h-3.5 w-3.5" />
            {isIsolatedMember ? "提取色板" : "取色"}
          </button>

          {isIsolatedMember && (
            <button
              type="button"
              onClick={() => startExploreFromAsset(node.id)}
              className="inline-flex h-7 items-center gap-1 rounded-xl px-2.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              单独连接
            </button>
          )}
        </>
      )}

      {isIsolatedMember && (
        <>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <button
            type="button"
            onClick={() => selectNode(node.groupId!)}
            className="inline-flex h-7 items-center gap-1.5 rounded-xl bg-fill-selected px-2.5 font-medium text-ink transition hover:bg-fill-hover"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            返回整组
          </button>
        </>
      )}

      {node.image && !isIsolatedMember && (
        <>
          <span className="mx-1 h-4 w-px bg-line" />

          <button
            type="button"
            title="收藏到本机"
            aria-label="收藏到本机"
            onClick={() => {
              setStarred(true);
              saveCollection(node.id);
            }}
            className={`grid h-7 w-7 place-items-center rounded-xl transition ${
              starred
                ? "text-amber-400 hover:bg-fill-hover"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${starred ? "fill-amber-400" : ""}`} />
          </button>
        </>
      )}

      <button
        type="button"
        title={node.image ? "替换图片" : "上传图片"}
        aria-label={node.image ? "替换图片" : "上传图片"}
        onClick={triggerFilePicker}
        className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <ImagePlus className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={8}
            align="end"
            className="altera-glass z-50 w-40 rounded-xl border border-line p-1 text-xs text-ink"
          >
            {node.image && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    openImageEdit(node.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                >
                  <Wand2 className="h-3.5 w-3.5 text-accent-bright" />
                  精准修图
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    void decomposeAsset(node.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                >
                  <Sparkles className="h-3.5 w-3.5 text-muted" />
                  拆解配色与情绪板
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                duplicateNode(node.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <Copy className="h-3.5 w-3.5 text-muted" />
              复制节点
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                deleteSelected();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 transition hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除节点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );

  const imageFilter =
    panel === "adjust" && !comparingOriginal ? buildCssFilter(adjustments) : undefined;
  const imageTransform =
    panel === "crop"
      ? `rotate(${crop.rotation}deg) scaleX(${crop.flipX ? -1 : 1})`
      : undefined;

  return (
    <div className="relative">
      <NodeFrame
        node={node}
        selected={Boolean(selected)}
        subtitle={node.image ? node.name : undefined}
        headerRight={headerRight}
        customToolbar={customToolbar}
        disableEditDialog
        onQuickExtend={() => startExploreFromAsset(node.id)}
        quickExtendTitle="基于此参考图连接探索"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {node.image ? (
            <div>
              {/* Full-bleed image stage with live adjust / crop / eyedropper overlays */}
              <div
                onMouseMove={(e) => void handleEyedropperMove(e)}
                onMouseLeave={() => setEyedropperPreview(null)}
                onClick={(e) => void handleEyedropperClick(e)}
                className={`relative h-[248px] w-full overflow-hidden bg-well ${
                  eyedropperActive ? "nodrag nopan cursor-crosshair" : ""
                }`}
              >
                <img
                  src={node.image}
                  alt={node.name || "参考图"}
                  draggable={false}
                  style={{ filter: imageFilter, transform: imageTransform }}
                  className="block h-full w-full object-cover transition-[filter,transform] duration-150"
                />

                {/* 04.03.05 Isolated single-image edit indicator when inside a Moodboard */}
                {isIsolatedMember && selected && (
                  <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#10100f]/80 px-2.5 py-1 text-[11px] font-medium text-ink backdrop-blur-md">
                    <Check className="h-3 w-3 text-[#31d1e9]" />
                    <span className="max-w-[160px] truncate">仅改{shortImageName}</span>
                  </div>
                )}

                {/* 04.02.06 Crop Rule-of-Thirds Overlay */}
                {panel === "crop" && (
                  <div className="pointer-events-none absolute inset-4 border border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
                    <div className="grid h-full w-full grid-cols-3 grid-rows-3">
                      {Array.from({ length: 9 }).map((_, idx) => (
                        <div key={idx} className="border border-white/25" />
                      ))}
                    </div>
                    <span className="absolute -top-1 -left-1 h-2.5 w-2.5 bg-white" />
                    <span className="absolute -top-1 -right-1 h-2.5 w-2.5 bg-white" />
                    <span className="absolute -bottom-1 -left-1 h-2.5 w-2.5 bg-white" />
                    <span className="absolute -right-1 -bottom-1 h-2.5 w-2.5 bg-white" />
                  </div>
                )}

                {/* 04.02.07 Interactive Eyedropper Floating Badge */}
                {eyedropperActive && eyedropperPreview && (
                  <div
                    style={{
                      left: Math.min(210, Math.max(12, eyedropperPreview.x + 12)),
                      top: Math.max(10, eyedropperPreview.y - 34),
                    }}
                    className="pointer-events-none absolute inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-[#141413]/95 px-2.5 py-1 font-mono text-[11px] font-medium text-ink shadow-xl"
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-white/30"
                      style={{ background: eyedropperPreview.hex }}
                    />
                    {eyedropperPreview.hex}
                  </div>
                )}
              </div>

              {/* Bottom Swatch Bar + Extract Palette Pill (04.02.03) */}
              <div className="nodrag nopan flex items-center gap-2 border-t border-line bg-surface p-2.5">
                <button
                  type="button"
                  onClick={() => togglePanel("color")}
                  title="点击调整提取色彩与锁定主色"
                  className="flex h-7 flex-1 overflow-hidden rounded-lg border border-line transition hover:border-line-strong"
                >
                  {colors.slice(0, 5).map((c, idx) => (
                    <span
                      key={`${c}-${idx}`}
                      className="flex-1"
                      style={{ background: c }}
                    />
                  ))}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    extractPaletteFromAsset(node.id, colors, node.analyzedLock)
                  }
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-surface-2 px-2.5 text-[11.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <Palette className="h-3 w-3 shrink-0" />
                  <span>提取色板</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0 text-muted" />
                </button>
              </div>
            </div>
          ) : (
            /* 04.02.00 Empty Upload State & 04.02.01 Drag-Over State */
            <div className="p-3">
              <div
                className={`flex h-[244px] flex-col items-center justify-center rounded-xl border border-dashed px-4 text-center transition ${
                  isDragging
                    ? "border-accent-bright bg-[var(--al-accent-tint)]"
                    : "border-line-strong bg-well/60"
                }`}
              >
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-ink-2">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <div className="text-[14px] font-medium text-ink">
                  {isDragging ? "松开以添加参考图" : "拖入图片，或按 ⌘V 粘贴"}
                </div>
                <div className="mt-1 text-[11.5px] text-muted">
                  JPG、PNG、WebP · 每张图生成一个节点
                </div>
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="nodrag nopan mt-4 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-4 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  上传图片
                </button>
              </div>
            </div>
          )}
        </div>
      </NodeFrame>

      {/* 4 Attached Floating Side Panels */}
      {node.image && panel && (
        <DeferredPanel key={panel} onClose={() => setPanel(null)}>
          {panel === "adjust" && (
            <AssetAdjustPanel
              adjustments={adjustments}
              comparingOriginal={comparingOriginal}
              applying={applyingTransform}
              onChange={setAdjustments}
              onToggleCompare={() => setComparingOriginal((v) => !v)}
              onReset={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
              onApply={() => void handleApplyAdjust()}
              onClose={() => {
                setComparingOriginal(false);
                setPanel(null);
              }}
            />
          )}

          {panel === "crop" && (
            <AssetCropPanel
              crop={crop}
              applying={applyingTransform}
              onChange={setCrop}
              onCancel={() => {
                setCrop(DEFAULT_CROP_STATE);
                setPanel(null);
              }}
              onApply={() => void handleApplyCrop()}
            />
          )}

          {panel === "color" && (
            <AssetColorPanel
              colors={colors}
              lockColor={node.analyzedLock}
              eyedropperActive={eyedropperActive}
              onCountChange={handleColorCountChange}
              onToggleLock={(hex) =>
                updateAssetPalette(
                  node.id,
                  colors,
                  node.analyzedLock?.toUpperCase() === hex ? "" : hex,
                )
              }
              onCopyHex={handleCopyHex}
              onToggleEyedropper={() => setEyedropperActive((v) => !v)}
              onCreatePaletteNode={() => {
                extractPaletteFromAsset(node.id, colors, node.analyzedLock);
                setPanel(null);
              }}
              onClose={() => {
                setEyedropperActive(false);
                setEyedropperPreview(null);
                setPanel(null);
              }}
            />
          )}

          {panel === "analyze" && (
            <AssetAnalyzePanel
              node={node}
              activeDims={activeDims}
              colors={colors}
              onToggleDim={(dim) => toggleAssetDimension(node.id, dim)}
              onConnectExplore={() => {
                startExploreFromAsset(node.id);
                setPanel(null);
              }}
              onClose={() => setPanel(null)}
            />
          )}
        </DeferredPanel>
      )}
    </div>
  );
});

import { selectNodes } from "@/store/graphIndex.ts";
import { ArrowUpRight, Check, ImagePlus, Palette, Upload } from "lucide-react";
import { lazy, memo, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type MouseEvent } from "react";
import { extractColorsFromImage } from "@core/imageAnalyzer.ts";
import {
  buildCssFilter,
  computeAssetCardWidth,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CROP_STATE,
  renderAdjustedImage,
  renderCroppedImage,
  sampleImagePixelHex,
  type ImageAdjustments,
  type ImageCropState,
} from "@core/assetTransforms.ts";
import { type DnaDimension } from "@core/types.ts";
import { resolveProductPolicy, toLegacySubjectProtection } from "@core/productProtection.ts";
import { ProductMaskDrawer } from "@/components/nodes/ProductMaskDrawer.tsx";
import { AssetDnaStrip } from "./AssetDnaStrip.tsx";
import type { AssetPanelMode } from "./AssetPanels.tsx";
import { AssetRoleMenu, AssetToolbar } from "./AssetToolbar.tsx";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const AssetAdjustPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetAdjustPanel })));
const AssetAnalyzePanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetAnalyzePanel })));
const AssetColorPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetColorPanel })));
const AssetCropPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetCropPanel })));

const FALLBACK_COLORS = ["#101633", "#243272", "#5C65BB", "#A49AE8", "#E5DEFF"];

export const AssetNode = memo(function AssetNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const cutoutAssetSubject = useCanvasStore((s) => s.cutoutAssetSubject);
  const applyDeconstructIntent = useCanvasStore((s) => s.applyDeconstructIntent);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);
  const toggleAssetDimension = useCanvasStore((s) => s.toggleAssetDimension);
  const updateAssetDnaTrait = useCanvasStore((s) => s.updateAssetDnaTrait);
  const connectedDnaKey = useCanvasStore((s) =>
    s.edges
      .filter((e) => e.from === node.id && e.dimension)
      .map((e) => e.dimension)
      .join(","),
  );
  const connectedDnaDims = useMemo(
    () =>
      new Set<DnaDimension>(
        connectedDnaKey ? (connectedDnaKey.split(",") as DnaDimension[]) : [],
      ),
    [connectedDnaKey],
  );
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const extractDnaFromAsset = useCanvasStore((s) => s.extractDnaFromAsset);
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
  const [maskDrawerOpen, setMaskDrawerOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [starred, setStarred] = useState(false);
  const [loadedSize, setLoadedSize] = useState<{
    src: string;
    size: [number, number];
  } | null>(null);

  // Adjust panel state
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [applyingTransform, setApplyingTransform] = useState(false);
  const [deconstructing, setDeconstructing] = useState(false);
  const [cuttingOut, setCuttingOut] = useState(false);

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
  const [extractingColors, setExtractingColors] = useState(false);
  const colors = node.analyzedColors?.length ? node.analyzedColors : [];
  const hasRealColors = colors.length > 0;

  useEffect(() => {
    const imgSrc = node.image;
    if (!imgSrc || node.analyzedColors?.length) return;
    let cancelled = false;
    setExtractingColors(true);
    void extractColorsFromImage(imgSrc, 5)
      .then((extracted) => {
        if (cancelled || !extracted.colors.length) return;
        useCanvasStore.setState((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === node.id && n.image === imgSrc && !n.analyzedColors?.length
              ? {
                  ...n,
                  analyzedColors: extracted.colors,
                  analyzedLock: n.analyzedLock ?? extracted.lockColor,
                  analyzedSize: n.analyzedSize ?? [extracted.width, extracted.height],
                }
              : n,
          ),
        }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setExtractingColors(false);
      });
    return () => {
      cancelled = true;
    };
  }, [node.id, node.image, node.analyzedColors?.length]);
  const isIsolatedMember = useCanvasStore((s) => {
    if (node.groupId == null) return false;
    const board = selectNodes(s.nodes).byId.get(node.groupId);
    return board?.kind === "style" && !board.collapsed;
  });
  const rawShortName = (node.name || "当前参考图").replace(/\.[^.]+$/, "");
  const shortImageName = /^[0-9a-f_-]{20,}$/i.test(rawShortName)
    ? node.decomposition?.palette.name || "参考图"
    : rawShortName;
  const showDnaStrip =
    !isIsolatedMember &&
    node.role !== "作为主图" &&
    node.role !== "已有原稿" &&
    node.role !== "Logo";
  const imageSize: [number, number] | undefined =
    node.analyzedSize && node.analyzedSize[0] > 0 && node.analyzedSize[1] > 0
      ? node.analyzedSize
      : loadedSize && loadedSize.src === node.image
        ? loadedSize.size
        : undefined;
  const cardWidth = computeAssetCardWidth(imageSize, node.width);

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
    <AssetRoleMenu
      roleValue={node.role}
      open={roleOpen}
      onOpenChange={setRoleOpen}
      onSelectRole={(value, label) => updateNode(node.id, { role: value }, `已切换为「${label}」`)}
    />
  ) : null;

  const customToolbar = (
    <AssetToolbar
      hasImage={Boolean(node.image)}
      panel={panel}
      isIsolatedMember={isIsolatedMember}
      starred={starred}
      moreOpen={moreOpen}
      onMoreOpenChange={setMoreOpen}
      onTogglePanel={togglePanel}
      onStartExplore={() => startExploreFromAsset(node.id)}
      onReturnToGroup={() => selectNode(node.groupId!)}
      onStar={() => {
        setStarred(true);
        saveCollection(node.id);
      }}
      onTriggerFilePicker={triggerFilePicker}
      onOpenImageEdit={() => openImageEdit(node.id)}
      onDecompose={() => void decomposeAsset(node.id)}
      onDuplicate={() => duplicateNode(node.id)}
      onDelete={deleteSelected}
    />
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
        subtitle={node.image ? shortImageName : undefined}
        headerRight={headerRight}
        customToolbar={customToolbar}
        disableEditDialog
        widthOverride={node.image ? cardWidth : undefined}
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
              {/* Full-bleed image stage adapted to natural aspect ratio so the entire image is visible */}
              <div
                onMouseMove={(e) => void handleEyedropperMove(e)}
                onMouseLeave={() => setEyedropperPreview(null)}
                onClick={(e) => void handleEyedropperClick(e)}
                style={
                  imageSize
                    ? { aspectRatio: `${imageSize[0]} / ${imageSize[1]}` }
                    : undefined
                }
                className={`relative w-full overflow-hidden bg-well ${
                  eyedropperActive ? "nodrag nopan cursor-crosshair" : ""
                }`}
              >
                <SmoothImage
                  src={node.image}
                  alt={node.name || "参考图"}
                  draggable={false}
                  onLoad={(e) => {
                    const { naturalWidth, naturalHeight } = e.currentTarget;
                    if (naturalWidth > 0 && naturalHeight > 0 && node.image) {
                      setLoadedSize((prev) =>
                        prev &&
                        prev.src === node.image &&
                        prev.size[0] === naturalWidth &&
                        prev.size[1] === naturalHeight
                          ? prev
                          : { src: node.image!, size: [naturalWidth, naturalHeight] },
                      );
                    }
                  }}
                  style={{ filter: imageFilter, transform: imageTransform }}
                  className="block min-h-[140px] h-auto w-full transition-[filter,transform] duration-150"
                />

                {/* 04.03.05 Isolated single-image edit indicator when inside a Moodboard */}
                {isIsolatedMember && selected && (
                  <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#10100f]/80 px-2.5 py-1 text-[11px] font-medium text-ink backdrop-blur-md">
                    <Check className="h-3 w-3 text-ink" />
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
                      left: Math.min(Math.max(12, cardWidth - 110), Math.max(12, eyedropperPreview.x + 12)),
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

              {/* Bottom Swatch Bar + Extract Palette Pill (only when DNA strip is not shown, avoiding duplicate palette bars) */}
              {!showDnaStrip && (
                <div className="nodrag nopan flex items-center gap-2 border-t border-line bg-surface p-2.5">
                  <button
                    type="button"
                    onClick={() => togglePanel("color")}
                    title="点击调整提取色彩与锁定主色"
                    className="flex h-7 flex-1 overflow-hidden rounded-lg border border-line bg-well transition hover:border-line-strong"
                  >
                    {hasRealColors ? (
                      colors.slice(0, 5).map((c, idx) => (
                        <span
                          key={`${c}-${idx}`}
                          className="flex-1"
                          style={{ background: c }}
                        />
                      ))
                    ) : (
                      <span className="flex flex-1 items-center justify-center text-[10.5px] text-muted">
                        {extractingColors ? "正在分析图片色彩…" : "等待提取色板"}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!hasRealColors}
                    onClick={() =>
                      extractPaletteFromAsset(node.id, colors, node.analyzedLock)
                    }
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-surface-2 px-2.5 text-[11.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Palette className="h-3 w-3 shrink-0" />
                    <span>{extractingColors ? "提取中…" : "提取色板"}</span>
                    <ArrowUpRight className="h-3 w-3 shrink-0 text-muted" />
                  </button>
                </div>
              )}

              {/* Primary Subject Bar: shown only when card is Main Subject / Original Draft */}
              {(node.role === "作为主图" || node.role === "已有原稿") && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  className="nodrag nopan flex flex-wrap items-center gap-1 border-t border-line/70 bg-well/45 px-2.5 py-2"
                >
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateNode(node.id, { role: "只作参考" }, "已切换为「参考风格」");
                    }}
                    title="当前图片将作为主体底图直接进入生成，点击切回「参考风格」"
                    className="nodrag nopan mr-0.5 inline-flex h-5 shrink-0 cursor-pointer items-center rounded-md border border-line-strong bg-surface-2 px-1.5 text-[10px] font-medium text-ink transition hover:bg-fill-hover"
                  >
                    {node.role === "已有原稿" ? "主图 · 原稿" : "主图"}
                  </button>
                  {(() => {
                    const policy = resolveProductPolicy({
                      mainAsset: node,
                      task: "asset_badge",
                    });
                    const isProtecting = policy.effectiveMode !== "creative_redesign";
                    return (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextMode = isProtecting ? "creative_redesign" : "ai_preserve";
                            updateNode(
                              node.id,
                              {
                                productProtectionMode: nextMode,
                                subjectProtection: toLegacySubjectProtection(nextMode),
                              },
                              nextMode === "ai_preserve"
                                ? "已设为「AI 尽量保留」：换背景时尽量保持商品造型与包装（出图需人工复核）"
                                : "已设为「创意改款」：允许 AI 重绘材质、造型与配色（仅作概念图）",
                            );
                          }}
                          title={`${policy.badgeLabel}（点击切换 AI 尽量保留 / 创意改款）`}
                          className={`nodrag nopan inline-flex h-5 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium transition ${
                            isProtecting
                              ? "border-jade/40 bg-jade/12 text-jade"
                              : "border-line bg-surface text-muted hover:text-ink"
                          }`}
                        >
                          <span>
                            {isProtecting ? `● ${policy.shortLabel}` : `○ ${policy.shortLabel}`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMaskDrawerOpen(true);
                          }}
                          title="打开商品保护抽屉：本机抠图、修边并确认商品范围"
                          className="nodrag nopan inline-flex h-5 cursor-pointer items-center rounded-md border border-line bg-surface-2 px-1.5 text-[10px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                        >
                          {node.productMask?.confirmed ? "检查范围" : "保护商品"}
                        </button>
                        <span className="text-[10.5px] text-ink-2">
                          作为主体底图进入生成
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 6-Dimension Design DNA Strip (extract, preview, lock, and drag-to-transplant) */}
              {showDnaStrip && (
                <AssetDnaStrip
                  node={node}
                  selected={selected}
                  deconstructing={deconstructing || node.status === "running"}
                  connectedDims={connectedDnaDims}
                  hasRealColors={hasRealColors}
                  extractingColors={extractingColors}
                  onOpenColorPanel={() => togglePanel("color")}
                  onExtractPalette={() =>
                    extractPaletteFromAsset(node.id, colors, node.analyzedLock)
                  }
                  onExtractDna={() => extractDnaFromAsset(node.id)}
                  onRunDeepDeconstruct={() => {
                    setDeconstructing(true);
                    void decomposeAsset(node.id, { spawnNodes: false }).finally(() =>
                      setDeconstructing(false),
                    );
                  }}
                  onUpdateTrait={(dim, patch) => updateAssetDnaTrait(node.id, dim, patch)}
                />
              )}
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
        {maskDrawerOpen && (
        <ProductMaskDrawer
          node={node}
          open={maskDrawerOpen}
          onClose={() => setMaskDrawerOpen(false)}
          onApply={(patch, toast) => updateNode(node.id, patch, toast)}
        />
      )}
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
              deconstructing={deconstructing}
              cuttingOut={cuttingOut}
              onToggleDim={(dim) => toggleAssetDimension(node.id, dim)}
              onRunDeepDeconstruct={() => {
                setDeconstructing(true);
                void decomposeAsset(node.id, { spawnNodes: false }).finally(() =>
                  setDeconstructing(false),
                );
              }}
              onExtractPalette={() => {
                extractPaletteFromAsset(node.id, colors, node.analyzedLock);
              }}
              onCutoutSubject={(spawnNode) => {
                setCuttingOut(true);
                void cutoutAssetSubject(node.id, { spawnNode }).finally(() =>
                  setCuttingOut(false),
                );
              }}
              onApplyIntent={(intent) => {
                void applyDeconstructIntent(node.id, intent);
                setPanel(null);
              }}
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

import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { assetRoleLabel } from "@core/nodeRegistry.ts";
import { hasDefaultDimensions } from "@core/references.ts";
import { exploreEdges, selectNodes } from "@/store/graphIndex.ts";
import { Check, ImagePlus, Maximize2, Pipette, Upload } from "lucide-react";
import { lazy, memo, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type MouseEvent } from "react";
import { extractColorsFromImage } from "@core/imageAnalyzer.ts";
import {
  computeAssetCardWidth, sampleImagePixelHex,
} from "@core/assetTransforms.ts";
import { useImageTools } from "./ImageTools.tsx";
import type { AssetPanelMode } from "./AssetPanels.tsx";
import { AssetToolbar } from "./AssetToolbar.tsx";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const AssetColorPanel = lazy(() => import("./AssetPanels.tsx").then((m) => ({ default: m.AssetColorPanel })));
const FALLBACK_COLORS = ["#101633", "#243272", "#5C65BB", "#A49AE8", "#E5DEFF"];

export const AssetNode = memo(function AssetNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  // A per-exploration override belongs to its wire. Never rewrite other branches.
  const wire = useCanvasStore((s) => {
    const links = exploreEdges(s.nodes, s.edges, node.id).filter((e) => !e.dimension);
    return links.length === 1 ? links[0] : undefined;
  });
  const multipleUses = useCanvasStore((s) =>
    exploreEdges(s.nodes, s.edges, node.id).filter((e) => !e.dimension).length > 1);
  const role = node.role === "Logo" ? node.role
    : wire?.imageRole === "reference" ? "只作参考"
    : wire?.imageRole === "main" ? "作为主图" : node.role;
  const desktop = useDesktopCanvas();
  const automaticRole = !wire?.imageRole && !node.referenceOnly && hasDefaultDimensions(node);
  const label = role === "只作参考" && automaticRole ? "图片" : assetRoleLabel(role);
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const updateAssetPalette = useCanvasStore((s) => s.updateAssetPalette);
  const startExploreFromAsset = useCanvasStore((s) => s.startExploreFromAsset);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const saveCollection = useCanvasStore((s) => s.saveCollection);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [moreOpen, setMoreOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [starred, setStarred] = useState(false);
  const [loadedSize, setLoadedSize] = useState<{
    src: string;
    size: [number, number];
  } | null>(null);

  // Eyedropper state
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [eyedropperPreview, setEyedropperPreview] = useState<{
    x: number;
    y: number;
    hex: string;
  } | null>(null);

  const [extractingColors, setExtractingColors] = useState(false);

  useEffect(() => {
    setEyedropperActive(false);
    setEyedropperPreview(null);
    setStarred(false);
  }, [node.image]);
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
                  analyzedPaletteName: n.analyzedPaletteName ?? extracted.paletteName,
                  analyzedMoodTags: n.analyzedMoodTags ?? extracted.moodTags,
                  analyzedFocus: n.analyzedFocus ?? extracted.focus,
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
  const rawShortName = (node.name || "当前主图").replace(/\.[^.]+$/, "");
  const shortImageName = /^[0-9a-f_-]{20,}$/i.test(rawShortName)
    ? node.decomposition?.palette.name || "主图"
    : rawShortName;
  const imageSize: [number, number] | undefined =
    node.analyzedSize && node.analyzedSize[0] > 0 && node.analyzedSize[1] > 0
      ? node.analyzedSize
      : loadedSize && loadedSize.src === node.image
        ? loadedSize.size
        : undefined;
  const cardWidth = computeAssetCardWidth(imageSize, node.width);

  const tools = useImageTools(node, imageSize);
  const { panel } = tools;
  const togglePanel = (mode: NonNullable<AssetPanelMode>) => {
    setEyedropperActive(false);
    setEyedropperPreview(null);
    tools.toggle(mode);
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

  /* 墨岩 Selected Floating Palette Footer */
  const selectedFooter = node.image ? (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="nodrag nopan mt-3 space-y-2"
    >
      <div className="flex h-[48px] items-center justify-between gap-2.5 rounded-[18px] border border-node-border bg-node-bg px-3 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.55)]">
        <button
          type="button"
          onClick={() => togglePanel("color")}
          title="点击调整提取色彩与锁定主色"
          className="flex h-6 w-[150px] shrink-0 overflow-hidden rounded-full bg-node-dock transition hover:ring-1 hover:ring-node-selected/60"
        >
          {hasRealColors ? (
            colors.slice(0, 5).map((c, idx) => (
              <span key={`${c}-${idx}`} className="flex-1" style={{ background: c }} />
            ))
          ) : (
            <span className="flex flex-1 items-center justify-center text-[10px] text-node-ink-2">
              {extractingColors ? "分析中…" : "等待取色"}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={!hasRealColors}
          onClick={() => extractPaletteFromAsset(node.id, colors, node.analyzedLock)}
          className="inline-flex h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-node-btn px-3 text-[12px] font-medium text-node-ink transition hover:bg-node-btn-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Pipette className="h-3.5 w-3.5 shrink-0 text-node-accent" />
          <span>{extractingColors ? "提取中…" : "提取色板"}</span>
        </button>
      </div>
    </div>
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
      reference={role === "只作参考"}
      onSwitchRole={role === "Logo" || isIsolatedMember || multipleUses ? undefined : () => {
        if (wire) {
          useCanvasStore.getState().setExploreImageRole(node.id, wire.to, role === "只作参考" ? "main" : "reference");
        } else {
          updateNode(node.id, { role: role === "只作参考" ? "作为主图" : "只作参考" });
        }
      }}
      onMockup={() => useCanvasStore.getState().createFromSources("mockup", [node.id])}
      onMutation={() => desktop ? useCanvasStore.getState().createFromSources("mutation", [node.id])
        : useCanvasStore.getState().addNodeConnected(node.id, "mutation", node.x + cardWidth + 80, node.y)}
      onMaterial={() => desktop ? useCanvasStore.getState().createFromSources("material", [node.id])
        : useCanvasStore.getState().addNodeConnected(node.id, "material", node.x + cardWidth + 80, node.y)}
      onReturnToGroup={() => selectNode(node.groupId!)}
      onStar={() => {
        setStarred(true);
        saveCollection(node.id);
      }}
      onTriggerFilePicker={triggerFilePicker}
      onOpenImageEdit={() => openImageEdit(node.id)}
      onCreateCopy={() => useCanvasStore.getState().createEditCopy(node.id)}
      onDuplicate={() => duplicateNode(node.id)}
      onDelete={() => {
        if (!selected) selectNode(node.id);
        deleteSelected();
      }}
    />
  );

  return (
    <div className="relative">
      <NodeFrame
        node={node}
        selected={Boolean(selected)}
        headerLabel={label}
        customToolbar={customToolbar}
        footer={selectedFooter}
        disableEditDialog
        widthOverride={node.image ? cardWidth : undefined}
        onQuickExtend={() => startExploreFromAsset(node.id)}
        quickExtendTitle={`基于此${label}连接探索`}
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
            <div className="px-2.5 pb-2.5">
              {/* Inset image stage with concentric 18px radius matching 墨岩 card */}
              <div
                onMouseMove={(e) => void handleEyedropperMove(e)}
                onMouseLeave={() => setEyedropperPreview(null)}
                onClick={(e) => void handleEyedropperClick(e)}
                style={
                  imageSize
                    ? { aspectRatio: `${imageSize[0]} / ${imageSize[1]}` }
                    : undefined
                }
                className={`relative w-full overflow-hidden rounded-[18px] bg-node-dock ${
                  eyedropperActive ? "nodrag nopan cursor-crosshair" : ""
                }`}
              >
                <SmoothImage
                  src={node.image}
                  alt={node.name || label}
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
                  style={tools.style}
                  className="block min-h-[140px] h-auto w-full transition-[filter,transform] duration-150"
                />

                {/* Hover top-right preview expand button (Figma 02 悬停) */}
                {!selected && !eyedropperActive && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openImageEdit(node.id);
                    }}
                    title="预览与编辑图片"
                    aria-label="预览与编辑图片"
                    className="nodrag nopan absolute top-2.5 right-2.5 grid h-7 w-7 place-items-center rounded-lg bg-black/65 text-white/90 opacity-0 backdrop-blur-md transition group-hover:opacity-100 hover:bg-black/85"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Minimal resting-state role pill when unselected */}
                {!selected && (role === "作为主图" || role === "已有原稿" || role === "Logo") && (
                  <div className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md">
                    {label}
                  </div>
                )}
                {!selected && role === "只作参考" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (wire?.imageRole) {
                        useCanvasStore.getState().setExploreImageRole(node.id, wire.to, "main");
                      } else {
                        updateNode(node.id, { role: "作为主图" }, "已设为主图");
                      }
                    }}
                    title={automaticRole ? "与「参考」节点一起直连探索时自动作为主图，点击固定用途" : "当前为「只作参考」，点击切换为「作为主图」"}
                    className="nodrag nopan absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-black/75 px-2 py-0.5 text-[10px] font-medium text-amber-300 backdrop-blur-md transition hover:bg-black/90 hover:text-amber-200"
                  >
                    {automaticRole ? "自动 · 设为主图" : "仅参考 · 设为主图"}
                  </button>
                )}

                {/* 04.03.05 Isolated single-image edit indicator when inside a Moodboard */}
                {isIsolatedMember && selected && (
                  <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#10100f]/80 px-2.5 py-1 text-[11px] font-medium text-ink backdrop-blur-md">
                    <Check className="h-3 w-3 text-ink" />
                    <span className="max-w-[160px] truncate">仅改{shortImageName}</span>
                  </div>
                )}

                {tools.overlay}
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
            </div>
          ) : (
            /* 04.02.00 Empty Upload State & 04.02.01 Drag-Over State */
            <div className="px-3 pb-3">
              <div
                className={`flex h-[232px] flex-col items-center justify-center rounded-[18px] border border-dashed px-4 text-center transition ${
                  isDragging
                    ? "border-node-selected bg-node-chip/60"
                    : "border-node-border bg-node-dock/80"
                }`}
              >
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-[16px] bg-node-chip text-node-ink-2">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <div className="text-[14px] font-medium text-node-ink">
                  {isDragging ? `松开以添加${label}` : node.name?.startsWith("图 ") ? node.name : "拖入图片，或按 ⌘V 粘贴"}
                </div>
                <div className="mt-1 text-[11.5px] text-node-ink-2">
                  JPG、PNG、WebP · 每张图生成一个节点
                </div>
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="nodrag nopan mt-4 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[14px] bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground transition hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  上传图片
                </button>
              </div>
            </div>
          )}
        </div>
    </NodeFrame>

      {tools.controls}
      {node.image && panel === "color" && (
        <DeferredPanel key={panel} onClose={tools.close}>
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
                tools.close();
              }}
              onClose={() => {
                setEyedropperActive(false);
                setEyedropperPreview(null);
                tools.close();
              }}
            />
          )}
        </DeferredPanel>
      )}
    </div>
  );
});

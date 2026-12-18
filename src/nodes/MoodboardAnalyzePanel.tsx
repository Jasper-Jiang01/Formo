import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  GitBranch,
  Layers,
  Loader2,
  Palette,
  Sparkles,
  Sun,
  Type,
  X,
} from "lucide-react";
import { buildLocalDecomposition, mergeVlmDecomposition } from "@core/designDeconstruct.ts";
import { analyzeImageSource, extractColorsFromImage } from "@core/imageAnalyzer.ts";
import { boardItems, boardPatch, changeDimension } from "@core/references.ts";
import { BORROW_DIMENSION_META, type BorrowDimension, type CanvasNode } from "@core/types.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface MoodboardAnalyzePanelProps {
  node: CanvasNode;
  members: CanvasNode[];
  onClose: () => void;
  onConnectExplore: () => void;
}

export function MoodboardAnalyzePanel({
  node,
  members,
  onClose,
  onConnectExplore,
}: MoodboardAnalyzePanelProps) {
  const isGrouped = members.length > 0;
  const standaloneItems = isGrouped ? [] : boardItems(node);
  const itemCount = isGrouped ? members.length : standaloneItems.length;

  const [activeIdx, setActiveIdx] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [localColors, setLocalColors] = useState<string[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const [openLeft, setOpenLeft] = useState(false);

  const updateNode = useCanvasStore((s) => s.updateNode);
  const toggleAssetDimension = useCanvasStore((s) => s.toggleAssetDimension);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const showToast = useCanvasStore((s) => s.showToast);

  const safeIdx = Math.min(activeIdx, Math.max(0, itemCount - 1));
  const activeMember = isGrouped ? members[safeIdx] : undefined;
  const activeRefItem = !isGrouped ? standaloneItems[safeIdx] : undefined;
  const activeImage = activeMember?.image || activeRefItem?.image || "";

  useEffect(() => {
    if (!activeImage) {
      setLocalColors([]);
      return;
    }
    const existing = activeMember?.analyzedColors ?? node.analyzedColors;
    if (existing?.length) {
      setLocalColors(existing);
      return;
    }
    let cancelled = false;
    void extractColorsFromImage(activeImage, 5)
      .then((res) => {
        if (!cancelled && res.colors.length) setLocalColors(res.colors);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeImage, activeMember?.analyzedColors, node.analyzedColors]);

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

  const targetNodeForDecomp: CanvasNode = activeMember ?? {
    ...node,
    image: activeImage,
    analyzedColors: localColors.length ? localColors : node.analyzedColors,
  };
  const decomp = targetNodeForDecomp.decomposition ?? buildLocalDecomposition(targetNodeForDecomp);
  const displayColors =
    (activeMember?.analyzedColors?.length ? activeMember.analyzedColors : localColors).length > 0
      ? activeMember?.analyzedColors?.length
        ? activeMember.analyzedColors
        : localColors
      : decomp.palette.colors;

  const activeDims: BorrowDimension[] = activeMember
    ? (activeMember.dimensions ?? ["palette", "composition", "mood"])
    : (activeRefItem?.dimensions ?? ["palette", "composition", "mood"]);

  const paletteChecked = activeDims.includes("palette");
  const layoutChecked = activeDims.includes("composition");
  const textureChecked = activeDims.includes("texture");
  const moodChecked = activeDims.includes("mood");

  const handleToggleDim = (dim: BorrowDimension) => {
    if (activeMember) {
      toggleAssetDimension(activeMember.id, dim);
      return;
    }
    if (!standaloneItems.length) return;
    const nextItems = standaloneItems.map((item, idx) =>
      idx === safeIdx ? changeDimension(item, dim) : item,
    );
    updateNode(node.id, boardPatch(nextItems));
  };

  const handleDeepAnalyze = async () => {
    if (!activeImage) return;
    if (activeMember) {
      setAnalyzing(true);
      try {
        await decomposeAsset(activeMember.id, { spawnNodes: false });
      } finally {
        setAnalyzing(false);
      }
      return;
    }

    setAnalyzing(true);
    const startProjectId = useCanvasStore.getState().projectId;
    const ctrl = new AbortController();
    try {
      const analyzed = await analyzeImageSource(
        activeImage,
        activeRefItem?.name || node.name || "情绪板参考图.png",
      );
      if (useCanvasStore.getState().projectId !== startProjectId) return;
      let finalDecomp = buildLocalDecomposition({
        name: activeRefItem?.name || node.name,
        analyzedColors: analyzed.colors,
        analyzedLock: analyzed.lockColor,
        analyzedPaletteName: analyzed.paletteName,
        analyzedRatio: analyzed.ratio,
        analyzedLayouts: analyzed.layouts,
        analyzedMoodTags: analyzed.moodTags,
      });
      let nextTags = analyzed.moodTags;

      const aiCfg = useCanvasStore.getState().aiConfig;
      const canUseCloudVlm =
        aiCfg.enabled &&
        Boolean(aiCfg.platform ? aiCfg.platform.routes.vision : aiCfg.apiKey);
      if (canUseCloudVlm) {
        const ok = await confirmAction({
          title: "调用云端视觉模型分析情绪板？",
          description: "将发送当前参考图用于视觉维度识别（配色、构图、质感与氛围），按视觉读图计费。",
          confirmLabel: "确认分析",
        });
        if (useCanvasStore.getState().projectId !== startProjectId) return;
        if (ok) {
          const client = await import("@core/aiClient.ts");
          const outcome = await client.analyzeImageWithVlm(activeImage, aiCfg, ctrl.signal);
          if (useCanvasStore.getState().projectId !== startProjectId) return;
          if (outcome.data) {
            finalDecomp = mergeVlmDecomposition(finalDecomp, outcome.data);
            if (outcome.data.moodTags?.length) nextTags = outcome.data.moodTags;
          } else if (outcome.error) {
            showToast(`视觉分析回退至本机解构：${outcome.error}`);
          }
        }
      }

      if (useCanvasStore.getState().projectId !== startProjectId) return;
      updateNode(
        node.id,
        {
          analyzedColors: analyzed.colors,
          analyzedLock: analyzed.lockColor,
          analyzedPaletteName: finalDecomp.palette.name,
          analyzedRatio: analyzed.ratio,
          analyzedLayouts: analyzed.layouts,
          analyzedMoodTags: nextTags,
          tags: nextTags,
          decomposition: finalDecomp,
        },
        finalDecomp.source === "vlm" ? "已完成情绪板 AI 画面维度分析" : "已完成情绪板本机画面维度分析",
      );
      setLocalColors(analyzed.colors);
    } catch (err) {
      if (useCanvasStore.getState().projectId === startProjectId) {
        showToast(err instanceof Error ? err.message : "情绪板画面分析失败");
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExtractPalette = () => {
    if (!displayColors.length) return;
    extractPaletteFromAsset(
      activeMember ? activeMember.id : node.id,
      displayColors,
      activeMember?.analyzedLock ?? node.analyzedLock ?? displayColors[0],
    );
  };

  return (
    <div
      ref={panelRef}
      onPointerDown={(e) => e.stopPropagation()}
      className={`altera-toolbar-enter nodrag nopan absolute top-0 ${
        openLeft ? "right-[calc(100%+20px)]" : "left-[calc(100%+20px)]"
      } z-30 max-h-[82vh] w-[328px] overflow-y-auto rounded-[20px] border border-line bg-surface p-4 text-xs text-ink shadow-[var(--al-highlight),var(--al-shadow-float)]`}
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-accent-bright" />
          <span className="text-[13px] font-medium text-ink">画面维度分析</span>
          <span className="rounded-md border border-line bg-well px-1.5 py-0.5 text-[10px] text-muted">
            {decomp.source === "vlm" ? "AI 视觉分析" : "本机即时分析"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={analyzing || !activeImage}
            onClick={() => void handleDeepAnalyze()}
            title="调用视觉模型深度分析情绪板的配色、构图、质感与氛围"
            className="inline-flex h-6 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 text-[10.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-50"
          >
            {analyzing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3 text-accent-bright" />
            )}
            {analyzing ? "分析中…" : "AI 深度分析"}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭画面维度分析"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Multi-image selector when moodboard has 2+ images */}
      {itemCount > 1 && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(isGrouped ? members : standaloneItems).map((item, idx) => {
            const img = item.image;
            const active = idx === safeIdx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border transition ${
                  active
                    ? "border-accent-bright ring-1 ring-accent-bright/40"
                    : "border-line opacity-65 hover:opacity-100"
                }`}
                title={`第 ${idx + 1} 张参考图`}
              >
                {img ? (
                  <img src={img} alt="" className="h-full w-full object-cover" draggable={false} />
                ) : (
                  <span className="grid h-full w-full place-items-center bg-well text-[10px] text-muted">
                    {idx + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* 4-Dimension Visual Breakdown */}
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
              onClick={() => handleToggleDim("palette")}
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
              {BORROW_DIMENSION_META.palette.short} · {decomp.palette.name}
            </button>
            <button
              type="button"
              onClick={handleExtractPalette}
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

        {/* 2. Composition / Layout */}
        <button
          type="button"
          onClick={() => handleToggleDim("composition")}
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
              {BORROW_DIMENSION_META.composition.short} · {decomp.layout.skeleton}
            </span>
            <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
              {decomp.layout.ratio}
            </span>
          </div>
          <div className="mt-1 pl-6 text-[11px] text-muted">
            {decomp.layout.focalPoint} · {decomp.layout.whitespace}
          </div>
        </button>

        {/* 3. Texture */}
        <button
          type="button"
          onClick={() => handleToggleDim("texture")}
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
              {BORROW_DIMENSION_META.texture.short} · {decomp.texture.material}
            </span>
            <Type className="h-3 w-3 text-muted" />
          </div>
          <div className="mt-1 pl-6 text-[11px] text-muted">{decomp.typography.style}</div>
        </button>

        {/* 4. Mood & Lighting */}
        <button
          type="button"
          onClick={() => handleToggleDim("mood")}
          className={`block w-full rounded-xl border p-2.5 text-left transition ${
            moodChecked
              ? "border-accent-bright/55 bg-[var(--al-accent-tint)]"
              : "border-line bg-well hover:border-line-strong"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[12px] font-medium text-ink">
              <span
                className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${
                  moodChecked
                    ? "border-accent-bright bg-accent text-white"
                    : "border-line-strong bg-transparent"
                }`}
              >
                {moodChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              {BORROW_DIMENSION_META.mood.short} · {decomp.texture.lighting}
            </span>
            <Sun className="h-3 w-3 text-muted" />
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

      <p className="mt-3 text-[10.5px] text-muted">
        勾选需要借鉴的画面维度，连入「探索」后仅传递已选维度的风格特征。
      </p>

      <button
        type="button"
        onClick={() => {
          onConnectExplore();
          onClose();
        }}
        className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <GitBranch className="h-3.5 w-3.5 shrink-0" />
        连接探索
      </button>
    </div>
  );
}

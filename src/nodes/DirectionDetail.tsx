import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  Contrast,
  Download,
  FolderHeart,
  Image as ImageIcon,
  Lock,
  MousePointerClick,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from "lucide-react";
import { layerShortLabel } from "@core/commandBar.ts";
import { LAYER_LABELS, renderArtworkSvg, type LayerKey } from "@core/posterSvg.ts";
import {
  analyzeAutoAdjustments,
  buildCssFilter,
  DEFAULT_ADJUSTMENTS,
  hasNonDefaultAdjustments,
  renderAdjustedImage,
  type ImageAdjustments,
} from "@core/assetTransforms.ts";
import { createInputSelector } from "@/store/graphHelpers.ts";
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
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);
  const selectDirectionTarget = useCanvasStore((s) => s.selectDirectionTarget);
  const selectLayerTarget = useCanvasStore((s) => s.selectLayerTarget);
  const clearSubSelection = useCanvasStore((s) => s.clearSubSelection);
  const selectedLayer = useCanvasStore((s) => s.selectedLayer?.nodeId === node.id ? s.selectedLayer : null);
  const directions = node.directions || [];

  const [adj, setAdj] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [localGray, setLocalGray] = useState(false);
  const [compareProduct, setCompareProduct] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [applyingAdj, setApplyingAdj] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoKey, setAutoKey] = useState<string | null>(null);
  const [syncedAdjKey, setSyncedAdjKey] = useState(() => JSON.stringify(DEFAULT_ADJUSTMENTS));
  const inputSelector = useMemo(() => createInputSelector(node.id), [node.id]);
  const upstreamNodes = useCanvasStore(inputSelector);
  const primaryProductRef = upstreamNodes.find(
    (n) => n.kind === "asset" && (n.role === "作为主图" || n.role === "已有原稿") && n.image,
  );
  const verification = focusedDir.artwork.productVerification;
  const canCompareProduct = Boolean(
    primaryProductRef?.image && focusedDir.artwork.image && focusedDir.artwork.mode === "visual",
  );

  const handleHumanSignOff = () => {
    const nextDirs = directions.map((d, idx) =>
      idx === focusedIdx
        ? {
            ...d,
            artwork: {
              ...d.artwork,
              productVerification: {
                ...(d.artwork.productVerification ?? {
                  status: "unverifiable" as const,
                  statusLabel: "无法验证",
                  corePixelCount: 0,
                  totalForegroundPixels: 0,
                  semitransparentRatio: 0,
                  mismatchedCorePixels: 0,
                  maxChannelDelta: 0,
                  outOfBounds: false,
                  reasons: ["无本机合成基准，仅记录人工目视核对"],
                }),
                humanConfirmed: { confirmedAt: Date.now() },
              },
            },
          }
        : d,
    );
    updateNode(node.id, { directions: nextDirs }, "已记录人工目视核对（独立于机器像素校验）");
  };

  const baseImageByDirRef = useRef<Map<string, string>>(new Map());
  const lastSyncedImageRef = useRef<string | undefined>(undefined);
  const syncSeqRef = useRef(0);
  const hasLockedPalette = upstreamNodes.some((u) => u.kind === "palette" && u.colors?.length);

  const currentImg = focusedDir.artwork.image;
  if (currentImg && !baseImageByDirRef.current.has(focusedDir.id)) {
    baseImageByDirRef.current.set(focusedDir.id, currentImg);
  }
  const baseImage = baseImageByDirRef.current.get(focusedDir.id) ?? currentImg;

  useEffect(() => {
    if (currentImg && currentImg === lastSyncedImageRef.current) return;
    if (currentImg) {
      baseImageByDirRef.current.set(focusedDir.id, currentImg);
    }
    setAdj(DEFAULT_ADJUSTMENTS);
    setAutoKey(null);
    setSyncedAdjKey(JSON.stringify(DEFAULT_ADJUSTMENTS));
  }, [focusedDir.id, currentImg]);

  const hasImage = Boolean(currentImg);
  const dirtyAdj = hasNonDefaultAdjustments(adj);
  const adjKey = JSON.stringify(adj);
  const needsSync = adjKey !== syncedAdjKey;
  const effectiveGray = grayscale || localGray;
  const previewFilter = [
    dirtyAdj ? buildCssFilter(adj) : "",
    effectiveGray ? "grayscale(1)" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const commitAdjustments = useCallback(
    async (nextAdj: ImageAdjustments, toastMsg?: string) => {
      const originImg = baseImageByDirRef.current.get(focusedDir.id) ?? focusedDir.artwork.image;
      if (!originImg) return;
      const seq = ++syncSeqRef.current;
      const targetKey = JSON.stringify(nextAdj);
      setApplyingAdj(true);
      try {
        const nextImg = hasNonDefaultAdjustments(nextAdj)
          ? await renderAdjustedImage(originImg, nextAdj)
          : originImg;
        if (seq !== syncSeqRef.current) return;
        const latestNode = useCanvasStore.getState().nodes.find((n) => n.id === node.id);
        const latestDirs = latestNode?.directions ?? directions;
        const nextDirs = latestDirs.map((d, i) =>
          i === focusedIdx
            ? {
                ...d,
                version: (d.version ?? 1) + 1,
                artwork: { ...d.artwork, image: nextImg },
              }
            : d,
        );
        lastSyncedImageRef.current = nextImg;
        updateNode(node.id, { directions: nextDirs }, toastMsg);
        setSyncedAdjKey(targetKey);
      } catch {
        if (seq === syncSeqRef.current) showToast("画面调色失败，请重试");
      } finally {
        if (seq === syncSeqRef.current) setApplyingAdj(false);
      }
    },
    [directions, focusedDir.artwork.image, focusedDir.id, focusedIdx, node.id, showToast, updateNode],
  );

  // Auto-sync debounced adjustments so downstream following Edit nodes update automatically
  useEffect(() => {
    if (!hasImage || !needsSync) return;
    const timer = window.setTimeout(() => {
      void commitAdjustments(adj);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [adj, commitAdjustments, hasImage, needsSync]);

  const handleResetAdjustments = () => {
    setAdj(DEFAULT_ADJUSTMENTS);
    setAutoKey(null);
    void commitAdjustments(DEFAULT_ADJUSTMENTS);
  };

  const isAutoActive = autoKey !== null && adjKey === autoKey;

  const handleAutoOptimize = async () => {
    if (!baseImage || autoBusy) return;
    if (isAutoActive) {
      handleResetAdjustments();
      return;
    }
    setAutoBusy(true);
    try {
      const res = await analyzeAutoAdjustments(baseImage, {
        lockTemperature: hasLockedPalette,
      });
      const nextKey = JSON.stringify(res.adjustments);
      setAdj(res.adjustments);
      setAutoKey(nextKey);
      await commitAdjustments(res.adjustments, `已智能优化（${res.summary}）`);
    } catch {
      showToast("智能分析失败，请重试");
    } finally {
      setAutoBusy(false);
    }
  };

  const previewArtwork =
    dirtyAdj && baseImage
      ? { ...focusedDir.artwork, image: baseImage }
      : focusedDir.artwork;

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
                  style={previewFilter ? { filter: previewFilter } : undefined}
                  className={`nodrag nopan overflow-hidden rounded-2xl border bg-well transition ${
                    activeLayer ? "border-primary/70" : "border-line"
                  }`}
                >
                  <ArtworkStage
                    artwork={previewArtwork}
                    alt={focusedDir.concept || "方向预览"}
                    scope={`gen-focus-${node.id}-${focusedIdx}`}
                    activeLayer={activeLayer}
                  />
                  {compareProduct && canCompareProduct && primaryProductRef?.image && (
                    <div className="border-t border-line bg-surface/90 p-2.5">
                      <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-ink-2">
                        <span>同机位滑杆对比（左：原商品 / 右：当前成片）</span>
                        <span>{compareSplit}%</span>
                      </div>
                      <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-line bg-well">
                        <img
                          src={focusedDir.artwork.image}
                          alt="当前成片"
                          className="h-full w-full object-contain"
                        />
                        <div
                          className="pointer-events-none absolute inset-0 overflow-hidden"
                          style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                        >
                          <img
                            src={primaryProductRef.image}
                            alt="原商品图"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-jade shadow"
                          style={{ left: `${compareSplit}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        aria-label="同机位原图与成片滑杆对比"
                        min={0}
                        max={100}
                        value={compareSplit}
                        onChange={(e) => setCompareSplit(Number(e.target.value))}
                        className="mt-2 w-full accent-jade"
                      />
                    </div>
                  )}
                </div>
                {(verification || canCompareProduct) && (
                  <div className="nodrag nopan mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-1.5 text-[10.5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ShieldCheck
                        className={`h-3.5 w-3.5 ${
                          verification?.status === "verified"
                            ? "text-jade"
                            : verification?.status === "product_changed"
                              ? "text-rose-400"
                              : "text-amber-300"
                        }`}
                      />
                      <span className="font-medium text-ink">
                        机器核对：{verification ? verification.statusLabel : "未执行原图合成"}
                      </span>
                      {verification?.humanConfirmed && (
                        <span className="rounded bg-jade/12 px-1.5 py-0.5 text-[9.5px] text-jade">
                          人工已复核
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {canCompareProduct && (
                        <button
                          type="button"
                          onClick={() => setCompareProduct((v) => !v)}
                          className={`rounded-md border px-2 py-0.5 text-[10px] transition ${
                            compareProduct
                              ? "border-jade/50 bg-jade/15 text-jade"
                              : "border-line bg-surface text-ink-2 hover:text-ink"
                          }`}
                        >
                          {compareProduct ? "收起对比" : "核对商品"}
                        </button>
                      )}
                      {!verification?.humanConfirmed && (
                        <button
                          type="button"
                          onClick={handleHumanSignOff}
                          className="rounded-md border border-line bg-surface px-2 py-0.5 text-[10px] text-ink-2 hover:text-ink"
                        >
                          标记人工复核
                        </button>
                      )}
                    </div>
                  </div>
                )}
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

        {/* Right: Studio Inspector & Actions Panel */}
        <div className="nodrag nopan flex flex-col gap-3.5 self-start rounded-2xl border border-line/80 bg-[#141413]/95 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          {selectedLayer?.nodeId === node.id &&
          selectedLayer.directionId === focusedDir.id ? (
            <div className="space-y-2 rounded-xl bg-white/[0.04] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                  <Lock className="h-3.5 w-3.5 text-ink" />
                  <span>仅改{layerShortLabel(selectedLayer.layer, focusedDir.artwork.cta)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => selectDirectionTarget(node.id, focusedDir.id, false)}
                  className="rounded-md px-1.5 py-0.5 text-[10.5px] text-muted transition hover:bg-white/[0.08] hover:text-ink"
                >
                  退出选区
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-ink-2">
                其余文字与布局已锁定，在底部指令栏输入修改即可仅作用于该图层。
              </p>
            </div>
          ) : (
            <>
              {/* Top Row: Minimal Monogram + Quick View Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.08] text-[12px] font-semibold tracking-tight text-ink">
                    {focusedDir.label}
                  </span>
                  <span className="font-mono text-[10.5px] text-muted">
                    v{focusedDir.version ?? 1}
                  </span>
                </div>
                <button
                  type="button"
                  aria-pressed={localGray}
                  onClick={() => setLocalGray((v) => !v)}
                  title="切换黑白明度检视"
                  className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium transition ${
                    localGray
                      ? "bg-white text-[#111110]"
                      : "bg-white/[0.05] text-ink-2 hover:bg-white/[0.1] hover:text-ink"
                  }`}
                >
                  <Contrast className="h-3 w-3" />
                  黑白
                </button>
              </div>

              {/* Precision Image Adjustments (bi-directional hairline sliders, zero native chrome) */}
              {hasImage && (
                <div className="space-y-2.5 rounded-xl bg-white/[0.03] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-ink-2">
                      <SlidersHorizontal className="h-3 w-3 shrink-0 text-muted" />
                      画面微调
                      {dirtyAdj && (
                        <span
                          title={applyingAdj ? "正在同步到下游" : needsSync ? "待同步" : "已自动同步"}
                          className={`inline-flex items-center text-[10px] ${
                            applyingAdj ? "text-amber-300" : "text-jade"
                          }`}
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={autoBusy || applyingAdj}
                        aria-pressed={isAutoActive}
                        onClick={() => void handleAutoOptimize()}
                        title={
                          isAutoActive
                            ? "已启用智能优化，再次点击恢复原图"
                            : hasLockedPalette
                              ? "智能优化光影与通透度（自动保护上游色板色温）"
                              : "一键摄影级智能优化（高光保护 + 自然饱和度 + 去灰雾）"
                        }
                        className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[10.5px] font-medium transition disabled:opacity-50 ${
                          isAutoActive
                            ? "bg-primary text-primary-foreground"
                            : "bg-white/[0.08] text-ink-2 hover:bg-white/[0.16] hover:text-ink"
                        }`}
                      >
                        <Wand2 className="h-3 w-3 shrink-0" />
                        {autoBusy ? "分析中" : "智能"}
                      </button>
                      {dirtyAdj && (
                        <button
                          type="button"
                          onClick={handleResetAdjustments}
                          title="重置为原图"
                          aria-label="重置画面微调"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-white/[0.08] hover:text-ink"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {(
                      [
                        { key: "brightness", label: "亮度", min: -50, max: 50 },
                        { key: "contrast", label: "对比", min: -50, max: 50 },
                        { key: "saturation", label: "饱和", min: -100, max: 100 },
                        { key: "temperature", label: "色温", min: -50, max: 50 },
                      ] as const
                    ).map(({ key, label, min, max }) => {
                      const val = adj[key];
                      const pct = ((val - min) / (max - min)) * 100;
                      const fillLeft = Math.min(50, pct);
                      const fillWidth = Math.abs(pct - 50);
                      return (
                        <div
                          key={key}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setAdj((prev) => ({ ...prev, [key]: 0 }));
                          }}
                          className="group grid grid-cols-[30px_1fr_28px] items-center gap-2.5 text-[11px]"
                        >
                          <span className={val !== 0 ? "text-ink" : "text-muted"}>{label}</span>
                          <div className="relative flex h-4 items-center">
                            {/* Hairline Track */}
                            <div className="h-[2px] w-full rounded-full bg-white/[0.12]" />
                            {/* Center zero tick */}
                            <div className="pointer-events-none absolute left-1/2 h-2 w-[1px] -translate-x-1/2 bg-white/25" />
                            {/* Bi-directional active fill from center */}
                            {fillWidth > 0 && (
                              <div
                                className="pointer-events-none absolute h-[2px] rounded-full bg-white/85"
                                style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
                              />
                            )}
                            {/* Precision circular thumb */}
                            <div
                              className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-black/40 shadow-sm transition-transform group-hover:scale-125 ${
                                val !== 0 ? "bg-white" : "bg-white/80"
                              }`}
                              style={{ left: `${pct}%` }}
                            />
                            <input
                              type="range"
                              aria-label={label}
                              min={min}
                              max={max}
                              value={val}
                              onPointerDown={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setAdj((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                              }
                              className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                            />
                          </div>
                          <span
                            className={`text-right font-mono text-[10px] tabular-nums ${
                              val !== 0 ? "text-ink" : "text-muted/75"
                            }`}
                          >
                            {val > 0 ? `+${val}` : val}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {focusedDir.artwork.mode !== "visual" && focusedDir.artwork.cta && (
                <button
                  type="button"
                  onClick={() => selectLayerTarget(node.id, focusedDir.id, "cta")}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-white/[0.05] px-2.5 text-[11px] font-medium text-ink-2 transition hover:bg-white/[0.1] hover:text-ink"
                >
                  <MousePointerClick className="h-3.5 w-3.5" />
                  选中{layerShortLabel("cta", focusedDir.artwork.cta)}
                </button>
              )}
            </>
          )}

          {/* Tier 1: Single Primary CTA */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => branchDirection(node.id, focusedIdx)}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary text-[12.5px] font-medium text-primary-foreground shadow-sm transition hover:opacity-92 active:scale-[0.99]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              继续探索
            </button>
            {focusedDir.artwork.mode !== "visual" && (
              <button
                type="button"
                onClick={() => branchDirection(node.id, focusedIdx, "palette")}
                className="nodrag nopan h-8 w-full rounded-xl bg-white/[0.05] text-[11px] text-ink-2 transition hover:bg-white/[0.1] hover:text-ink"
              >
                只改配色 · 生成两个本机分支
              </button>
            )}

            {/* Tier 2: Core Operations (2x2 borderless soft tiles) */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => adoptToEdit(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white/[0.05] text-[11.5px] text-ink/90 transition hover:bg-white/[0.1] hover:text-ink"
              >
                <Pencil className="h-3 w-3 text-ink-2" />
                局部编辑
              </button>
              <button
                type="button"
                onClick={() => void retryDirectionSlot(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white/[0.05] text-[11.5px] text-ink/90 transition hover:bg-white/[0.1] hover:text-ink"
              >
                <RefreshCw className="h-3 w-3 text-ink-2" />
                换一版
              </button>
              <button
                type="button"
                onClick={() => extractPaletteFromDirection(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white/[0.05] text-[11.5px] text-ink/90 transition hover:bg-white/[0.1] hover:text-ink"
              >
                <Palette className="h-3 w-3 text-ink-2" />
                提取配色
              </button>
              <button
                type="button"
                onClick={() => promoteDirectionToAsset(node.id, focusedIdx)}
                className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white/[0.05] text-[11.5px] text-ink/90 transition hover:bg-white/[0.1] hover:text-ink"
              >
                <ImageIcon className="h-3 w-3 text-ink-2" />
                作为参考
              </button>
            </div>
          </div>

          {/* Tier 3: Quiet Utility Footer (Save & Export) */}
          <div className="grid grid-cols-3 gap-1 border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              onClick={() => void saveDirectionToLibrary(node.id, focusedIdx)}
              className="inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg text-[10.5px] text-ink-2 transition hover:bg-white/[0.06] hover:text-ink"
            >
              <FolderHeart className="h-3 w-3" />
              资产库
            </button>
            <button
              type="button"
              onClick={() => {
                saveCurrentAsTechnique(node.id);
                showToast(`已收藏方向 ${focusedDir.label} 为技法卡`);
              }}
              className="inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg text-[10.5px] text-ink-2 transition hover:bg-white/[0.06] hover:text-ink"
            >
              <Bookmark className="h-3 w-3" />
              技法卡
            </button>
            <button
              type="button"
              onClick={() => void exportNodeImage(node.id, "png", focusedIdx)}
              className="inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg text-[10.5px] text-ink-2 transition hover:bg-white/[0.06] hover:text-ink"
            >
              <Download className="h-3 w-3" />
              导出
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

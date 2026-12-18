import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import {
  AlertTriangle,
  ArrowUp,
  Blend,
  BookmarkPlus,
  Box,
  CheckCircle2,
  Dna,
  Eye,
  GitMerge,
  Grid2x2,
  Image,
  Images,
  Layers,
  LayoutGrid,
  Loader2,
  Palette,
  RectangleHorizontal,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Type,
  X,
} from "lucide-react";
import { lazy, memo, useEffect, useMemo, useState, useTransition } from "react";
import { useShallow } from "zustand/react/shallow";
import { CompareButton } from "@/components/chrome/CanvasPanels.tsx";
import { VersionList } from "@/components/nodes/VersionList.tsx";
import { sameDirection } from "@core/directions.ts";
import { directionLabel } from "@core/explorationSettings.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { createInputSelector } from "@/store/graphHelpers.ts";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { ShapeFlipLoader } from "@/components/ui/ShapeFlipLoader.tsx";
import { DirectionTile } from "./DirectionTile.tsx";
import { EXPLORE_DIMENSIONS } from "./exploreOptions.ts";
import { VariationMatrixPanel } from "@/components/nodes/VariationMatrixPanel.tsx";
import { createDefaultMatrix } from "@core/variationMatrix.ts";

const ExploreConfig = lazy(() => import("./ExploreConfig.tsx"));
const DirectionDetail = lazy(() => import("./DirectionDetail.tsx"));

export const GenerateNode = memo(function GenerateNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const crossMix = useCanvasStore((s) => s.crossMix);
  const streamingImages = useCanvasStore((s) => s.streamingImages[node.id]);
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const clearCrossMix = useCanvasStore((s) => s.clearCrossMix);
  const composeCrossBranchMix = useCanvasStore((s) => s.composeCrossBranchMix);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const runExplore = useCanvasStore((s) => s.runExplore);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const adoptMatrixCellToEdit = useCanvasStore((s) => s.adoptMatrixCellToEdit);
  const runMatrixCells = useCanvasStore((s) => s.runMatrixCells);
  const retryMatrixCell = useCanvasStore((s) => s.retryMatrixCell);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const selectDirectionTarget = useCanvasStore((s) => s.selectDirectionTarget);
  const clearSubSelection = useCanvasStore((s) => s.clearSubSelection);
  const selectedDirections = useCanvasStore(useShallow((s) =>
    s.selectedDirections.filter((d) => d.nodeId === node.id)));
  const [loadingPanel, switchPanel] = useTransition();
  const [configOpen, setConfigOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);
  const [grayscale, setGrayscale] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [mixBarOpen, setMixBarOpen] = useState(false);
  const [galleryView, setGalleryView] = useState<"auto" | "compact" | "full">("auto");
  const [onlySelected, setOnlySelected] = useState(false);
  const [starting, setStarting] = useState(false);
  const [noteDraft, setNoteDraft] = useState(node.note ?? "");
  const aiEnabled = useCanvasStore((s) => s.aiConfig.enabled);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);

  useEffect(() => {
    setNoteDraft(node.note ?? "");
  }, [node.note]);

  const directions = node.directions || [];
  const hasDirections = directions.length > 0;
  const isManyDirections = directions.length > 8;
  const compactGallery =
    galleryView === "compact" || (galleryView === "auto" && isManyDirections);
  const visibleDirections = useMemo(() => {
    const indexed = directions.map((dir, i) => ({ dir, i }));
    if (!onlySelected || selectedDirections.length === 0) return indexed;
    const selectedSet = new Set(selectedDirections.map((s) => s.directionId));
    return indexed.filter(({ dir }) => selectedSet.has(dir.id));
  }, [directions, onlySelected, selectedDirections]);
  const isRunning = node.status === "running";
  const isBusy = isRunning || starting;
  const startExplore = () => {
    if (isBusy) return;
    setConfigOpen(false);
    setFocusedIdx(null);
    setStarting(true);
    void Promise.resolve(runExplore(node.id)).finally(() => setStarting(false));
  };
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!isRunning) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);
  const count = node.directionCount || directions.length || 3;
  const dimension = node.exploreDimension || "smart";
  const currentDimLabel =
    EXPLORE_DIMENSIONS.find((d) => d.id === dimension)?.label || "智能发散";
  const showConfigPanel = !isRunning && (!hasDirections || configOpen);
  const inputs = useMemo(() => createInputSelector(node.id), [node.id]);
  const upstreamNodes = useCanvasStore(inputs);
  const briefNode = upstreamNodes.find((n) => n.kind === "brief");
  const briefTitle = briefNode?.title;
  const editableDirections = useMemo(
    () =>
      directions
        .map((dir, idx) => ({ dir, idx }))
        .filter(({ dir }) => !dir.artwork.isAiGeneratedImage && !dir.artwork.nativeSize),
    [directions],
  );
  const canCrossMix = directions.length >= 2 && editableDirections.length >= 1;
  const hasNodeMixSelection =
    crossMix.layout?.nodeId === node.id || crossMix.color?.nodeId === node.id;
  const showMixBar = canCrossMix && (mixBarOpen || hasNodeMixSelection);

  const toggleMixBar = () => {
    if (showMixBar) {
      setMixBarOpen(false);
      if (hasNodeMixSelection) clearCrossMix();
      return;
    }
    setMixBarOpen(true);
    const firstEditable = editableDirections[0]?.idx ?? 0;
    const secondIdx = directions.length > 1 ? (firstEditable === 0 ? 1 : 0) : firstEditable;
    if (!crossMix.layout) setMixSelection(node.id, "keep", firstEditable);
    if (!crossMix.color) setMixSelection(node.id, "borrow", secondIdx);
  };
  const focusedDir =
    focusedIdx !== null && directions[focusedIdx] ? directions[focusedIdx]! : null;
  const hasWideDirections =
    hasDirections &&
    directions.some(
      (d) =>
        d.artwork.ratio === "16:9" ||
        (d.artwork.nativeSize && d.artwork.nativeSize[0] > d.artwork.nativeSize[1] * 1.2),
    );
  const useFourCols = directions.length === 4 || directions.length >= 7;
  const adaptedWidth =
    hasDirections && !focusedDir && !showConfigPanel
      ? useFourCols
        ? Math.max(node.width, hasWideDirections ? 920 : 820)
        : hasWideDirections
          ? Math.max(node.width, 780)
          : undefined
      : undefined;

  const cardWidth = adaptedWidth ?? Math.max(node.width, EXPLORATION_CARD_WIDTH);

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={() => addNodeConnected(node.id, "mix", node.x + cardWidth + 72, node.y)}
        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
      >
        <Blend className="h-4 w-4" />
        混搭
      </button>

      <span className="mx-0.5 h-4 w-px bg-white/15" />

      {hasDirections && (
        <button
          type="button"
          onClick={() => adoptToEdit(node.id)}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
        >
          <SquarePen className="h-4 w-4" />
          编辑副本
        </button>
      )}

      <button
        type="button"
        disabled={isBusy}
        onClick={startExplore}
        title="重新探索"
        aria-label="重新探索"
        className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-2 transition hover:bg-white/[0.08] hover:text-ink disabled:opacity-50"
      >
        {isBusy ? (
          <Loader2 className="h-4 w-4 animate-spin text-ink" />
        ) : (
          <RefreshCw className="h-4 w-4" />
        )}
      </button>

      <button
        type="button"
        onClick={() => {
          const nextView = node.exploreView === "matrix" ? "normal" : "matrix";
          updateNode(
            node.id,
            {
              exploreView: nextView,
              ...(nextView === "matrix" && !node.matrix
                ? {
                    matrix: createDefaultMatrix(
                      node.mode === "poster" ? "poster_layout" : "product_scene",
                    ),
                  }
                : {}),
            },
            nextView === "matrix" ? "已切换为「变量矩阵」视图" : "已切回普通探索视图",
          );
        }}
        title={node.exploreView === "matrix" ? "切回普通视图" : "变量矩阵"}
        aria-label="变量矩阵"
        className={`grid h-8 w-8 place-items-center rounded-[10px] transition ${
          node.exploreView === "matrix"
            ? "bg-jade/18 text-jade"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <Grid2x2 className="h-4 w-4" />
      </button>

      {hasDirections && (
        <button
          type="button"
          onClick={() => saveCurrentAsTechnique(node.id)}
          title="存为技法卡"
          aria-label="存为技法卡"
          className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
        >
          <BookmarkPlus className="h-4 w-4" />
        </button>
      )}
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={`${node.mode === "poster" ? "版式海报" : "纯视觉"}  /  ${count} 个方向`}
      toolbarActions={toolbarActions}
      disableEditDialog
      widthOverride={cardWidth}
      onQuickExtend={() => adoptToEdit(node.id)}
      quickExtendTitle="采用方向进入局部编辑"
    >
      {node.status === "error" && (
        <div role="alert" className="nodrag nopan m-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-ink">
          <p className="leading-relaxed">
            {node.lastRunMeta?.error || "生成没成功，未扣积分。可以重试，或先体验本机混搭。"}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runExplore(node.id)}
              className="rounded-lg bg-accent-bright px-2.5 py-1 text-[11px] font-medium text-[#111110] transition hover:opacity-90"
            >
              重试
            </button>
            <button
              type="button"
              onClick={() => {
                const st = useCanvasStore.getState();
                st.setService("local", st.quality);
                void st.runExplore(node.id);
              }}
              className="rounded-lg border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] text-ink-2 transition hover:text-ink"
            >
              先体验本机混搭
            </button>
          </div>
        </div>
      )}
      {node.branchBase && (
        <p className="px-4 pt-3 text-[11px] text-ink-2">
          本机分支 · 沿用来源版本的图片和文案，调整参数无需调用模型
        </p>
      )}
      {/* STATE B: Running / Generating with Stop button (04.05.04) */}
      {/* Keep the measured card in place during the first panel download. */}
      {loadingPanel && (
        <span role="status" className="absolute right-4 top-1 text-xs text-muted">加载中…</span>
      )}
      <DeferredPanel onClose={() => {
        setConfigOpen(false);
        setFocusedIdx(null);
      }}>
        {node.exploreView === "matrix" ? (
          <div className="p-3.5">
            <VariationMatrixPanel
              node={node}
              upstreamNodes={upstreamNodes}
              isRunning={isRunning}
              onUpdateMatrix={(nextMatrix, toast) =>
                updateNode(node.id, { matrix: nextMatrix }, toast)
              }
              onAdoptCell={(cellId) => {
                adoptMatrixCellToEdit(node.id, cellId);
              }}
              onRunSelectedCloud={(cellIds) => {
                void runMatrixCells(node.id, cellIds);
              }}
              onRetryCell={(cellId) => {
                void retryMatrixCell(node.id, cellId);
              }}
              onCancelRun={() => cancelExplore(node.id)}
            />
          </div>
        ) : isRunning ? (
          (() => {
            const readyCount = streamingImages ? Object.keys(streamingImages).length : 0;
            const pct = readyCount > 0 ? Math.min(96, Math.max(12, Math.round((readyCount / Math.max(1, count)) * 100))) : 0;
            return (
              <div className="p-4">
                <div className="mb-3.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-[14px] font-medium text-ink">
                    <Sparkles className="h-4 w-4 animate-pulse text-ink" />
                    正在探索 {count} 个方向
                    {readyCount > 0 && (
                      <span className="font-mono text-[11.5px] font-normal tabular-nums text-ink-2">
                        {readyCount}/{count}
                      </span>
                    )}
                    {elapsedSec > 0 && (
                      <span className="font-mono text-[11.5px] font-normal tabular-nums text-muted">
                        {elapsedSec}s
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelExplore(node.id)}
                    className="nodrag nopan inline-flex h-8 items-center gap-1.5 rounded-xl border border-line bg-well px-3 text-[12px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <Square className="h-3 w-3" />
                    停止
                  </button>
                </div>

                <div
                  className={`grid gap-3 ${
                    count >= 3 ? "grid-cols-3" : count === 2 ? "grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {Array.from({ length: count }).map((_, i) => {
                    const label = directionLabel(i);
                    const arrivedUrl = streamingImages?.[i];
                    if (arrivedUrl) {
                      return (
                        <div
                          key={i}
                          className="altera-fade-in relative h-[220px] overflow-hidden rounded-2xl border border-line-strong bg-well"
                        >
                          <img
                            src={arrivedUrl}
                            alt={`方向 ${label}`}
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-md">
                            方向 {label} · 已就绪
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={i}
                        className="altera-node-running relative flex h-[220px] flex-col items-center justify-center gap-3.5 overflow-hidden rounded-2xl border border-line bg-well/70 text-muted"
                      >
                        <ShapeFlipLoader variant={i} delayMs={(i % 4) * 260} size="md" />
                        <span className="relative z-10 text-[12px] text-ink-2">
                          正在生成方向 {label}…
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-well">
                  {pct > 0 ? (
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                      style={{ width: `${pct}%` }}
                    />
                  ) : (
                    <div className="altera-progress-indeterminate h-full w-2/5 rounded-full bg-primary" />
                  )}
                </div>
                {node.runMessage && (
                  <p
                    key={node.runMessage}
                    className="altera-fade-in mt-2 text-[11.5px] text-ink-2"
                  >
                    {node.runMessage}
                  </p>
                )}
              </div>
            );
          })()
        ) : showConfigPanel ? (
          <ExploreConfig node={node} onClose={() => setConfigOpen(false)} onRun={startExplore} />
        ) : focusedDir && focusedIdx !== null ? (
          <DirectionDetail node={node} focusedDir={focusedDir} focusedIdx={focusedIdx}
            grayscale={grayscale} setFocusedIdx={setFocusedIdx} />
        ) : (
          /* STATE C: Multi-Direction Comparison Grid (Figma 209:13054) */
          <div className="text-xs">
            {/* Row 1: Upstream Inputs Attribution Bar (WYSIWYG) */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="nodrag nopan flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-2.5"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-[13px] text-muted">输入</span>
                {upstreamNodes.length > 0 ? (
                  upstreamNodes.map((up) => {
                    const UpIcon =
                      up.kind === "brief"
                        ? Type
                        : up.kind === "asset"
                          ? Image
                          : up.kind === "style"
                            ? Images
                            : up.kind === "palette"
                              ? Palette
                              : up.kind === "dna"
                                ? Dna
                                : up.kind === "model3d"
                                  ? Box
                                  : Sparkles;
                    const styleMemberCount =
                      up.kind === "style"
                        ? up.images?.length ||
                          upstreamNodes.filter((u) => u.kind === "asset" && u.groupId === up.id).length
                        : 0;
                    const upLabel =
                      up.kind === "brief"
                        ? up.title || up.text?.slice(0, 8) || "需求"
                        : up.kind === "style"
                          ? `${up.name || "情绪板"} · ${styleMemberCount}`
                          : up.name?.replace(/\.[^.]+$/, "") || up.kind;
                    return (
                      <button
                        key={up.id}
                        type="button"
                        onClick={() => selectNode(up.id)}
                        className="inline-flex h-[28px] max-w-[140px] items-center gap-1.5 rounded-[10px] border border-line bg-surface-2 px-2.5 text-[12px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                      >
                        <UpIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
                        <span className="truncate">{upLabel}</span>
                      </button>
                    );
                  })
                ) : (
                  <span className="text-[12px] text-muted">
                    {briefTitle || "直接探索"}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {selected && (
                  <div className="flex items-center gap-1">
                    {canCrossMix && (
                      <button
                        type="button"
                        onClick={toggleMixBar}
                        aria-pressed={showMixBar}
                        className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-medium transition ${
                          showMixBar
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                        }`}
                      >
                        <GitMerge className="h-3 w-3" />
                        混搭
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMultiSelectMode((v) => !v);
                        if (multiSelectMode) clearSubSelection();
                      }}
                      aria-pressed={multiSelectMode}
                      className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] transition ${
                        multiSelectMode
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                      }`}
                    >
                      多选
                    </button>
                    <CompareButton items={directions} />
                    <button
                      type="button"
                      onClick={() => setGrayscale((v) => !v)}
                      className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] transition ${
                        grayscale
                          ? "border-primary bg-primary font-medium text-primary-foreground"
                          : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      去色
                    </button>
                  </div>
                )}

                {node.stale && node.status !== "error" ? (
                  <button
                    type="button"
                    onClick={() => void runExplore(node.id)}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#ffc478] hover:underline"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    待更新 · 重跑
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    已完成
                  </span>
                )}
              </div>
            </div>

            <div className="px-3.5 pb-3">

            {isManyDirections && (
              <div className="nodrag nopan mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-well/70 px-2.5 py-1.5 text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setOnlySelected(false)}
                    className={`rounded-lg px-2 py-0.5 font-medium transition ${
                      !onlySelected
                        ? "bg-primary text-primary-foreground"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    全部 ({directions.length})
                  </button>
                  <button
                    type="button"
                    disabled={selectedDirections.length === 0}
                    onClick={() => setOnlySelected(true)}
                    className={`rounded-lg px-2 py-0.5 font-medium transition disabled:opacity-40 ${
                      onlySelected
                        ? "bg-fill-selected text-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    仅看已选 ({selectedDirections.length})
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setGalleryView("compact")}
                    className={`rounded-lg px-2 py-0.5 transition ${
                      compactGallery
                        ? "bg-surface-2 font-medium text-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    紧凑画廊
                  </button>
                  <button
                    type="button"
                    onClick={() => setGalleryView("full")}
                    className={`rounded-lg px-2 py-0.5 transition ${
                      !compactGallery
                        ? "bg-surface-2 font-medium text-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    完整卡片
                  </button>
                </div>
              </div>
            )}

            {/* Direction Cards Grid (scrollable inside node when > 8 cards so canvas never stretches) */}
            <div
              className={
                isManyDirections
                  ? "nodrag nowheel max-h-[560px] overflow-y-auto overscroll-contain pr-1"
                  : ""
              }
            >
              <div
                className={`grid items-start gap-2.5 ${
                  useFourCols
                    ? "grid-cols-4"
                    : directions.length >= 3
                      ? "grid-cols-3"
                      : directions.length === 2
                        ? "grid-cols-2"
                        : "grid-cols-1"
                }`}
              >
                {visibleDirections.map(({ dir, i }) => (
                  <DirectionTile
                    key={dir.id}
                    nodeId={node.id}
                    dir={dir}
                    idx={i}
                    compact={compactGallery}
                    isSelected={selectedDirections.some(
                      (d) => d.nodeId === node.id && d.directionId === dir.id,
                    )}
                    isBorrow={sameDirection(crossMix.color, node.id, dir)}
                    isKeep={sameDirection(crossMix.layout, node.id, dir)}
                    grayscale={grayscale}
                    multiSelectMode={multiSelectMode}
                    onSelectDirection={(dirId, multi) => selectDirectionTarget(node.id, dirId, multi)}
                    onFocusDetail={(idx) => {
                      const target = directions[idx];
                      if (target) selectDirectionTarget(node.id, target.id, false);
                      switchPanel(() => setFocusedIdx(idx));
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Inline Slot-Based Cross-Branch Remix Bar */}
            {showMixBar && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="nodrag nopan mt-3 rounded-2xl border border-line-strong bg-surface/95 p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#b2f2ed]">
                    <GitMerge className="h-3.5 w-3.5 text-ink" />
                    槽位混搭 · 保留一版构图骨架，借用另一版配色方案
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMixBarOpen(false);
                      clearCrossMix();
                    }}
                    title="收起混搭条"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {/* Layout Skeleton Slot */}
                  <div className="rounded-xl border border-line bg-surface/80 p-2">
                    <div className="mb-1.5 text-[10.5px] font-medium text-ink-2">
                      构图骨架（留版式与锁定文案）
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {editableDirections.map(({ dir, idx }) => {
                        const active = sameDirection(crossMix.layout, node.id, dir);
                        return (
                          <button
                            key={dir.id}
                            type="button"
                            onClick={() => setMixSelection(node.id, "keep", idx)}
                            className={`inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-medium transition ${
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
                            }`}
                          >
                            <span>{dir.label}</span>
                            <span className="max-w-[68px] truncate text-[10px] opacity-80">
                              {dir.concept}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Color Palette Slot */}
                  <div className="rounded-xl border border-line bg-surface/80 p-2">
                    <div className="mb-1.5 text-[10.5px] font-medium text-ink-2">
                      配色方案（借主题色与对比关系）
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {directions.map((dir, idx) => {
                        const active = sameDirection(crossMix.color, node.id, dir);
                        const swatches = dir.artwork.colors?.length
                          ? dir.artwork.colors.slice(0, 3)
                          : [dir.artwork.bg, dir.artwork.accent, dir.artwork.fg];
                        return (
                          <button
                            key={dir.id}
                            type="button"
                            onClick={() => setMixSelection(node.id, "borrow", idx)}
                            className={`inline-flex h-6 items-center gap-1.5 rounded-lg border px-2 text-[10.5px] font-medium transition ${
                              active
                                ? "border-accent-bright/70 bg-accent/20 text-accent-bright"
                                : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
                            }`}
                          >
                            <span className="inline-flex items-center -space-x-0.5">
                              {swatches.map((hex, si) => (
                                <span
                                  key={`${hex}-${si}`}
                                  className="h-2.5 w-2.5 rounded-full border border-black/40"
                                  style={{ background: hex }}
                                />
                              ))}
                            </span>
                            <span>{dir.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
                  <span className="text-[11px] text-ink-2">
                    {crossMix.layout && crossMix.color ? (
                      crossMix.layout.nodeId === crossMix.color.nodeId &&
                      crossMix.layout.directionId === crossMix.color.directionId ? (
                        <>当前构图与配色同为 {crossMix.layout.label}，可切换另一方向体验跨稿混搭</>
                      ) : (
                        <>
                          保留 <b className="text-ink">{crossMix.layout.label}（{crossMix.layout.concept}）</b>
                          构图，替换为{" "}
                          <b className="text-ink">{crossMix.color.label}（{crossMix.color.concept}）</b>
                          配色
                        </>
                      )
                    ) : (
                      "请分别为构图与配色选择一个来源方向"
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={!crossMix.layout || !crossMix.color}
                    onClick={() => {
                      composeCrossBranchMix();
                      setMixBarOpen(false);
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-xl bg-primary px-3 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-45"
                  >
                    <Sparkles className="h-3 w-3" />
                    生成混搭稿
                  </button>
                </div>
              </div>
            )}

            <VersionList node={node} />
            </div>

            {/* Row 3: Figma Inline Prompt + Settings Footer (209:13129 - 209:13161) */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="nodrag nopan border-t border-line px-4 pt-3 pb-3.5"
            >
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={() => {
                  if (noteDraft !== (node.note ?? "")) updateNode(node.id, { note: noteDraft });
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (noteDraft !== (node.note ?? "")) updateNode(node.id, { note: noteDraft });
                    startExplore();
                  }
                }}
                placeholder="输入补充探索要求（如「保留月亮与山脊，尝试三种不同的海报版式」）…"
                className="w-full bg-transparent text-[13px] leading-[21px] text-ink placeholder:text-muted/65 focus:outline-none"
              />

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => switchPanel(() => setConfigOpen(true))}
                    className="inline-flex h-[32px] items-center gap-1.5 rounded-[10px] bg-surface-2 px-2.5 text-[12px] font-medium text-ink transition hover:bg-fill-hover"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-ink-2" />
                    {currentDimLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPanel(() => setConfigOpen(true))}
                    className="inline-flex h-[32px] items-center gap-1.5 rounded-[10px] bg-surface-2 px-2.5 text-[12px] font-medium text-ink transition hover:bg-fill-hover"
                  >
                    <RectangleHorizontal className="h-3.5 w-3.5 text-ink-2" />
                    {node.ratio || "自适应"}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPanel(() => setConfigOpen(true))}
                    className="inline-flex h-[32px] items-center gap-1.5 rounded-[10px] bg-surface-2 px-2.5 text-[12px] font-medium text-ink transition hover:bg-fill-hover"
                  >
                    <Layers className="h-3.5 w-3.5 text-ink-2" />
                    {count} 个方向
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPanel(() => setConfigOpen(true))}
                    title="更多探索设置"
                    aria-label="更多探索设置"
                    className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-2 transition hover:bg-surface-2 hover:text-ink"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="text-[12.5px] text-ink-2 transition hover:text-ink"
                  >
                    {aiEnabled ? `预计 ${count} 积分` : "本机预览 · 切换云端"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (noteDraft !== (node.note ?? "")) updateNode(node.id, { note: noteDraft });
                      startExplore();
                    }}
                    className="inline-flex h-[32px] items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowUp className="h-3.5 w-3.5" />
                    )}
                    {isBusy ? "探索中…" : "再次探索"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DeferredPanel>
    </NodeFrame>
  );
});

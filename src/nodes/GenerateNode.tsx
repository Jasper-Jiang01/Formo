import { ArtworkTools } from "./ArtworkTools.tsx";
import { collectBreedParents } from "@core/breedEngine.ts";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  Check,
  CircleCheck,
  Dices,
  Layers,
  Loader2,
  RectangleHorizontal,
  RefreshCw,
  Sparkles,
  Square,
  SquarePen,
} from "lucide-react";
import { lazy, memo, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { explorationBrief } from "@core/briefFacts.ts";
import { directionLabel } from "@core/explorationSettings.ts";
import { hasUpstreamContent } from "@core/nodeRegistry.ts";
import { entryCopy, inputs } from "@core/graph.ts";
import { BORROW_DIMENSION_META, DNA_DIMENSION_META } from "@core/types.ts";
import { boardItems } from "@core/references.ts";
import { useExplorePreview } from "./useExplorePreview.ts";
import { canvasRequest } from "@/store/explorationPipeline.ts";
import { MAX_DIRECTIONS } from "@core/subscriptions.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { inputConflict, createInputSelector, inferExploreMode, primaryInputs } from "@/store/graphHelpers.ts";
import { ShapeFlipLoader } from "@/components/ui/ShapeFlipLoader.tsx";
import { continueCreativeTask } from "@/store/creativeRuntime.ts";
import { DirectionTile } from "./DirectionTile.tsx";

import { createDefaultMatrix } from "@core/variationMatrix.ts";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";

const ExploreConfig = lazy(() => import("./ExploreConfig.tsx"));
const VariationMatrixPanel = lazy(() => import("@/components/nodes/VariationMatrixPanel.tsx")
  .then((m) => ({ default: m.VariationMatrixPanel })));

const RATIO_OPTIONS = [
  { id: "", label: "自适应" },
  { id: "3:4", label: "3:4" },
  { id: "4:5", label: "4:5" },
  { id: "1:1", label: "1:1" },
  { id: "16:9", label: "16:9" },
  { id: "9:16", label: "9:16" },
];

const COUNT_OPTIONS = [1, 2, 3, 4, 6, 9];

export const GenerateNode = memo(function GenerateNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const desktop = useDesktopCanvas();
  const streamingImages = useCanvasStore((s) => s.streamingImages[node.id]);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const runExplore = useCanvasStore((s) => s.runExplore);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const selectDirectionTarget = useCanvasStore((s) => s.selectDirectionTarget);
  const selectedDirections = useCanvasStore(useShallow((s) =>
    s.selectedDirections.filter((d) => d.nodeId === node.id)));
  const [configOpen, setConfigOpen] = useState(false);
  const matrixMode = node.exploreView === "matrix";
  const breedMode = !matrixMode && node.exploreDimension === "breed";
  const mode = matrixMode ? "matrix" : breedMode ? "breed" : "normal";
  const [ratioOpen, setRatioOpen] = useState(false);
  const [countOpen, setCountOpen] = useState(false);
  const [customCountDraft, setCustomCountDraft] = useState("");
  const [galleryView, setGalleryView] = useState<"auto" | "compact" | "full">("auto");
  const [onlySelected, setOnlySelected] = useState(false);
  const [starting, setStarting] = useState(false);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const aiEnabled = aiConfig.enabled;
  const maxDirections = Math.min(
    aiConfig.platform?.tier?.maxDirections ?? MAX_DIRECTIONS,
    aiEnabled ? 12 : MAX_DIRECTIONS,
  );

  const directions = node.directions || [];
  const creativeTask = useCanvasStore((s) => s.creativeTask?.genId === node.id ? s.creativeTask : undefined);
  const selectedIndex = selectedDirections.length === 1
    ? directions.findIndex(d => d.id === selectedDirections[0]?.directionId) : -1;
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
    if (isBusy || conflict || missingInput) return;
    setRatioOpen(false);
    setCountOpen(false);
    setStarting(true);
    void runExplore(node.id, "start").finally(() => setStarting(false));
  };
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (directions.length <= 8 && onlySelected) setOnlySelected(false);
  }, [directions.length, onlySelected]);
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
  const count = Math.min(node.directionCount || directions.length || 3, maxDirections);
  const inputSelector = useMemo(() => createInputSelector(node.id), [node.id]);
  const upstream = useCanvasStore(useShallow((s) => inputSelector(s)));
  const briefNode = upstream.find((n) => n.kind === "brief");
  const effectiveMode = inferExploreMode(explorationBrief(briefNode), node);
  const isVisualMode = effectiveMode === "visual";
  const incoming = useCanvasStore(useShallow((s) => s.edges.filter((e) => e.to === node.id)));
  const sources = useCanvasStore(useShallow((s) => incoming.map((edge) => s.nodes.find((n) => n.id === edge.from))));
  const setImageRole = useCanvasStore((s) => s.setExploreImageRole);
  const primary = primaryInputs(upstream, node.upstreamDirectionLabel);
  const conflict = primary.length > 1 && !breedMode;
  const canCompareSources = useMemo(() => breedMode || !desktop ||
    collectBreedParents(upstream, node.breedConfig, node.upstreamDirectionLabel).ready,
    [desktop, breedMode, upstream, node.breedConfig, node.upstreamDirectionLabel]);
  const parent = upstream.find((n) => n.kind === "generate");
  const preview = useExplorePreview(node);
  // A nonempty edit instruction without a source needs the specific validation
  // message from runExplore. Only disable the action for a genuinely empty graph.
  const emptyAsset = sources.some((src) => src?.kind === "asset" && !src.disabled && !src.image);
  const missingInput = (breedMode && !preview?.breed) || desktop && !preview && !conflict && !node.branchBase && !hasDirections
    && (emptyAsset || (!node.note?.trim() && !hasUpstreamContent(upstream)));
  const mainImage = preview?.img;
  const hasMainImage = Boolean(mainImage);
  const quoteFor = (n: number) => {
    if (!aiEnabled || !preview) return null;
    try {
      return canvasRequest(aiConfig, preview.photos, preview.isVisual, mainImage, node.frameMode === "extend", n, {
        posterHero: !preview.isVisual && !hasMainImage,
        style: preview.styleCache,
      });
    } catch {
      return null;
    }
  };
  const estimate = quoteFor(count);
  const estimatedCredits = aiEnabled ? estimate?.cost ?? null : 0;
  const hasWideDirections =
    hasDirections &&
    directions.some(
      (d) =>
        d.artwork.ratio === "16:9" ||
        (d.artwork.nativeSize && d.artwork.nativeSize[0] > d.artwork.nativeSize[1] * 1.2),
    );
  const useFourCols = directions.length === 4 || directions.length >= 7;
  const adaptedWidth = hasDirections
    ? useFourCols
      ? Math.max(node.width, hasWideDirections ? 920 : 820)
      : hasWideDirections
        ? Math.max(node.width, 780)
        : undefined
    : undefined;

  const cardWidth = adaptedWidth ?? Math.max(node.width, EXPLORATION_CARD_WIDTH);

  const chooseMode = (next: "normal" | "breed" | "matrix") => {
    if (isBusy || node.branchBase || mode === next) return;
    setConfigOpen(false);
    if (next === "matrix") {
      updateNode(node.id, {
        exploreView: "matrix",
        matrix: node.matrix ?? createDefaultMatrix(isVisualMode ? "product_scene" : "poster_layout"),
      });
    } else {
      updateNode(node.id, {
        exploreView: "normal",
        exploreDimension: next === "breed" ? "breed" : node.exploreDimension === "breed" ? "smart" : node.exploreDimension,
      });
    }
  };
  const create = useCanvasStore((s) => s.createFromSources);
  const current = selectedIndex >= 0 ? directions[selectedIndex] : directions.find((d) => !d.error);
  const variantSource = hasDirections ? node : sources.find((source, i) =>
    source && source.kind !== "generate" && !incoming[i]?.dimension && source.id === preview?.main?.id && inputs.mutation.includes(source.kind));
  const canVary = selectedDirections.length <= 1 && variantSource && !variantSource.disabled && !variantSource.stale &&
    (hasDirections ? current && !current.error : !conflict && Boolean(mainImage));
  const matrixError = matrixMode && inputConflict(upstream, node.upstreamDirectionLabel);
  const toolbarActions = !matrixMode && (
    <>
      {hasDirections && (!desktop || selectedDirections.length <= 1) && (
        <button
          type="button"
          disabled={isBusy || node.stale}
          onClick={() => useCanvasStore.getState().createEditCopy(node.id)}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
        >
          <SquarePen className="h-4 w-4" />
          编辑副本
        </button>
      )}
      {hasDirections && selectedDirections.length <= 1 && <ArtworkTools node={node} image={!!current?.artwork.image} />}
      {hasDirections && (!desktop || node.branchBase) && (
        <button type="button" disabled={isBusy || node.stale}
          title="用选中方向试三种变化，可在节点内切换原稿"
          onClick={() => desktop ? create("mutation", [node.id]) : useCanvasStore.getState().addNodeConnected(node.id,"mutation",node.x+cardWidth+72,node.y)}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 font-medium text-ink transition hover:bg-fill-hover disabled:opacity-40">
          <Dices className="h-4 w-4"/>{desktop ? "生成变体" : "灵感突变"}
        </button>
      )}

      <button
        type="button"
        disabled={isBusy || conflict || missingInput}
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
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={matrixMode ? "变量矩阵" : `${count} 个方向`}
      headerRight={
        hasDirections && !isRunning && !node.stale && !matrixMode ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-node-ok-bg px-2.5 py-1 text-[11.5px] font-medium text-node-ok-fg">
            <CircleCheck className="h-3.5 w-3.5 shrink-0" />
            已生成
          </span>
        ) : undefined
      }
      toolbarActions={toolbarActions}
      disableEditDialog
      widthOverride={cardWidth}
      onQuickExtend={matrixMode ? undefined : () => adoptToEdit(node.id)}
      quickExtendTitle="采用方向进入局部编辑"
    >
      {!node.branchBase && (
        <div role="group" aria-label="探索方式" className="nodrag nopan flex items-center gap-1 px-3.5 pt-1 text-xs">
          {([["normal", "普通探索"], ["breed", desktop ? "融合对比" : "双源融合"], ["matrix", "变量矩阵"]] as const).filter(([key]) => key !== "breed" || canCompareSources).map(([key, label]) => (
            <button key={key} title={key === "breed" && desktop ? "双源融合 · 比较不同比例的多个方案" : undefined} type="button" disabled={isBusy} aria-pressed={mode === key}
              onClick={() => chooseMode(key)}
              className="rounded-full px-3 py-1.5 text-node-ink-2 transition hover:bg-node-chip hover:text-node-ink aria-pressed:bg-node-chip aria-pressed:font-medium aria-pressed:text-node-ink disabled:opacity-60">
              {label}
            </button>
          ))}
          {desktop && canVary && !matrixMode && (
            <button type="button" disabled={isBusy}
              title={hasDirections ? "从当前方向创建变体分支，保留探索结果" : "从本次探索的主图试出三种变化"}
              onClick={() => create("mutation", [variantSource.id])}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-node-chip px-3 py-1.5 text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink">
              <Dices size={14}/>生成变体
            </button>
          )}
          {mode === "normal" && <button type="button" disabled={isBusy} aria-expanded={configOpen}
            className={`rounded-full px-2.5 py-1.5 text-node-ink-2 transition hover:bg-node-chip hover:text-node-ink ${desktop && canVary ? "" : "ml-auto"}`}
            onClick={() => setConfigOpen(!configOpen)}>{configOpen ? "收起设置" : "探索设置"}</button>}
        </div>
      )}
      {incoming.length > 0 && (
        <div className="nodrag nopan flex flex-wrap items-center gap-1.5 px-3.5 pt-2.5 text-[11px] text-node-ink-2" aria-label="探索输入">
          <span className="text-node-ink-2/70">输入</span>
          {incoming.map((edge, index) => {
            const src = sources[index];
            if (!src) return null;
            const sourceLabel = breedMode && preview?.breed
              ? preview.breed.parentA.nodeId === src.id ? "A · " : preview.breed.parentB.nodeId === src.id ? "B · "
                : ["asset", "style", "model3d", "edit", "generate", "mix", "mutation", "material"].includes(src.kind)
                  && !edge.dimension ? "未选用 · " : ""
              : "";
            const name = src.inspiration ? (desktop ? "随机灵感" : "灵感随机") : desktop && src.kind === "brief"
              ? src.title || (src.text?.trim() ? "设计需求" : "待填写需求")
              : src.kind === "style" && (!src.name || src.name === "新参考" || src.name === "新情绪板")
              ? src.imageSettings?.[0]?.name || "参考 #" + src.id
              : src.name || src.title || entryCopy(src.kind, desktop).label + " #" + src.id;
            const photo = src.kind === "style" && !edge.dimension ? boardItems(src)[0] : undefined;
            const borrowed = photo?.dimensions?.map((dim) => BORROW_DIMENSION_META[dim].short).join("、");
            const adjustable = !breedMode && src.kind === "asset" && src.role !== "Logo" && !edge.dimension && !node.branchBase;
            const isMain = primary.some((n) => n.id === src.id) || preview?.main?.id === src.id;
            return (
              <span key={edge.from + "-" + (edge.dimension ?? "all")} title={borrowed ? name + " · " + borrowed : name}
                className="inline-flex min-w-0 items-center gap-1 rounded-full bg-node-chip px-2.5 py-1">
                <span className="max-w-36 truncate">{sourceLabel}{name}</span>
                {adjustable && (
                  <select aria-label={name + " 在此探索中的用途"} title="只影响这次探索"
                    className="nodrag nopan cursor-pointer bg-transparent p-0 text-[11px] leading-none text-node-accent"
                    disabled={isBusy || src.disabled}
                    value={edge.imageRole ?? (isMain || src.role === "作为主图" || src.role === "已有原稿" ? "main" : "reference")}
                    onChange={(e) => setImageRole(src.id, node.id, e.target.value === "main" ? "main" : "reference")}>
                    <option value="main">主图</option>
                    <option value="reference">参考</option>
                  </select>
                )}
                {photo && " · " + (borrowed || "未选维度")}
                {edge.dimension && " · " + DNA_DIMENSION_META[edge.dimension].label}
                {src.disabled ? " · 暂停" : src.stale ? " · 待更新" : ""}
              </span>
            );
          })}
          {conflict && (
            <span role="alert" className="w-full text-amber-500">
              只保留一张主图。请将其他图片改为参考，或断开多余连线。
            </span>
          )}
          {parent?.directions?.length ? (
            <select aria-label="上游探索方向" disabled={isBusy} className="rounded-md bg-well px-2 py-1"
              value={node.upstreamDirectionLabel ?? parent.directions[0]?.label}
              onChange={(event) => updateNode(node.id, { upstreamDirectionLabel: event.target.value })}>
              {parent.directions.map((dir) => (
                <option key={dir.id} value={dir.label} disabled={!!dir.error}>方向 {dir.label}</option>
              ))}
            </select>
          ) : null}
        </div>
      )}
      {matrixMode ? (
        <div className="nodrag nopan p-4">
          {matrixError ? <p className="text-xs text-amber-500">{matrixError}</p> : (
            <DeferredPanel onClose={() => chooseMode("normal")}>
              <VariationMatrixPanel node={node} upstreamNodes={upstream} isRunning={isBusy}
                onUpdateMatrix={(matrix, message) => updateNode(node.id, { matrix }, message)}
                onAdoptCell={(cellId) => useCanvasStore.getState().adoptMatrixCellToEdit(node.id, cellId)}
                onRunSelectedCloud={(ids) => void useCanvasStore.getState().runMatrixCells(node.id, ids)}
                onRetryCell={(cellId) => void useCanvasStore.getState().retryMatrixCell(node.id, cellId)}
                onCancelRun={() => cancelExplore(node.id)} />
            </DeferredPanel>
          )}
        </div>
      ) : <>
      {!isBusy && (breedMode || configOpen) && (
        <DeferredPanel onClose={() => { setConfigOpen(false); chooseMode("normal"); }}>
          <ExploreConfig node={node} compact={breedMode} disabled={conflict || missingInput} onClose={() => setConfigOpen(false)}
            onRun={() => { setConfigOpen(false); startExplore(); }} />
        </DeferredPanel>
      )}
      {(!configOpen || breedMode || isBusy) && <>
      {creativeTask && !creativeTask.outputId && !creativeTask.editing &&
        !node.stale && !isBusy && selectedIndex >= 0 && !directions[selectedIndex]?.error && (
          <button
            type="button"
            className="nodrag nopan mx-3 mt-2 rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground"
            onClick={() => {
              try {
                continueCreativeTask({ ...creativeTask, sourceId: node.id }, selectedIndex);
              } catch (error) {
                useCanvasStore.getState().showToast(error instanceof Error ? error.message : "所选方向已变化");
              }
            }}
          >
            用方向 {directions[selectedIndex]?.label} 继续{creativeTask.scene ? "制作样机" : "编辑"}
          </button>
        )}
      {hasDirections && node.stale && !isRunning && (
        <div role="status" className="mx-4 mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-600">
          旧融合图 · 输入已变化，下面仍是上次生成的方向
        </div>
      )}
      {!node.stale && node.status === "ready" && node.lastRunMeta?.error && (
        <div role="alert" className="mx-4 mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-ink">
          {node.lastRunMeta.error}
        </div>
      )}
      {node.status === "error" && (
        <div role="alert" className="nodrag nopan m-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-ink">
          <p className="leading-relaxed">
            {node.lastRunMeta?.error || "生成没成功，未扣积分。请检查输入后重试。"}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy || conflict || missingInput}
              onClick={startExplore}
              className="rounded-lg bg-accent-bright px-2.5 py-1 text-[11px] font-medium text-[#111110] transition hover:opacity-90"
            >
              重试
            </button>
            {aiEnabled && (!isVisualMode || (hasMainImage && node.frameMode !== "extend")) && (
              <button
                type="button"
                onClick={() => void runExplore(node.id, "local-preview")}
                className="rounded-lg border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] text-ink-2 transition hover:text-ink"
              >
                先体验本机混搭
              </button>
            )}
          </div>
        </div>
      )}
      {node.branchBase && (
        <p className="px-4 pt-3 text-[11px] text-ink-2">
          本机分支 · 沿用来源版本的图片和文案，调整参数无需调用模型
        </p>
      )}
      {/* STATE B: Running / Generating with Stop button (04.05.04) */}
      {isRunning ? (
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
        ) : (
          /* STATE C: Minimal Direction Grid or Empty Prompt + Compact Controls */
          <div className="text-xs">
            {hasDirections ? (
              <div className="px-3.5 pt-3.5 pb-3">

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
                    grayscale={false}
                    multiSelectMode={false}
                    onSelectDirection={(dirId, multi) => selectDirectionTarget(node.id, dirId, multi)}
                    onFocusDetail={(idx) => {
                      adoptToEdit(node.id, idx);
                    }}
                  />
                ))}
              </div>
            </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <Sparkles className="mb-2.5 h-5 w-5 text-muted" />
                <p className="text-[12.5px] font-medium text-ink-2">
                  {!desktop ? "连接主图、参考或关键词后点击开始探索"
                    : conflict ? "请先确认哪张图片作为主图"
                    : !hasMainImage && emptyAsset
                    ? (preview ? "可按现有风格探索，也可先上传主图" : "请在主图节点上传图片")
                    : missingInput ? (briefNode ? "填写设计需求，或连接一张主图" : "从主图或需求节点的右侧圆点拖线到这里")
                    : !preview ? "请检查当前输入，编辑图片时需要连接主图"
                    : preview.isVisual ? "输入已就绪，可探索不同视觉效果"
                    : "输入已就绪，可探索不同排版方向"}
                </p>
              </div>
            )}

            {desktop && hasDirections && !node.stale && <div className="canvas-directions-hint">
              <span>{node.lastRunMeta?.engine === "local" ? (isVisualMode ? "本机预览" : "本地排版") : node.lastRunMeta?.engine === "ai" ? "AI 生成" : "方向对比"}</span>
              {selectedDirections.length > 1 ? "已选 " + selectedDirections.length + " 稿"
                : selectedDirections.length === 1 ? "按住 Shift 再选一稿，可对比或混搭"
                  : (isVisualMode ? "单击选稿，双击编辑副本" : "选中一稿，借用配色或版式")}
            </div>}

            {estimate?.imageNotice && (
              <p className="mx-4 mb-2 text-xs text-ink-2">{estimate.imageNotice}</p>
            )}
            {/* 墨岩 Recessed Action Dock: Ratio + Direction Count + Credits + Explore */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="nodrag nopan border-t border-node-border/75 px-3 pb-3 pt-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-node-dock p-2">
                <div className="flex items-center gap-2">
                  <Popover.Root open={ratioOpen} onOpenChange={setRatioOpen}>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        aria-label="选择图片比例"
                        className="inline-flex h-[36px] items-center gap-1.5 rounded-[13px] bg-node-btn px-3 text-[12px] font-medium text-node-ink transition hover:bg-node-btn-hover"
                      >
                        <RectangleHorizontal className="h-3.5 w-3.5 text-node-ink-2" />
                        {node.ratio || "自适应"}
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        side="top"
                        align="start"
                        sideOffset={8}
                        className="altera-glass nodrag nopan z-50 w-36 rounded-xl border border-line-strong p-1 text-xs shadow-2xl"
                      >
                        {RATIO_OPTIONS.map((r) => {
                          const active = (node.ratio || "") === r.id;
                          return (
                            <button
                              key={r.label}
                              type="button"
                              onClick={() => {
                                updateNode(node.id, { ratio: r.id || undefined });
                                setRatioOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                                active
                                  ? "bg-fill-selected font-medium text-ink"
                                  : "text-ink-2 hover:bg-fill-hover hover:text-ink"
                              }`}
                            >
                              <span>{r.label}</span>
                              {active && <Check className="h-3.5 w-3.5 text-ink" />}
                            </button>
                          );
                        })}
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>

                  <Popover.Root
                    open={countOpen}
                    onOpenChange={(open) => {
                      setCountOpen(open);
                      if (open) setCustomCountDraft(String(count));
                    }}
                  >
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        aria-label="选择发散数量"
                        className="inline-flex h-[36px] items-center gap-1.5 rounded-[13px] bg-node-btn px-3 text-[12px] font-medium text-node-ink transition hover:bg-node-btn-hover"
                      >
                        <Layers className="h-3.5 w-3.5 text-node-ink-2" />
                        {count} 个方向
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        side="top"
                        align="start"
                        sideOffset={8}
                        className="altera-glass nodrag nopan z-50 w-44 rounded-xl border border-line-strong p-1.5 text-xs shadow-2xl"
                      >
                        <div className="space-y-0.5">
                          {COUNT_OPTIONS.filter((n) => n <= maxDirections).map((n) => {
                            const active = count === n;
                            const est = aiEnabled ? quoteFor(n)?.cost ?? null : 0;
                            return (
                              <button
                                key={n}
                                type="button"
                                onClick={() => {
                                  updateNode(node.id, { directionCount: n });
                                  setCountOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                                  active
                                    ? "bg-fill-selected font-medium text-ink"
                                    : "text-ink-2 hover:bg-fill-hover hover:text-ink"
                                }`}
                              >
                                <span>{n} 个方向</span>
                                <span className="flex items-center gap-1.5">
                                  {est !== null && (
                                    <span className="text-[11px] tabular-nums text-muted">
                                      {est === 0 ? "0 积分" : `${est} 积分`}
                                    </span>
                                  )}
                                  {active && <Check className="h-3.5 w-3.5 text-ink" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const parsed = Math.round(Number(customCountDraft));
                            if (!Number.isFinite(parsed) || parsed < 1) return;
                            const clamped = Math.max(1, Math.min(maxDirections, parsed));
                            updateNode(node.id, { directionCount: clamped });
                            setCountOpen(false);
                          }}
                          className="mt-1.5 flex items-center gap-1.5 border-t border-line pt-1.5"
                        >
                          <input
                            type="number"
                            min={1}
                            max={maxDirections}
                            value={customCountDraft}
                            onChange={(e) => setCustomCountDraft(e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                            placeholder={`1-${maxDirections}`}
                            aria-label="自定义发散数量"
                            className="h-7 w-full min-w-0 rounded-lg border border-line bg-well px-2 text-xs text-ink outline-none transition focus:border-line-strong"
                          />
                          <button
                            type="submit"
                            className="h-7 shrink-0 rounded-lg bg-primary px-2.5 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
                          >
                            确定
                          </button>
                        </form>
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    title={estimate?.label || "积分与生成设置"}
                    className="text-[12.5px] tabular-nums text-ink-2 transition hover:text-ink"
                  >
                    {estimatedCredits === null
                      ? "暂无报价"
                      : estimatedCredits === 0
                        ? "0 积分 · 本地"
                        : `预计 ${estimatedCredits} 积分`}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || conflict || missingInput}
                    onClick={() => startExplore()}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
                      e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
                    }}
                    className="altera-explore-cta inline-flex h-[40px] shrink-0 items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] bg-primary px-5 text-[13px] font-semibold tracking-[0.01em] text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>探索中…</span>
                      </>
                    ) : (
                      <>
                        <span className="altera-fan-stage" aria-hidden="true">
                          <span className="altera-fan-card altera-fan-card-left" />
                          <span className="altera-fan-card altera-fan-card-right" />
                          <span className="altera-fan-card altera-fan-card-mid flex flex-col items-center justify-center gap-[1.5px]">
                            <span className="h-[1.5px] w-[5px] rounded-full bg-current" />
                            <span className="h-[1.5px] w-[3.5px] rounded-full bg-current opacity-65" />
                          </span>
                        </span>
                        <span className="altera-explore-label">{hasDirections && node.stale ? "按新配置重新融合" : "开始探索"}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </>}
      </>}
    </NodeFrame>
  );
});

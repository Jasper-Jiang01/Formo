import {
  AlertTriangle,
  BookmarkPlus,
  Eye,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";
import { lazy, memo, useEffect, useMemo, useState, useTransition } from "react";
import { useShallow } from "zustand/react/shallow";
import { CompareButton } from "@/components/chrome/CanvasPanels.tsx";
import { VersionList } from "@/components/nodes/VersionList.tsx";
import { sameDirection } from "@core/directions.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { createInputSelector } from "@/store/graphHelpers.ts";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import { DirectionTile } from "./DirectionTile.tsx";
import { EXPLORE_DIMENSIONS } from "./exploreOptions.ts";

const ExploreConfig = lazy(() => import("./ExploreConfig.tsx"));
const DirectionDetail = lazy(() => import("./DirectionDetail.tsx"));

export const GenerateNode = memo(function GenerateNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const crossMix = useCanvasStore((s) => s.crossMix);
  const runExplore = useCanvasStore((s) => s.runExplore);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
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

  const directions = node.directions || [];
  const hasDirections = directions.length > 0;
  const startExplore = () => {
    setConfigOpen(false);
    setFocusedIdx(null);
    void runExplore(node.id);
  };
  const isRunning = node.status === "running";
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
  const briefTitle = useCanvasStore((s) => inputs(s).find((n) => n.kind === "brief")?.title);
  const focusedDir =
    focusedIdx !== null && directions[focusedIdx] ? directions[focusedIdx]! : null;
  const hasWideDirections =
    hasDirections &&
    directions.some(
      (d) =>
        d.artwork.ratio === "16:9" ||
        (d.artwork.nativeSize && d.artwork.nativeSize[0] > d.artwork.nativeSize[1] * 1.2),
    );
  const adaptedWidth =
    hasDirections && !focusedDir && !showConfigPanel && hasWideDirections
      ? Math.max(node.width, 780)
      : undefined;

  const toolbarActions = (
    <>
      <button
        type="button"
        disabled={isRunning}
        onClick={startExplore}
        className="inline-flex items-center gap-1 rounded-xl bg-primary px-2.5 py-1 text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {isRunning ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        {isRunning ? "探索中…" : "重新探索"}
      </button>

      {hasDirections && (
        <button
          type="button"
          onClick={() => switchPanel(() => {
            setFocusedIdx(null);
            setConfigOpen((v) => !v);
          })}
          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 transition ${
            configOpen
              ? "bg-[#8b74ff]/20 text-[#c4b5fd]"
              : "text-ink-2 hover:bg-fill-hover hover:text-ink"
          }`}
        >
          <SlidersHorizontal className="h-3 w-3" />
          调整探索
        </button>
      )}

      {hasDirections && (
        <button
          type="button"
          onClick={() => saveCurrentAsTechnique(node.id)}
          className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <BookmarkPlus className="h-3 w-3" />
          存为技法卡
        </button>
      )}
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={`${currentDimLabel} · ${count} 个方向`}
      toolbarActions={toolbarActions}
      disableEditDialog
      widthOverride={adaptedWidth}
      onQuickExtend={() => adoptToEdit(node.id)}
      quickExtendTitle="采用方向进入局部编辑"
    >
      {node.status === "error" && (
        <div role="alert" className="nodrag nopan m-3 rounded-xl border border-amber-500/30 p-3 text-xs text-ink">
          <p>{node.lastRunMeta?.error || "本次探索未完成"}{hasDirections && " · 已保留上次结果"}</p>
          <button type="button" onClick={() => void runExplore(node.id)}
            className="mt-2 text-accent-bright underline">重试探索</button>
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
        {isRunning ? (
          <div className="p-4">
            <div className="mb-3.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[14px] font-medium text-ink">
                <Sparkles className="h-4 w-4 animate-pulse text-[#a594ff]" />
                正在探索 {count} 个方向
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
              {Array.from({ length: count }).map((_, i) => (
                <div
                  key={i}
                  className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-well/70 text-muted"
                >
                  <Sparkles className="h-5 w-5 animate-pulse text-[#a594ff]" />
                  <span className="text-[12px]">正在生成方向 {"ABCD"[i]}…</span>
                </div>
              ))}
            </div>

            <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-well">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-[#8b74ff]" />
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
        ) : showConfigPanel ? (
          <ExploreConfig node={node} onClose={() => setConfigOpen(false)} onRun={startExplore} />
        ) : focusedDir && focusedIdx !== null ? (
          <DirectionDetail node={node} focusedDir={focusedDir} focusedIdx={focusedIdx}
            grayscale={grayscale} setFocusedIdx={setFocusedIdx} />
        ) : (
          /* STATE C: Multi-Direction Comparison Grid (04.05.05) */
          <div className="p-3.5 text-xs">
            {/* Compact Top Summary & Controls */}
            <div className="nodrag nopan mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <Sparkles className="h-3.5 w-3.5 text-[#a594ff]" />
                  本次方向
                </span>
                <span className="truncate text-[11.5px] text-muted">
                  {briefTitle || node.note?.slice(0, 12) || "当前探索"} / {directions.length} 个方向
                </span>
                <button
                  type="button"
                  onClick={() => switchPanel(() => setConfigOpen(true))}
                  className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-well px-2 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  调整探索
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMultiSelectMode((v) => !v);
                    if (multiSelectMode) clearSubSelection();
                  }}
                  aria-pressed={multiSelectMode}
                  className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[10.5px] transition ${
                    multiSelectMode
                      ? "border-[#31d1e9]/70 bg-[#172e30] text-[#b2f2ed]"
                      : "border-line bg-well text-muted hover:text-ink"
                  }`}
                >
                  多选方向
                </button>
                <CompareButton items={directions} />
                <button
                  type="button"
                  onClick={() => setGrayscale((v) => !v)}
                  className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[10.5px] transition ${
                    grayscale
                      ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                      : "border-line bg-well text-muted hover:text-ink"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  去色比较
                </button>
              </div>
            </div>

            {node.stale && node.status !== "error" && (
              <div className="nodrag nopan mb-2.5 flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  输入或设置已变化，当前展示上一轮结果
                </span>
                <button
                  type="button"
                  onClick={() => void runExplore(node.id)}
                  className="font-medium underline underline-offset-2 hover:text-white"
                >
                  按新输入重跑
                </button>
              </div>
            )}

            {/* Direction Cards Grid */}
            <div
              className={`grid items-start gap-2.5 ${
                directions.length >= 3
                  ? "grid-cols-3"
                  : directions.length === 2
                    ? "grid-cols-2"
                    : "grid-cols-1"
              }`}
            >
              {directions.map((dir, i) => (
                <DirectionTile
                  key={dir.id}
                  nodeId={node.id}
                  dir={dir}
                  idx={i}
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

            <VersionList node={node} />
          </div>
        )}
      </DeferredPanel>
    </NodeFrame>
  );
});

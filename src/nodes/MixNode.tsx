import { ArtworkTools } from "./ArtworkTools.tsx";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Columns2,
  Download,
  Lock,
  Pencil,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  collectMixCandidates,
  mixBasePool,
  mixPalettePool,
  resolveMixGeneState,
  resolveMixPicks,
  resolveMixProductPolicy,
  type MixCandidate,
} from "@core/mixEngine.ts";
import {
  ACTIVE_GENE_KEYS,
  extractGeneFromNode,
  formatGeneSourceLabel,
  GENE_KEY_META,
  toggleGeneBindingFollow,
  upsertGeneBinding,
  type GeneKey,
} from "@core/geneBindings.ts";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";
import { ShapeFlipLoader } from "@/components/ui/ShapeFlipLoader.tsx";
import { BreedWeightsControl } from "@/nodes/BreedWeightsControl.tsx";
import { MixCompareOverlay } from "@/nodes/MixCompareOverlay.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { collectBreedParents, hasActiveBreedWeights } from "@core/breedEngine.ts";
import { dnaInputError } from "@core/designDeconstruct.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const MixNode = memo(function MixNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const createMatrixFromMix = useCanvasStore((s) => s.createMatrixFromMix);
  const runMix = useCanvasStore((s) => s.runMix);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const [noteDraft, setNoteDraft] = useState(node.note ?? "");
  const [showSettings, setShowSettings] = useState(false);
  const [showBreedWeights, setShowBreedWeights] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const composingRef = useRef(false);

  useEffect(() => {
    if (!composingRef.current) setNoteDraft(node.note ?? "");
  }, [node.note]);

  const commitNote = (val: string) => {
    if (val !== (node.note ?? "")) {
      updateNode(node.id, { note: val });
    }
  };

  const candidates = useMemo(
    () => collectMixCandidates(nodes, edges, node.id),
    [nodes, edges, node.id],
  );
  const resolved = useMemo(
    () => resolveMixPicks(candidates, node.mixPicks),
    [candidates, node.mixPicks],
  );
  const productPolicy = useMemo(
    () =>
      resolveMixProductPolicy(candidates, resolved, node.note, {
        explicitProtectionMode: node.productProtectionMode,
        explicitSubjectProtection: node.subjectProtection,
      }),
    [candidates, resolved, node.note, node.productProtectionMode, node.subjectProtection],
  );
  const geneState = useMemo(
    () => resolveMixGeneState(candidates, node.geneBindings, productPolicy.protectProductSubject),
    [candidates, node.geneBindings, productPolicy.protectProductSubject],
  );
  const connectedUpstreamNodes = useMemo(() => {
    const ids = new Set(candidates.filter((c) => !c.edgeDimension).map((c) => c.nodeId));
    return nodes.filter((n) => ids.has(n.id) && !n.disabled);
  }, [candidates, nodes]);
  const mixBreedPair = useMemo(
    () => collectBreedParents(connectedUpstreamNodes, node.breedConfig),
    [connectedUpstreamNodes, node.breedConfig],
  );
  const primaryProductNode = connectedUpstreamNodes.find(
    (n) =>
      n.kind === "asset" &&
      resolved.image === `asset:${n.id}` &&
      (n.role === "作为主图" || n.role === "已有原稿"),
  );

  const handleSelectGeneSource = (key: GeneKey, sourceNodeId: number) => {
    if (key === "palette") {
      const source = palettePool.find((c) => c.nodeId === sourceNodeId);
      if (source) selectPalette(source.key);
      return;
    }
    const srcNode = connectedUpstreamNodes.find((n) => n.id === sourceNodeId);
    if (!srcNode) return;
    const nextBinding = extractGeneFromNode(srcNode, key, {
      protectProduct: productPolicy.protectProductSubject,
      follow: true,
    });
    if (!nextBinding) return;
    updateNode(
      node.id,
      { geneBindings: upsertGeneBinding(node.geneBindings, nextBinding) },
      `已将${GENE_KEY_META[key].label}来源切换为「${formatGeneSourceLabel(srcNode)}」`,
    );
  };

  const handleToggleGeneFollow = (key: GeneKey) => {
    const entry = geneState.entries[key];
    if (!entry) return;
    const liveNode = connectedUpstreamNodes.find((n) => n.id === entry.binding.source.nodeId);
    const toggled = toggleGeneBindingFollow(
      entry.binding,
      liveNode,
      productPolicy.protectProductSubject,
    );
    updateNode(
      node.id,
      { geneBindings: upsertGeneBinding(node.geneBindings, toggled) },
      toggled.follow
        ? `${GENE_KEY_META[key].label}已切回「跟随来源」`
        : `${GENE_KEY_META[key].label}已「固定当前版本」`,
    );
  };
  const basePool = useMemo(() => mixBasePool(candidates), [candidates]);

  const palettePool = useMemo(() => mixPalettePool(candidates), [candidates]);
  const isRunning = node.status === "running";
  const isAiFused = Boolean(node.artwork?.isAiGeneratedImage);
  const activeBase =
    basePool.find((c) => c.key === resolved.image) ??
    basePool.find((c) => c.key === resolved.layout);
  const dnaError = dnaInputError(nodes, edges, node.id, node.artwork?.mode !== "poster");
  const runLabel =
    node.status === "error"
      ? "重试"
      : node.stale
        ? "按新配置重新融合"
        : isAiFused
          ? "重新融合"
          : "生成融合图";
  const subtitle = isRunning ? "融合中…" : isAiFused ? "融合结果" : "多来源合成一张图";

  const selectBase = (key: string) => {
    const keepComposition = candidates.some(
      (c) => c.edgeDimension === "composition" && c.key === resolved.layout,
    );
    const swapDirections =
      activeBase?.kind === "generate" &&
      key.startsWith("gen:") &&
      key === resolved.palette &&
      key !== activeBase.key &&
      !geneState.entries.palette?.explicit;
    updateNode(node.id, {
      mixPicks: {
        ...node.mixPicks,
        layout: keepComposition ? resolved.layout : key,
        image: key,
        ...(swapDirections && { palette: activeBase.key }),
      },
    });
  };

  const selectPalette = (key: string) => {
    updateNode(node.id, {
      mixPicks: { ...node.mixPicks, palette: key },
      geneBindings: node.geneBindings?.filter((b) => b.key !== "palette"),
    });
  };

  const toolbarActions = node.artwork && (
    <>
      <button
        type="button"
        onClick={() => createMatrixFromMix(node.id)}
        className="inline-flex items-center gap-1 rounded-lg border border-jade/35 bg-jade/12 px-2 py-1 text-jade transition hover:bg-jade/20"
      >
        比较变量
      </button>
      <button
        type="button"
        onClick={() => addNodeConnected(node.id, "edit", node.x + (node.width || 360) + 64, node.y)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Pencil className="h-3.5 w-3.5" />
        转精修
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <ArtworkTools node={node} image={!!node.artwork.image} />
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Download className="h-3.5 w-3.5" />
        导出 PNG
      </button>
    </>
  );

  const boundPalette = geneState.entries.palette;
  const paletteSource =
    boundPalette?.explicit && boundPalette.status !== "source_missing"
      ? palettePool.find((c) => c.nodeId === boundPalette.binding.source.nodeId)
      : palettePool.find((c) => c.key === resolved.palette);
  const sourceControls = () =>
    ACTIVE_GENE_KEYS.filter((key) => key !== "palette").map((key) => {
      const entry = geneState.entries[key];
      const options = connectedUpstreamNodes.filter((n) =>
        Boolean(
          extractGeneFromNode(n, key, {
            protectProduct: productPolicy.protectProductSubject,
          }),
        ),
      );
      if (!entry && options.length === 0) return null;
      return (
        <div key={key} className="space-y-0.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="w-8 shrink-0 text-muted">{GENE_KEY_META[key].label}</span>
            {options.length > 1 ? (
              <select
                aria-label={`选择${GENE_KEY_META[key].label}来源`}
                value={entry?.binding.source.nodeId ?? ""}
                onChange={(e) => handleSelectGeneSource(key, Number(e.target.value))}
                className="min-w-0 flex-1 truncate rounded border border-line bg-surface px-1 py-0.5 text-[10.5px] text-ink focus:border-white/40 focus:outline-none"
              >
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {formatGeneSourceLabel(opt)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="min-w-0 flex-1 truncate text-ink">
                {entry?.binding.source.label || "未选择"}
              </span>
            )}
            {entry && (
              <button
                type="button"
                onClick={() => handleToggleGeneFollow(key)}
                className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] transition ${
                  entry.status === "pinned_stale"
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : entry.binding.follow
                      ? "border-line bg-surface text-ink-2 hover:text-ink"
                      : "border-jade/40 bg-jade/12 text-jade"
                }`}
              >
                {entry.binding.follow ? (
                  <>
                    <RefreshCw className="h-2.5 w-2.5" />
                    同步
                  </>
                ) : (
                  <>
                    <Lock className="h-2.5 w-2.5" />
                    {entry.hasNewerVersion ? "有新版" : "已锁"}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      );
    });

  const pinned = boundPalette?.explicit && !boundPalette.binding.follow;
  const paletteNode = connectedUpstreamNodes.find((n) => n.id === paletteSource?.nodeId);
  const livePalette =
    paletteNode &&
    extractGeneFromNode(paletteNode, "palette", {
      protectProduct: productPolicy.protectProductSubject,
      follow: false,
    });
  const referenceLabels = candidates
    .filter(
      (c) =>
        c.key !== activeBase?.key &&
        c.key !== paletteSource?.key &&
        (c.kind !== "generate" || c.key === resolved.layout) &&
        c.kind !== "palette",
    )
    .map((c) => (c.edgeDimension ? c.label : c.shortLabel));
  const sourceLabel = (c: MixCandidate) => {
    const label = c.kind === "generate" ? c.label.split("·")[0]!.trim() : c.shortLabel;
    if (c.edgeDimension) return c.label;
    const distinct = candidates.some(
      (other) =>
        other.nodeId !== c.nodeId &&
        (other.shortLabel === c.shortLabel || (other.kind === "generate" && c.kind === "generate")),
    );
    return distinct ? `${label} #${c.nodeId}` : label;
  };

  const sourcePicker = (
    label: string,
    options: MixCandidate[],
    current: MixCandidate | undefined,
    choose: (key: string) => void,
  ) => (
    <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-node-chip px-2 py-1.5 text-xs">
      <span className="shrink-0 text-node-ink-2">{label}</span>
      {current?.image && label === "底图" && (
        <img src={current.image} alt="" className="size-4 shrink-0 rounded object-cover" />
      )}
      <select
        aria-label={`选择${label}来源`}
        title={current?.label}
        className="min-w-0 flex-1 truncate bg-transparent text-node-ink outline-none focus-visible:ring-1"
        value={current?.key ?? ""}
        onChange={(e) => choose(e.target.value)}
        disabled={options.length < 2 && !!current}
      >
        {!current && (
          <option value="" disabled>
            {label === "底图" ? "待连接" : "沿用底图"}
          </option>
        )}
        {options.map((c) => (
          <option key={c.key} value={c.key} className="bg-surface">
            {sourceLabel(c)}
          </option>
        ))}
      </select>
    </label>
  );

  const sources = (
    <fieldset disabled={isRunning} className="min-w-0 space-y-1.5">
      <div className="flex items-center gap-1.5">
        {sourcePicker("底图", basePool, activeBase, selectBase)}
        {palettePool.length > 0 && sourcePicker("配色", palettePool, paletteSource, selectPalette)}
        {(livePalette || pinned) && (
          <button
            type="button"
            aria-label={pinned ? "取消固定配色" : "固定当前配色"}
            title={pinned ? "取消固定配色" : "固定当前配色"}
            className={`shrink-0 rounded-md p-1.5 hover:bg-node-chip-hover ${pinned ? "text-jade" : "text-muted"}`}
            onClick={() => {
              if (pinned) {
                updateNode(node.id, {
                  geneBindings: node.geneBindings?.filter((b) => b.key !== "palette"),
                  mixPicks: { ...node.mixPicks, palette: paletteSource?.key ?? resolved.palette },
                });
              } else if (livePalette)
                updateNode(node.id, {
                  geneBindings: upsertGeneBinding(node.geneBindings, livePalette),
                });
            }}
          >
            {pinned ? <Lock className="size-3.5" /> : <RefreshCw className="size-3.5" />}
          </button>
        )}
      </div>
      {pinned && (
        <p className="text-[11px] text-jade">
          已固定 {boundPalette.binding.source.label} 的配色
          {boundPalette.hasNewerVersion && " · 来源已更新"}
        </p>
      )}
      {referenceLabels.length > 0 && (
        <p className="truncate px-1 text-[11px] text-node-ink-2" title={referenceLabels.join("、")}>
          参考 · {referenceLabels.join("、")}
        </p>
      )}
    </fieldset>
  );

  const advanced = (
    <fieldset disabled={isRunning} className="min-w-0 space-y-2">
      {primaryProductNode && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="w-8 shrink-0 text-muted">主体</span>
          <span className="min-w-0 flex-1 truncate text-ink">
            {primaryProductNode.name || `主图 #${primaryProductNode.id}`}
          </span>
          <span className="shrink-0 rounded bg-jade/12 px-1.5 py-0.5 text-[10px] text-jade">
            {productPolicy.shortLabel}
          </span>
        </div>
      )}

      {sourceControls()}

      {mixBreedPair.ready && mixBreedPair.parentA && mixBreedPair.parentB && (
        <div className="rounded-lg border border-line bg-well/70 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setShowBreedWeights((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] text-ink-2 transition hover:text-ink"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="h-3 w-3 text-muted" />
              <span>
                调整融合比例
                {hasActiveBreedWeights(node.breedConfig?.weights) ? "（已调整）" : ""}
              </span>
            </span>
            <ChevronDown
              className={`h-3 w-3 text-muted transition-transform ${
                showBreedWeights ? "rotate-180" : ""
              }`}
            />
          </button>
          <SmoothCollapse open={showBreedWeights}>
            <div className="mt-2 border-t border-line pt-2">
              <BreedWeightsControl
                parentA={mixBreedPair.parentA}
                parentB={mixBreedPair.parentB}
                weights={node.breedConfig?.weights}
                onChange={(weights) =>
                  updateNode(
                    node.id,
                    {
                      breedConfig: {
                        ...node.breedConfig,
                        parentAId: mixBreedPair.parentA?.nodeId,
                        parentBId: mixBreedPair.parentB?.nodeId,
                        weights,
                      },
                    },
                    "已更新融合比例",
                  )
                }
                compact
              />
            </div>
          </SmoothCollapse>
        </div>
      )}
    </fieldset>
  );
  const conflicts = geneState.conflicts.map((conflict) => (
    <div
      key={`${conflict.key}-${conflict.incomingNodeId}`}
      className="flex items-center justify-between gap-2 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-200"
    >
      <span className="min-w-0 flex-1">{conflict.message}</span>
      <button
        type="button"
        disabled={isRunning}
        onClick={() => handleSelectGeneSource(conflict.key, conflict.incomingNodeId)}
        className="shrink-0 rounded bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-medium text-black hover:opacity-90"
      >
        改用新色板
      </button>
    </div>
  ));
  const hasSettings =
    primaryProductNode ||
    mixBreedPair.ready ||
    ACTIVE_GENE_KEYS.some(
      (key) =>
        key !== "palette" &&
        (geneState.entries[key] || connectedUpstreamNodes.some((n) => extractGeneFromNode(n, key))),
    );
  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={node.stale ? "待更新" : subtitle}
      toolbarActions={toolbarActions}
      details={
        candidates.length
          ? () => (
              <div className="grid items-center gap-7 md:grid-cols-[2fr_3fr]">
                <div className="mx-auto w-full max-w-72 overflow-hidden rounded-xl bg-well">
                  {activeBase?.artwork ? (
                    <PosterPreview art={activeBase.artwork} />
                  ) : node.artwork ? (
                    <PosterPreview art={node.artwork} />
                  ) : (
                    <p className="p-6 text-muted">尚未连接底图</p>
                  )}
                </div>
                <div className="space-y-3">
                  <h3 className="text-base font-medium">选择混搭来源</h3>
                  {sources}
                  {conflicts}
                  {advanced}
                  <p className="text-xs leading-5 text-muted">
                    预览展示当前底图。返回画布后可继续编辑指令并运行混搭。
                  </p>
                </div>
              </div>
            )
          : undefined
      }
      widthOverride={Math.max(node.width || 320, 320)}
    >
      <div className="px-2.5 pb-2.5">
        {node.artwork ? (
          <div>
            {/* 墨岩 Inset Artwork Preview (with interactive Before/After swipe compare) */}
            <div className="relative overflow-hidden rounded-[18px] bg-node-dock">
              {compareOpen && activeBase?.artwork && !isRunning ? (
                <MixCompareOverlay
                  beforeArt={activeBase.artwork}
                  afterArt={node.artwork}
                  beforeLabel={`底图 · ${sourceLabel(activeBase)}`}
                  afterLabel={isAiFused ? "AI 混搭新稿" : "混搭预览"}
                  split={compareSplit}
                  onSplitChange={setCompareSplit}
                />
              ) : (
                <PosterPreview art={node.artwork} />
              )}
              {!isRunning &&
                activeBase?.artwork &&
                (isAiFused ||
                  node.artwork.image !== activeBase.artwork.image ||
                  node.artwork.accent !== activeBase.artwork.accent ||
                  node.artwork.bg !== activeBase.artwork.bg ||
                  node.artwork.layout !== activeBase.artwork.layout) && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCompareOpen((v) => !v);
                    }}
                    aria-pressed={compareOpen}
                    aria-label={compareOpen ? "退出原图对比" : "滑动对比原图"}
                    className={`nodrag nopan absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition ${
                      compareOpen
                        ? "bg-white text-black shadow-sm"
                        : "bg-black/55 text-white/90 hover:bg-black/75"
                    }`}
                  >
                    <Columns2 className="size-3" />
                    {compareOpen ? "退出对比" : "对比原图"}
                  </button>
                )}
              {!isRunning && !compareOpen && (node.stale || !isAiFused) && (
                <span className="absolute bottom-2 left-2 rounded-full bg-node-dock px-2.5 py-1 text-[11px] text-node-ink">
                  {node.stale ? "旧融合图" : "本机预览"}
                </span>
              )}
              {isRunning && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-canvas/75 backdrop-blur-[3px]">
                  <ShapeFlipLoader variant={2} size="md" />
                  <span className="text-[11.5px] font-medium text-node-ink">
                    {node.runMessage || "正在融合…"}
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label="停止融合"
                    onClick={() => cancelExplore(node.id)}
                    className="nodrag nopan rounded-full border border-white/15 bg-black/50 px-3 py-1 text-[11px] font-medium text-white/85 transition hover:bg-black/75 hover:text-white"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>

            {!isRunning && (activeBase || paletteSource || referenceLabels.length > 0) && (
              <div
                aria-label="基因来源解剖"
                className="mt-2 flex flex-wrap items-center gap-1.5 px-0.5 text-[10.5px] text-node-ink-2"
              >
                {activeBase && (
                  <span className="inline-flex max-w-[46%] items-center gap-1 rounded-full bg-node-chip/80 px-2 py-0.5">
                    <span className="text-muted">底图</span>
                    <span className="truncate font-medium text-node-ink">
                      {sourceLabel(activeBase)}
                    </span>
                  </span>
                )}
                {paletteSource && paletteSource.key !== activeBase?.key && (
                  <span className="inline-flex max-w-[48%] items-center gap-1 rounded-full bg-node-chip/80 px-2 py-0.5">
                    <span className="flex shrink-0 items-center -space-x-0.5">
                      {(node.artwork.colors ?? []).slice(0, 3).map((hex, idx) => (
                        <span
                          key={`${hex}-${idx}`}
                          className="size-2.5 rounded-full ring-1 ring-black/25"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <span className="truncate font-medium text-node-ink">
                      {sourceLabel(paletteSource)}
                    </span>
                  </span>
                )}
                {referenceLabels.slice(0, 2).map((refLabel) => (
                  <span
                    key={refLabel}
                    className="inline-flex max-w-[44%] items-center gap-1 rounded-full bg-node-chip/60 px-2 py-0.5 text-node-ink-2"
                  >
                    <span className="truncate">+ {refLabel}</span>
                  </span>
                ))}
              </div>
            )}

            <div onPointerDown={(e) => e.stopPropagation()} className="nodrag nopan mt-2 space-y-2">
              {sources}
              {conflicts}
              {node.stale && !activeBase && <p className="text-xs text-amber-300">{node.reason}</p>}
              {Boolean(hasSettings) && (
                <SmoothCollapse open={showSettings}>{advanced}</SmoothCollapse>
              )}
              {node.status === "error" && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-4 text-ink"
                >
                  {node.lastRunMeta?.error || "融合失败，请重试"}
                  <button
                    type="button"
                    className="ml-1 underline"
                    onClick={() => updateNode(node.id, { status: "ready", lastRunMeta: undefined })}
                  >
                    保留当前画面
                  </button>
                </div>
              )}
              <SmoothCollapse
                open={
                  Boolean(selected) ||
                  isRunning ||
                  Boolean(node.stale) ||
                  node.status === "error" ||
                  Boolean(dnaError) ||
                  !node.artwork ||
                  showSettings ||
                  geneState.conflicts.length > 0
                }
              >
              <div className="space-y-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                {Boolean(hasSettings) && (
                  <button
                    type="button"
                    aria-label={showSettings ? "收起融合设置" : "展开融合设置"}
                    title="构图、光影与融合比例"
                    aria-expanded={showSettings}
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-node-chip text-node-ink-2 hover:bg-node-chip-hover"
                    onClick={() => setShowSettings(!showSettings)}
                  >
                    <Settings2 className="size-4" />
                  </button>
                )}
                <input
                  type="text"
                  aria-label="融合要求"
                  disabled={isRunning || node.disabled || !activeBase}
                  spellCheck={false}
                  value={noteDraft}
                  onCompositionStart={() => {
                    composingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    composingRef.current = false;
                    const val = e.currentTarget.value;
                    setNoteDraft(val);
                    commitNote(val);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNoteDraft(val);
                    if (!composingRef.current) commitNote(val);
                  }}
                  onBlur={() => commitNote(noteDraft)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" && !composingRef.current && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      commitNote(noteDraft);
                      void runMix(node.id);
                    }
                  }}
                  placeholder="补充要求，如保留主体，只换光影"
                  className="min-w-0 flex-1 rounded-[10px] border border-line bg-well/60 px-2.5 py-1.5 text-[11.5px] text-ink placeholder:text-muted focus:border-white/40 focus:outline-none"
                />
              </div>
              {dnaError && <p role="alert" className="text-xs text-amber-500">{dnaError}</p>}
              {!isRunning && (
                <button
                  type="button"
                  onClick={() => {
                    commitNote(noteDraft);
                    void runMix(node.id);
                  }}
                  disabled={!activeBase || node.disabled || !!dnaError}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-[13px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                >
                  <Sparkles className="size-3.5" />
                  {runLabel}
                </button>
              )}
              </div>
              </SmoothCollapse>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-[18px] border border-dashed border-node-border bg-node-dock/80 px-4 py-7 text-center">
            <img
              src="/node-icons/mix.png"
              alt="混搭"
              draggable={false}
              className="mb-2.5 h-10 w-10 rounded-xl object-contain shadow-sm"
            />
            <p className="text-xs font-medium text-node-ink">选一张底图，借用其他来源的风格</p>
            <p className="mt-1 text-[11px] leading-relaxed text-node-ink-2">
              {node.reason || "请先接入主图、探索方向或编辑稿作为底图"}
            </p>
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

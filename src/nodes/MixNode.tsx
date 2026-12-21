import { ArtworkTools } from "./ArtworkTools.tsx";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  Download,
  LayoutGrid,
  Loader2,
  Lock,
  Palette,
  Pencil,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";
import {
  collectMixCandidates,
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
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import {
  collectBreedParents,
  hasActiveBreedWeights,
} from "@core/breedEngine.ts";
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
  const [showManifest, setShowManifest] = useState(false);
  const [showBreedWeights, setShowBreedWeights] = useState(false);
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
    const ids = new Set(candidates.map((c) => c.nodeId));
    return nodes.filter((n) => ids.has(n.id) && !n.disabled);
  }, [candidates, nodes]);
  const mixBreedPair = useMemo(
    () => collectBreedParents(connectedUpstreamNodes, node.breedConfig),
    [connectedUpstreamNodes, node.breedConfig],
  );
  const primaryProductNode = useMemo(
    () =>
      connectedUpstreamNodes.find(
        (n) => n.kind === "asset" && (n.role === "作为主图" || n.role === "已有原稿"),
      ),
    [connectedUpstreamNodes],
  );

  const handleSelectGeneSource = (key: GeneKey, sourceNodeId: number) => {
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
  const basePool = useMemo(() => candidates.filter((c) => Boolean(c.artwork)), [candidates]);

  const selectBase = (key: string) => {
    updateNode(node.id, {
      mixPicks: {
        ...node.mixPicks,
        layout: key,
        image: key,
      },
    });
  };

  const isRunning = node.status === "running";
  const isAiFused = Boolean(node.artwork?.isAiGeneratedImage);
  const activeBase = useMemo(
    () => basePool.find((c) => c.key === resolved.layout),
    [basePool, resolved.layout],
  );
  const activeBaseTag = activeBase
    ? activeBase.kind === "generate"
      ? activeBase.label.split("·")[0]?.trim() || activeBase.shortLabel
      : activeBase.shortLabel
    : "";

  const sourceNodes = useMemo(() => {
    const seen = new Set<number>();
    const list: MixCandidate[] = [];
    for (const c of candidates) {
      if (seen.has(c.nodeId)) continue;
      seen.add(c.nodeId);
      list.push(c);
    }
    return list;
  }, [candidates]);

  const subtitle = isRunning
    ? "融合中…"
    : sourceNodes.length
      ? `${sourceNodes.length} 个来源`
      : "多来源融合";

  const toolbarActions = node.artwork && (
    <>
      <button
        type="button"
        onClick={() => void runMix(node.id)}
        disabled={isRunning}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08] disabled:opacity-50"
      >
        <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
        {isAiFused ? "重新融合" : "生成融合新图"}
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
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

  const paletteSource = useMemo(
    () => sourceNodes.find((s) => s.kind === "palette" || (s.colors && s.colors.length > 0)),
    [sourceNodes],
  );
  const isStaleHorizontal = Boolean(node.stale && node.artwork && !isRunning);
  const sourceControls = () =>
    ACTIVE_GENE_KEYS.map((key) => {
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

  const showSettingsDrawer =
    showManifest || geneState.conflicts.length > 0 || (Boolean(selected) && !isAiFused);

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
                  {basePool.length > 0 && (
                    <label className="flex items-center gap-4 rounded-xl border border-line bg-well p-3">
                      底图
                      <select
                        className="min-w-0 flex-1 rounded-lg bg-surface p-2"
                        value={resolved.layout}
                        onChange={(e) => selectBase(e.target.value)}
                      >
                        {basePool.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="space-y-2 [&>div]:rounded-xl [&>div]:border [&>div]:border-line [&>div]:bg-well [&>div]:p-3 [&>div]:text-sm [&_select]:p-2 [&_select]:text-sm [&_button]:p-2 [&_button]:text-xs">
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
                            <span className="hidden lg:inline">调整各项融合比例</span><span className="lg:hidden">基因权重微调</span>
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
                                "已更新混搭基因权重",
                              )
                            }
                            compact
                          />
                        </div>
                      </SmoothCollapse>
                    </div>
                  )}
                  </div>
                  <p className="text-xs leading-5 text-muted">
                    预览展示当前底图。返回画布后可继续编辑指令并运行混搭。
                  </p>
                </div>
              </div>
            )
          : undefined
      }
      widthOverride={isStaleHorizontal ? 556 : Math.max(node.width || 320, 320)}
    >
      {isStaleHorizontal && node.artwork ? (
        /* 墨岩 Stale 2-Column Layout */
        <div className="nodrag nopan flex items-stretch gap-5 px-3 pb-3 pt-1">
          <div className="relative w-[177px] shrink-0 overflow-hidden rounded-[18px] bg-node-dock">
            <PosterPreview art={node.artwork} />
            <span className="absolute bottom-3 left-3 inline-flex h-[28px] items-center rounded-full bg-[#171715]/92 px-3 text-[12px] font-medium text-white backdrop-blur-xs">
              旧融合图
            </span>
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between py-2 pr-2">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[14px] font-medium text-[#ffc478]">
                <AlertCircle className="h-[18px] w-[18px] shrink-0" />
                <span>{paletteSource ? "配色或输入已更新" : "上游输入已更新"}</span>
              </div>
              <p className="text-[14px] leading-[24px] text-node-ink-2">
                当前预览仍使用上次的配置。
                <br />
                重新融合后将应用最新输入
                {activeBaseTag && basePool.length > 1 ? `（底图 ${activeBaseTag}）` : ""}。
              </p>
              {paletteSource?.colors && paletteSource.colors.length > 0 && (
                <div className="flex h-[18px] w-full overflow-hidden rounded-full">
                  {paletteSource.colors.slice(0, 5).map((hex, i) => (
                    <span key={`${hex}-${i}`} className="flex-1" style={{ background: hex }} />
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                commitNote(noteDraft);
                void runMix(node.id);
              }}
              className="mt-4 flex h-[40px] w-full items-center justify-center gap-2 rounded-[14px] bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground transition hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" />
              按新配置重新融合
            </button>
          </div>
        </div>
      ) : (
        <div className="px-2.5 pb-2.5">
          {node.artwork ? (
            <div>
              {/* 墨岩 Inset Artwork Preview */}
              <div className="relative overflow-hidden rounded-[18px] bg-node-dock">
                <PosterPreview art={node.artwork} />
                {isRunning && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-canvas/75 backdrop-blur-[3px]">
                    <ShapeFlipLoader variant={2} size="md" />
                    <span className="text-[11.5px] font-medium text-node-ink">
                      {node.runMessage || "正在融合生成…"}
                    </span>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => cancelExplore(node.id)}
                      className="nodrag nopan rounded-full border border-white/15 bg-black/50 px-3 py-1 text-[11px] font-medium text-white/85 transition hover:bg-black/75 hover:text-white"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>

              {/* 墨岩 Compact Binding Row */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="nodrag nopan mt-2 flex h-[38px] items-center gap-2 px-1"
              >
                {activeBaseTag && (
                  <button
                    type="button"
                    onClick={() => setShowManifest((v) => !v)}
                    className="inline-flex h-[32px] max-w-[120px] items-center gap-1.5 rounded-full bg-node-chip px-3 text-[12px] font-medium text-node-accent transition hover:bg-node-chip-hover"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{activeBaseTag}</span>
                  </button>
                )}
                {paletteSource && (
                  <button
                    type="button"
                    onClick={() => setShowManifest((v) => !v)}
                    className="inline-flex h-[32px] max-w-[120px] items-center gap-1.5 rounded-full bg-node-chip px-3 text-[12px] font-medium text-node-accent transition hover:bg-node-chip-hover"
                  >
                    <Palette className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{paletteSource.shortLabel}</span>
                  </button>
                )}
                {!activeBaseTag && !paletteSource && sourceNodes.length > 0 && (
                  <span className="rounded-full bg-node-chip px-3 py-1 text-[12px] text-node-ink-2">{sourceNodes.length} 个来源</span>
                )}
                <div className="flex-1" />
                {geneState.conflicts.length > 0 && (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300">
                    {geneState.conflicts.length} 冲突
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowManifest((v) => !v)}
                  title="展开融合设置"
                  aria-label="展开融合设置"
                  className={`grid size-8 place-items-center rounded-full transition ${
                    showSettingsDrawer
                      ? "bg-node-chip-hover text-node-ink"
                      : "bg-node-chip text-node-ink-2 hover:bg-node-chip-hover hover:text-node-ink"
                  }`}
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              </div>

              {/* Expandable Source/Prompt/Run Drawer */}
              <SmoothCollapse open={showSettingsDrawer}>
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="nodrag nopan mt-1.5 space-y-2 border-t border-line px-1.5 pt-2.5 pb-1.5"
                >
                  {basePool.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="shrink-0 text-[10.5px] text-muted">底图</span>
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        {basePool.map((c) => {
                          const active = c.key === resolved.layout;
                          const pillText =
                            c.kind === "generate"
                              ? c.label.split("·")[0]?.trim() || c.shortLabel
                              : c.shortLabel;
                          return (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => selectBase(c.key)}
                              title={c.label}
                              className={`inline-flex max-w-[120px] items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                                active
                                  ? "border-white/55 bg-white/14 text-white"
                                  : "border-line bg-surface-2/70 text-ink-2 hover:border-line-strong hover:text-ink"
                              }`}
                            >
                              {c.image && (
                                <img
                                  src={c.image}
                                  alt=""
                                  className="h-3.5 w-3.5 shrink-0 rounded-[2px] object-cover"
                                />
                              )}
                              <span className="truncate">{pillText}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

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
                            <span className="hidden lg:inline">调整各项融合比例</span><span className="lg:hidden">基因权重微调</span>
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
                                "已更新混搭基因权重",
                              )
                            }
                            compact
                          />
                        </div>
                      </SmoothCollapse>
                    </div>
                  )}

                  {geneState.conflicts.map((conflict) => (
                    <div
                      key={`${conflict.key}-${conflict.incomingNodeId}`}
                      className="flex items-center justify-between gap-2 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-200"
                    >
                      <span className="min-w-0 flex-1">{conflict.message}</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectGeneSource(conflict.key, conflict.incomingNodeId)
                        }
                        className="shrink-0 rounded bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-medium text-black hover:opacity-90"
                      >
                        改用新色板
                      </button>
                    </div>
                  ))}

                  {node.status === "error" && node.lastRunMeta?.error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-4 text-ink"
                    >
                      <p>{node.lastRunMeta.error}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void runMix(node.id)}
                          className="rounded-md bg-accent-bright px-2 py-0.5 text-[10.5px] font-medium text-[#111110] transition hover:opacity-90"
                        >
                          重试
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateNode(node.id, { status: "ready", lastRunMeta: undefined })
                          }
                          className="rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 text-[10.5px] text-ink-2 transition hover:text-ink"
                        >
                          保留预览
                        </button>
                      </div>
                    </div>
                  )}

                  <input
                    type="text"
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
                      if (
                        e.key === "Enter" &&
                        !composingRef.current &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        commitNote(noteDraft);
                        void runMix(node.id);
                      }
                    }}
                    placeholder="补充要求（可选，回车直接融合）…"
                    className="w-full rounded-[10px] border border-line bg-well/60 px-2.5 py-1.5 text-[11.5px] text-ink placeholder:text-muted focus:border-white/40 focus:outline-none"
                  />

                  {isRunning ? (
                    <div className="flex items-center gap-1.5">
                      <div className="flex flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-white/12 px-3 py-2 text-xs font-medium text-white">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {node.runMessage || "正在融合…"}
                      </div>
                      <button
                        type="button"
                        onClick={() => cancelExplore(node.id)}
                        aria-label="停止融合"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-line bg-surface-2 text-ink-2 hover:text-ink"
                      >
                        <Square className="h-3 w-3 fill-current" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        commitNote(noteDraft);
                        void runMix(node.id);
                      }}
                      className="flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[14px] bg-primary px-3 text-[13px] font-semibold text-primary-foreground transition hover:opacity-90"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {isAiFused ? "重新融合" : "生成融合图"}
                    </button>
                  )}
                </div>
              </SmoothCollapse>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-[18px] border border-dashed border-node-border bg-node-dock/80 px-4 py-7 text-center">
              <img
                src="/node-icons/mix.png"
                alt="混搭"
                draggable={false}
                className="mb-2.5 h-10 w-10 rounded-xl object-contain shadow-sm"
              />
              <p className="text-xs font-medium text-node-ink">多来源融合</p>
              <p className="mt-1 text-[11px] leading-relaxed text-node-ink-2">
                把参考图、探索或配色拖线连进来，融合成一张新图
              </p>
            </div>
          )}
        </div>
      )}
    </NodeFrame>
  );
});

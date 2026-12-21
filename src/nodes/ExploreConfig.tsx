import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Cpu,
  Dna,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  Palette,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { selectEdges } from "@/store/graphIndex.ts";
import { type VisualTarget } from "@core/posterSvg.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import {
  formatCreditBalance,
  reportCreditShortfall,
  isUnlimitedCredits,
} from "@core/platform.ts";
import { explorationBrief } from "@core/briefFacts.ts";
import {
  calculateAffordableDirections,
  estimateDirectionUnits,
  FREE_MAX_DIRECTIONS,
  MAX_DIRECTIONS,
} from "@core/subscriptions.ts";
import { createInputSelector, inferExploreMode } from "@/store/graphHelpers.ts";
import { useExplorePreview } from "./useExplorePreview.ts";
import { canvasRequest } from "@/store/explorationPipeline.ts";
import { pickUpstreamDirection } from "@core/imageTask.ts";
import { LAYOUT_MAP } from "@/store/initialGraph.ts";
import {
  collectBreedParents,
  computeBreedSpectrumRatios,
  divergenceToMutationRate,
  effectiveDimensionRatioB,
  formatBreedRatio,
  hasActiveBreedWeights,
  interpolatePaletteOklab,
} from "@core/breedEngine.ts";
import { BreedWeightsControl } from "./BreedWeightsControl.tsx";
import { EXPLORE_DIMENSIONS } from "./exploreOptions.ts";

const DIVERGENCE_STEPS: {
  id: NonNullable<CanvasNode["divergence"]>;
  label: string;
  idx: number;
}[] = [
  { id: "faithful", label: "忠于参考", idx: 0 },
  { id: "balanced", label: "适度创新", idx: 1 },
  { id: "bold", label: "大胆发散", idx: 2 },
];

const RATIOS = [
  { id: "", label: "自适应" },
  { id: "3:4", label: "3:4" },
  { id: "4:5", label: "4:5" },
  { id: "1:1", label: "1:1" },
  { id: "16:9", label: "16:9" },
  { id: "9:16", label: "9:16" },
];

const VISUAL_TARGETS: Array<{ id: VisualTarget; label: string }> = [
  { id: "auto", label: "自动" },
  { id: "subject", label: "仅主体" },
  { id: "background", label: "仅背景" },
  { id: "both", label: "整体" },
];

export default function ExploreConfig({ node, onClose, onRun, compact, disabled }: {
  disabled?: boolean;
  compact?: boolean;
  node: CanvasNode;
  onClose: () => void;
  onRun: () => void;
}) {
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const serviceUsage = useCanvasStore((s) => s.service?.usage);
  const updateGenerateConstraint = useCanvasStore((s) => s.updateGenerateConstraint);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const showToast = useCanvasStore((s) => s.showToast);
  const [avoidDraft, setAvoidDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [breedWeightsOpen, setBreedWeightsOpen] = useState(false);
  const [ratioOpen, setRatioOpen] = useState(false);
  const [countOpen, setCountOpen] = useState(false);
  const [customCountDraft, setCustomCountDraft] = useState("");
  const tier = aiConfig.platform?.tier;
  const CLOUD_MAX_DIRECTIONS = 12;
  const maxDirections = Math.min(
    tier?.maxDirections ?? MAX_DIRECTIONS,
    aiConfig.enabled ? CLOUD_MAX_DIRECTIONS : MAX_DIRECTIONS,
  );
  const directions = node.directions || [];
  const hasDirections = directions.length > 0;
  const inputs = useMemo(() => createInputSelector(node.id), [node.id]);
  const upstream = useCanvasStore(useShallow((s) => inputs(s)));
  const briefNode = upstream.find((n) => n.kind === "brief");
  const effectiveMode = inferExploreMode(explorationBrief(briefNode), node);
  const count = Math.min(node.directionCount || directions.length || 3, maxDirections);
  const preview = useExplorePreview(node);
  const quoteForCount = useMemo(() => {
    const cache = new Map<number, ReturnType<typeof canvasRequest> | undefined>();
    return (n: number) => {
      if (!preview || n <= 0) return undefined;
      if (cache.has(n)) return cache.get(n);
      let res: ReturnType<typeof canvasRequest> | undefined;
      try {
        res = canvasRequest(aiConfig, preview.photos, preview.isVisual, preview.img, node.frameMode === "extend", n, {
          posterHero: !preview.isVisual && !preview.img, style: preview.styleCache,
        });
      } catch {
        res = undefined;
      }
      cache.set(n, res);
      return res;
    };
  }, [aiConfig, preview, node.frameMode]);
  const estimate = quoteForCount(count);
  const baseEstimate = quoteForCount(1);
  const perDirUnits = baseEstimate?.breakdown.find((item) => item.unitLabel === "张")?.unitPrice ?? 0;
  const planUnits = (baseEstimate?.cost ?? 0) - perDirUnits;
  const estimatedUnits = (n: number) => quoteForCount(n)?.cost ?? estimateDirectionUnits(n, planUnits, perDirUnits);
  const hasStepEstimate = Boolean(estimate?.breakdown.some((item) => item.unitLabel === "步"));
  const costPrefix = hasStepEstimate ? "最多" : "预计";
  const availableUnits =
    aiConfig.platform && typeof serviceUsage?.available === "number"
      ? serviceUsage.available
      : undefined;
  const unlimitedCredits = isUnlimitedCredits(availableUnits);
  const affordableMax =
    availableUnits !== undefined
      ? unlimitedCredits
        ? maxDirections
        : calculateAffordableDirections(availableUnits, planUnits, perDirUnits, maxDirections)
      : undefined;
  const parsedCustom = Math.round(Number(customCountDraft));
  const customValid = Number.isFinite(parsedCustom) && parsedCustom >= 1 && parsedCustom <= MAX_DIRECTIONS;
  const customEst = customValid ? estimatedUnits(parsedCustom) : 0;
  const customOverBudget =
    customValid && !unlimitedCredits && availableUnits !== undefined && customEst > availableUnits;
  const customTierLocked = customValid && Boolean(tier) && parsedCustom > maxDirections;
  const dimension = node.exploreDimension || "smart";
  const breedPair = useMemo(
    () => collectBreedParents(upstream, node.breedConfig, node.upstreamDirectionLabel),
    [upstream, node.breedConfig, node.upstreamDirectionLabel],
  );
  const desktop = useDesktopCanvas();
  const showBreedOption = !node.branchBase && (breedPair.candidates.length >= 2 || dimension === "breed");
  const visibleDimensions = useMemo(
    () =>
      showBreedOption
        ? [...EXPLORE_DIMENSIONS, { id: "breed" as const, label: desktop ? "融合对比" : "双源融合" }]
        : EXPLORE_DIMENSIONS,
    [showBreedOption, desktop],
  );
  const isBreedMode = dimension === "breed";
  const breedRatios = useMemo(() => computeBreedSpectrumRatios(count), [count]);
  const mutationInfo = divergenceToMutationRate(node.divergence);
  const dimBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [dimIndicator, setDimIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ left: 0, top: 0, width: 0, height: 0, ready: false });

  useLayoutEffect(() => {
    const el = dimBtnRefs.current[dimension];
    if (!el) return;
    setDimIndicator((prev) => ({
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
      ready: prev.width > 0 || prev.ready,
    }));
  }, [dimension, showBreedOption]);
  const divergence = node.divergence || "balanced";
  const divergenceIdx = DIVERGENCE_STEPS.find((s) => s.id === divergence)?.idx ?? 1;
  const directIncomingEdges = useCanvasStore(useShallow((s) =>
    selectEdges(s.edges).incoming.get(node.id) ?? []));
  const inherited = upstream.find((n) => n.kind === "layout")?.layouts;
  const layouts = node.layouts?.length ? node.layouts : inherited ?? [];
  const upstreamIcon = (kind: CanvasNode["kind"]) => {
    if (kind === "brief") return FileText;
    if (kind === "style") return LayoutGrid;
    if (kind === "palette") return Palette;
    return ImageIcon;
  };

  const dimensionControls = (
    <>
      {/* Conditional Dual-Source Visual Breeding Panel */}
      {isBreedMode && (
        <div className="nodrag nopan mt-3 rounded-xl border border-line bg-well/90 p-3">
          {breedPair.ready && breedPair.parentA && breedPair.parentB ? (
            <div className="space-y-2.5">
              {/* Parent A <-> Parent B selector & swap */}
              <div className="flex items-center gap-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1">
                  <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] font-semibold text-ink">
                    A
                  </span>
                  {breedPair.candidates.length > 2 ? (
                    <select
                      aria-label="融合来源 A"
                      value={breedPair.parentA.nodeId}
                      onChange={(e) =>
                        updateGenerateConstraint(node.id, {
                          breedConfig: {
                            ...node.breedConfig,
                            parentAId: Number(e.target.value),
                            parentBId: Number(e.target.value) === breedPair.parentB?.nodeId
                              ? breedPair.parentA?.nodeId : breedPair.parentB?.nodeId,
                          },
                        })
                      }
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-ink focus:outline-none"
                    >
                      {breedPair.candidates.map((c) => (
                        <option key={c.nodeId} value={c.nodeId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="truncate text-[11px] text-ink">{breedPair.parentA.label}</span>
                  )}
                </div>

                <button
                  type="button"
                  title="互换 A 与 B"
                  aria-label="互换来源 A 与 B"
                  onClick={() =>
                    updateGenerateConstraint(node.id, {
                      breedConfig: {
                        ...node.breedConfig,
                        parentAId: breedPair.parentB!.nodeId,
                        parentBId: breedPair.parentA!.nodeId,
                      },
                    })
                  }
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-line bg-surface text-muted transition hover:border-line-strong hover:text-ink"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                </button>

                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1">
                  <span className="shrink-0 rounded bg-accent/20 px-1 text-[10px] font-semibold text-accent-bright">
                    B
                  </span>
                  {breedPair.candidates.length > 2 ? (
                    <select
                      aria-label="融合来源 B"
                      value={breedPair.parentB.nodeId}
                      onChange={(e) =>
                        updateGenerateConstraint(node.id, {
                          breedConfig: {
                            ...node.breedConfig,
                            parentBId: Number(e.target.value),
                          },
                        })
                      }
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-ink focus:outline-none"
                    >
                      {breedPair.candidates
                        .filter((c) => c.nodeId !== breedPair.parentA?.nodeId)
                        .map((c) => (
                          <option key={c.nodeId} value={c.nodeId}>
                            {c.label}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span className="truncate text-[11px] text-ink">{breedPair.parentB.label}</span>
                  )}
                </div>
              </div>

              {/* Live Spectrum Ratio Strip with OKLab preview dots */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-muted">
                  <span>融合比例（{breedRatios.length} 档）</span>
                  <button
                    type="button"
                    onClick={() => setBreedWeightsOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[10.5px] text-ink-2 transition hover:text-ink"
                  >
                    <span>
                      {desktop ? "高级比例设置" : "分维度权重"}
                      {hasActiveBreedWeights(node.breedConfig?.weights) ? "（已微调）" : ""}
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${breedWeightsOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>
                <div
                  className="grid gap-1"
                  style={{
                    gridTemplateColumns: `repeat(${Math.min(breedRatios.length, 6)}, minmax(0, 1fr))`,
                  }}
                >
                  {breedRatios.map((ratioB, idx) => {
                    const palRatio = effectiveDimensionRatioB(
                      ratioB,
                      node.breedConfig?.weights,
                      "palette",
                    );
                    const swatches = interpolatePaletteOklab(
                      breedPair.parentA!.colors,
                      breedPair.parentB!.colors,
                      palRatio,
                      3,
                    );
                    return (
                      <div
                        key={`${ratioB}-${idx}`}
                        className="flex flex-col items-center gap-1 rounded-lg border border-line bg-surface px-1 py-1.5"
                      >
                        <div className="flex h-2 w-full overflow-hidden rounded-sm">
                          {swatches.map((hex, sIdx) => (
                            <span
                              key={`${hex}-${sIdx}`}
                              className="flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <span className="font-mono text-[9.5px] text-ink-2">
                          {formatBreedRatio(ratioB)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {breedWeightsOpen && (
                <div className="border-t border-line pt-2.5">
                  <BreedWeightsControl
                    parentA={breedPair.parentA}
                    parentB={breedPair.parentB}
                    weights={node.breedConfig?.weights}
                    onChange={(weights) =>
                      updateGenerateConstraint(node.id, {
                        breedConfig: {
                          ...node.breedConfig,
                          parentAId: breedPair.parentA?.nodeId,
                          parentBId: breedPair.parentB?.nodeId,
                          weights,
                        },
                      })
                    }
                    compact
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] leading-relaxed text-muted">
              请连入两份图片或作品。比如用一张产品照和一张风格参考，试出从 A 到 B 的多种组合。
            </p>
          )}
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        {isBreedMode
          ? desktop ? "一次比较多档融合比例。想分别指定画面、配色和版式来源，可用混搭合成一稿。"
            : "从 A 到 B 逐步改变配色和构图。可单独调整各项权重，比例表示设计偏好。"
          : effectiveMode === "visual"
            ? aiConfig.enabled ? "图片模型按指令近似探索，无法保证局部完全不变。" : "平台暂不可用，本机仅提供滤镜预览。"
            : dimension === "palette" ? "固定构图、文字和图片，仅调整未锁定颜色。"
            : dimension === "composition" ? "沿用文案和颜色，在可用版式中变化构图。"
            : dimension === "texture" ? "使用本机纹理叠层，保留原稿轮廓和构图。"
            : dimension === "concept" && (!aiConfig.enabled || node.branchBase)
              ? "本机以色调和版式近似表现概念，保留原图。" : "保留必留信息，调整未锁定部分。"}
        {!aiConfig.enabled && !node.branchBase && !isBreedMode && " 本机海报支持常见避用色，其他避用要求请核对预览。"}
      </p>
      {/* 3-Step Divergence / Mutation Rate Slider with smooth animated progress track */}
      <div className="nodrag nopan mt-4">
        <div className="mb-2.5 flex items-center justify-between text-[11.5px]">
          <span className="text-muted">{isBreedMode ? "突变率" : "发散程度"}</span>
          <span className="font-medium text-ink">
            {isBreedMode ? mutationInfo.label : DIVERGENCE_STEPS[divergenceIdx]?.label}
          </span>
        </div>
        <div className="group/slider relative flex h-5 items-center">
          {/* Base track */}
          <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-line-strong/70">
            {/* Animated progress fill */}
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `${(divergenceIdx / 2) * 100}%` }}
            />
          </div>
          {/* Step tick dots */}
          <div className="pointer-events-none absolute inset-x-0 flex items-center justify-between px-[3px]">
            {DIVERGENCE_STEPS.map((s, idx) => (
              <span
                key={s.id}
                className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${
                  idx <= divergenceIdx ? "bg-primary" : "bg-muted/45"
                }`}
              />
            ))}
          </div>
          {/* Smooth gliding thumb */}
          <div
            className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-primary shadow-[0_2px_8px_rgba(0,0,0,0.55)] ring-2 ring-surface transition-[left,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/slider:scale-110"
            style={{
              left: `${(divergenceIdx / 2) * 100}%`,
              transform: `translate(${divergenceIdx === 0 ? "0%" : divergenceIdx === 1 ? "-50%" : "-100%"}, -50%)`,
            }}
          />
          {/* Accessible full-hit-area native range input */}
          <input
            type="range"
            min={0}
            max={2}
            step={1}
            value={divergenceIdx}
            aria-label={isBreedMode ? "突变率" : "发散程度"}
            onChange={(e) => {
              const step = DIVERGENCE_STEPS[Number(e.target.value)];
              if (step) updateGenerateConstraint(node.id, { divergence: step.id });
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[11px]">
          {DIVERGENCE_STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => updateGenerateConstraint(node.id, { divergence: s.id })}
              className={`transition-colors duration-200 ${
                divergence === s.id
                  ? "font-medium text-ink"
                  : "text-muted hover:text-ink-2"
              }`}
            >
              {isBreedMode ? divergenceToMutationRate(s.id).label : s.label}
            </button>
          ))}
        </div>
      </div>

    </>
  );
  if (compact) return <div className="px-4 pb-2 text-xs">{dimensionControls}</div>;

  return (
    <div className="p-4 text-xs">
      {/* Header: 创意探索 + 高级选项 Popover */}
      <div className="mb-3.5 flex items-center justify-between border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-ink-2" />
          <span className="text-[14.5px] font-medium text-ink">创意探索</span>
          {hasDirections && (
            <button
              type="button"
              onClick={onClose}
              className="nodrag nopan ml-1 rounded-lg bg-well px-2 py-0.5 text-[11px] text-muted transition hover:text-ink"
            >
              返回结果 ({directions.length})
            </button>
          )}
        </div>

        {!node.branchBase && <Popover.Root open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              title="高级选项"
              aria-label="高级选项"
              className={`nodrag nopan grid h-7 w-7 place-items-center rounded-xl transition ${
                advancedOpen
                  ? "bg-primary text-primary-foreground"
                  : "text-muted hover:bg-fill-hover hover:text-ink"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={8}
              align="end"
              onPointerDown={(e) => e.stopPropagation()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              className="nodrag nopan altera-glass z-50 max-h-[var(--radix-popover-content-available-height)] w-[276px] overflow-y-auto rounded-[20px] border border-line p-4 text-xs text-ink"
            >
              <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-accent-bright" />
                  高级选项
                </span>
                <button
                  type="button"
                  onClick={() => setAdvancedOpen(false)}
                  className="grid h-6 w-6 place-items-center rounded-lg text-muted hover:bg-fill-hover hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">生成模式</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateGenerateConstraint(node.id, { mode: "poster" })}
                      className={`h-8 rounded-xl border text-[11.5px] font-medium transition ${
                        effectiveMode === "poster"
                          ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                          : "border-line bg-well text-ink-2 hover:text-ink"
                      }`}
                    >
                      版式海报
                    </button>
                    <button
                      type="button"
                      onClick={() => updateGenerateConstraint(node.id, { mode: "visual" })}
                      className={`h-8 rounded-xl border text-[11.5px] font-medium transition ${
                        effectiveMode === "visual"
                          ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                          : "border-line bg-well text-ink-2 hover:text-ink"
                      }`}
                    >
                      纯视觉（无字）
                    </button>
                  </div>
                </div>

                {effectiveMode === "poster" && (
                  <fieldset>
                    <legend className="mb-1.5 text-muted">允许的版式</legend>
                    <div className="grid grid-cols-2 gap-1.5">
                      {Object.keys(LAYOUT_MAP).map((name) => {
                        const active = layouts.includes(name);
                        return (
                          <button
                            key={name}
                            type="button"
                            aria-pressed={active}
                            onClick={() => updateGenerateConstraint(node.id, {
                              layouts: active ? layouts.filter((item) => item !== name) : [...layouts, name],
                            })}
                            className="h-8 rounded-xl border border-line bg-well text-ink-2 aria-pressed:border-accent-bright aria-pressed:bg-accent/20 aria-pressed:text-accent-bright"
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-muted">
                      {node.layouts?.length ? "可多选。同一版式可尝试不同排版。"
                        : inherited?.length ? "沿用已连接的排版设置。" : "未指定时自动选择。"}
                    </p>
                  </fieldset>
                )}
                {effectiveMode === "visual" && (
                  <div>
                    <div className="mb-1.5 text-[11.5px] text-muted">视觉范围</div>
                    <div className="grid grid-cols-4 gap-1">
                      {VISUAL_TARGETS.map((vt) => (
                        <button
                          key={vt.id}
                          type="button"
                          onClick={() =>
                            updateGenerateConstraint(node.id, { visualTarget: vt.id })
                          }
                          className={`h-7 rounded-lg border text-[10.5px] transition ${
                            (node.visualTarget || "auto") === vt.id
                              ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                              : "border-line bg-well text-muted hover:text-ink"
                          }`}
                        >
                          {vt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">生成模型</div>
                  <div className="flex h-9 items-center gap-1.5 rounded-xl border border-line bg-well px-3 text-[12px] text-ink">
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-accent-bright" />
                    <span className="truncate">
                      {aiConfig.enabled ? estimate?.cfg.model || "平台自动选择" : "平台暂不可用"}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">避免出现</div>
                  <textarea
                    rows={2}
                    value={avoidDraft ?? node.avoid ?? ""}
                    onChange={(e) => setAvoidDraft(e.target.value)}
                    onBlur={(e) => {
                      const avoid = e.target.value;
                      setAvoidDraft(null);
                      if (avoid !== (node.avoid ?? "")) updateGenerateConstraint(node.id, { avoid });
                    }}
                    placeholder="例如，夸张光效、复杂纹理"
                    className="w-full resize-none rounded-xl border border-line bg-well p-2.5 text-[12px] text-ink placeholder:text-muted/70 focus:border-accent-bright focus:outline-none"
                  />
                </div>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>}
      </div>

      {!node.branchBase && <>
      {/* Connected Upstream Chips (with x disconnect) */}
      <div className="nodrag nopan mb-3 flex flex-wrap items-center gap-1.5">
        {upstream.length === 0 ? (
          <span className="rounded-lg border border-dashed border-line px-2.5 py-1 text-[11px] text-muted">
            尚未连接上游 · 可连入关键词、主图、参考或配色，或直接下方补充想法
          </span>
        ) : (
          (() => {
            const upstreamIds = new Set(upstream.map((n) => n.id));
            const directSet = new Set(directIncomingEdges.map((e) => e.from));
            const visibleUpstream = upstream.filter(
              (u) => !(u.kind === "asset" && u.groupId && upstreamIds.has(u.groupId) && !directSet.has(u.id)),
            );
            const hasEditPrimary = upstream.some(
              (n) =>
                (n.kind === "edit" && Boolean(n.artwork?.image || n.image)) ||
                (n.kind === "generate" && Boolean(pickUpstreamDirection(n, node.upstreamDirectionLabel)?.artwork?.image)),
            );
            const toggleAssetPrimaryRole = (target: CanvasNode) => {
              const isPrimaryNow = preview?.main?.id === target.id || target.role === "作为主图" || target.role === "已有原稿";
              if (isPrimaryNow) {
                updateNode(target.id, { role: "只作参考" }, `已将「${target.name || "图片"}」切为参考风格`);
                return;
              }
              if (hasEditPrimary) {
                showToast("当前已连接编辑节点作为主图；如需改用此图为主图，请先移除编辑节点连线");
                return;
              }
              // Mutually exclusive switch among connected assets so users never hit multi-primary conflict
              for (const other of upstream) {
                if (
                  other.id !== target.id &&
                  other.kind === "asset" &&
                  (other.role === "作为主图" || other.role === "已有原稿")
                ) {
                  updateNode(other.id, { role: "只作参考" });
                }
              }
              updateNode(target.id, { role: "作为主图" }, `已将「${target.name || "图片"}」设为唯一主图`);
            };
            return visibleUpstream.map((u) => {
              const Icon = upstreamIcon(u.kind);
              const isDirect = directSet.has(u.id);
              const isEditPrimary = u.kind === "edit" && Boolean(u.artwork?.image || u.image);
              const pickedUpstreamDir =
                u.kind === "generate"
                  ? pickUpstreamDirection(u, node.upstreamDirectionLabel)
                  : undefined;
              const isGeneratePrimary =
                u.kind === "generate" && Boolean(pickedUpstreamDir?.artwork?.image);
              const isAssetPrimary =
                u.kind === "asset" && (preview?.main?.id === u.id || u.role === "作为主图" || u.role === "已有原稿");
              const isAssetRef = u.kind === "asset" && !isAssetPrimary && u.role !== "Logo";
              const memberCount =
                u.kind === "style"
                  ? upstream.filter((n) => n.kind === "asset" && n.groupId === u.id).length || u.images?.length || 0
                  : 0;
              const chipLabel =
                u.kind === "brief"
                  ? u.title || "需求"
                  : u.kind === "style"
                    ? `${u.name || "参考"} · ${memberCount} 张图`
                    : u.kind === "edit"
                      ? u.editLink?.label
                        ? `编辑 · ${u.editLink.label}`
                        : `编辑 #${u.id}`
                      : u.kind === "generate"
                        ? u.directions?.length
                          ? `探索 #${u.id}`
                          : `探索 #${u.id}（待生成）`
                        : u.name || u.kind;
              return (
                <span
                  key={u.id}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-[11.5px] ${
                    isEditPrimary || isGeneratePrimary || isAssetPrimary
                      ? "border-line-strong bg-surface-2 text-ink"
                      : u.kind === "style"
                        ? "border-line-strong bg-surface-2 text-ink"
                        : "border-line bg-well text-ink-2"
                  }`}
                >
                  {isEditPrimary || isGeneratePrimary ? (
                    <span className="rounded bg-primary px-1 py-0.5 text-[10px] font-semibold text-primary-foreground">
                      主图
                    </span>
                  ) : u.kind === "asset" && u.role !== "Logo" && directIncomingEdges.some((e) => e.from === u.id && !e.dimension) ? (
                    <button
                      type="button"
                      onClick={() => toggleAssetPrimaryRole(u)}
                      title={
                        isAssetPrimary
                          ? "当前为主图（AI 在此图上修改）；点击切为「参考」"
                          : "当前为风格参考（只学风格不入主体）；点击设为「主图」"
                      }
                      className={`cursor-pointer rounded px-1 py-0.5 text-[10px] font-semibold transition ${
                        isAssetPrimary
                          ? "bg-fill-selected text-ink hover:bg-fill-hover"
                          : isAssetRef
                            ? "bg-surface-2 text-ink-2 hover:bg-fill-hover hover:text-ink"
                            : "bg-surface-2 text-muted"
                      }`}
                    >
                      {isAssetPrimary ? "主图" : "参考"}
                    </button>
                  ) : (
                    <Icon
                      className={`h-3 w-3 ${u.kind === "style" ? "text-ink" : "text-muted"}`}
                    />
                  )}
                  <span className="max-w-[150px] truncate">{chipLabel}</span>
                  {u.kind === "generate" && u.directions && u.directions.length > 0 && (
                    <span
                      className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-line bg-well p-0.5"
                      title="选择采用上游探索的哪一张结果作为本轮主图"
                    >
                      {u.directions.map((dir, idx) => {
                        const active = pickedUpstreamDir?.label === dir.label;
                        return (
                          <button
                            key={dir.id || `${dir.label}-${idx}`}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              updateGenerateConstraint(node.id, {
                                upstreamDirectionLabel: dir.label,
                              })
                            }
                            className={`h-4 min-w-[18px] rounded px-1 text-[10px] font-semibold transition ${
                              active
                                ? "bg-primary text-primary-foreground"
                                : "text-muted hover:bg-fill-hover hover:text-ink"
                            }`}
                          >
                            {dir.label}
                          </button>
                        );
                      })}
                    </span>
                  )}
                  {isDirect && (
                    <button
                      type="button"
                      onClick={() => {
                        for (const edge of directIncomingEdges) {
                          if (edge.from === u.id) removeEdge(u.id, node.id, edge.dimension);
                        }
                      }}
                      title="移除此来源的全部连接"
                      className="ml-0.5 rounded p-0.5 text-muted transition hover:bg-fill-hover hover:text-ink"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              );
            });
          })()
        )}
      </div>

      {/* Supplementary Prompt Input */}
      <textarea
        rows={3}
        value={noteDraft ?? node.note ?? ""}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => setNoteDraft(e.target.value)}
        onBlur={(e) => {
          const note = e.target.value;
          setNoteDraft(null);
          if (note !== (node.note ?? "")) updateGenerateConstraint(node.id, { note });
        }}
        placeholder="想往什么方向探索？可以补充想法..."
        className="nodrag nopan w-full resize-none rounded-xl border border-line bg-well p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted/75 focus:border-primary focus:outline-none"
      />

      </>}
      {/* Explore Dimension Pills with gliding monochrome indicator */}
      <div className="nodrag nopan mt-3.5">
        <div className="mb-2 text-[11.5px] text-muted">探索维度</div>
        <div className="relative flex flex-wrap gap-1.5">
          {dimIndicator.width > 0 && (
            <span
              aria-hidden="true"
              style={{
                transform: `translate3d(${dimIndicator.left}px, ${dimIndicator.top}px, 0)`,
                width: dimIndicator.width,
                height: dimIndicator.height,
              }}
              className={`pointer-events-none absolute top-0 left-0 z-0 rounded-xl bg-primary shadow-[0_2px_10px_-2px_rgba(0,0,0,0.45)] ${
                dimIndicator.ready
                  ? "transition-[transform,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  : ""
              }`}
            />
          )}
          {visibleDimensions.map((d) => {
            const active = dimension === d.id;
            return (
              <button
                key={d.id}
                ref={(el) => {
                  dimBtnRefs.current[d.id] = el;
                }}
                type="button"
                onClick={() => updateGenerateConstraint(node.id, { exploreDimension: d.id })}
                className={`relative z-10 inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-xl border px-3 text-[12px] font-medium transition-[color,border-color,background-color,transform] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] ${
                  active
                    ? "border-transparent bg-transparent text-primary-foreground"
                    : "border-line bg-well/85 text-ink-2 hover:border-line-strong hover:bg-fill-hover hover:text-ink"
                }`}
              >
                {active ? (
                  <Check className="altera-check-pop h-3 w-3 shrink-0" />
                ) : d.id === "breed" ? (
                  <Dna className="h-3 w-3 shrink-0 text-accent-bright" />
                ) : null}
                {d.label}
              </button>
            );
          })}
        </div>
      </div>

      {dimensionControls}

      {/* Bottom Ratio & Direction Count Popover Pills */}
      <div className="nodrag nopan mt-4 grid grid-cols-2 gap-2">
        <Popover.Root open={ratioOpen} onOpenChange={setRatioOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              disabled={!!node.branchBase}
              aria-label="画幅比例"
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-well px-3 text-[12px] text-ink transition hover:border-line-strong"
            >
              <span>画幅：{RATIOS.find((r) => r.id === (node.ratio || ""))?.label || "自适应"}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={6}
              onPointerDown={(e) => e.stopPropagation()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              className="nodrag nopan altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
            >
              {RATIOS.map((r) => (
                <button
                  key={r.id || "auto"}
                  type="button"
                  onClick={() => {
                    updateGenerateConstraint(node.id, { ratio: r.id || undefined });
                    setRatioOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                    (node.ratio || "") === r.id
                      ? "bg-primary text-primary-foreground"
                      : "hover:bg-fill-hover"
                  }`}
                >
                  <span>{r.label}</span>
                  {(node.ratio || "") === r.id && <Check className="h-3 w-3" />}
                </button>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <Popover.Root open={countOpen} onOpenChange={(open) => {
          setCountOpen(open);
          if (open) setCustomCountDraft(String(count));
        }}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label="方向数量"
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-well px-3 text-[12px] text-ink transition hover:border-line-strong"
            >
              <span className="truncate">
                {count} 个方向
                {estimatedUnits(count) > 0 && (
                  <span className="ml-1 text-[10.5px] text-muted">· {costPrefix} {estimatedUnits(count)} 积分</span>
                )}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={6}
              onPointerDown={(e) => e.stopPropagation()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              className="nodrag nopan altera-glass z-50 w-56 rounded-xl border border-line p-1.5 text-xs text-ink"
            >
              {availableUnits !== undefined && affordableMax !== undefined && (
                <div className="mb-1.5 flex items-center justify-between rounded-lg bg-well/90 px-2.5 py-1.5 text-[10.5px] text-ink-2">
                  <span>{unlimitedCredits ? "当前：无限积分" : `剩余 ${formatCreditBalance(availableUnits)}`}</span>
                  <span className="font-medium text-[#c4b5fd]">
                    最多可生 {affordableMax} 个
                  </span>
                </div>
              )}
              {[1, 2, 3, 4, 6, 8, 12].map((n) => {
                const isProOption = n > FREE_MAX_DIRECTIONS;
                const locked = Boolean(tier) && n > maxDirections;
                const est = estimatedUnits(n);
                const overBudget =
                  !locked && !unlimitedCredits && availableUnits !== undefined && est > availableUnits;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-disabled={locked}
                    onClick={() => {
                      if (locked) {
                        showToast(
                          `当前「${tier?.label ?? "免费体验"}」单次最多支持 ${maxDirections} 个方向，请减少本次方向数`,
                        );
                        setCountOpen(false);
                        return;
                      }
                      if (overBudget) {
                        setCountOpen(false);
                        return reportCreditShortfall(`探索 ${n} 个方向`, est, availableUnits);
                      }
                      updateGenerateConstraint(node.id, { directionCount: n });
                      setCountOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                      locked
                        ? "cursor-not-allowed text-muted/65 hover:bg-fill-hover/50"
                        : overBudget
                          ? "text-muted hover:bg-fill-hover"
                        : count === n
                          ? "bg-primary text-primary-foreground"
                          : "hover:bg-fill-hover"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span>{n} 个方向</span>
                      {isProOption && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-medium ${
                            locked
                              ? "bg-fill-selected text-ink"
                              : "bg-fill-selected text-ink-2"
                          }`}
                        >
                          {locked && <Lock className="h-2.5 w-2.5" />}
                          Pro
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] text-muted">
                      {est > 0 && (
                        <span className={overBudget ? "text-amber-300/80" : ""}>
                          {costPrefix} {est} 积分
                        </span>
                      )}
                      {!locked && !overBudget && count === n && (
                        <Check className="h-3 w-3 text-[#d8ccff]" />
                      )}
                    </span>
                  </button>
                );
              })}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customValid) {
                    showToast(`请输入 1 到 ${MAX_DIRECTIONS} 之间的整数`);
                    return;
                  }
                  if (customTierLocked) {
                    showToast(
                      aiConfig.enabled && (!tier || tier.maxDirections > CLOUD_MAX_DIRECTIONS)
                        ? `云端单次最多生成 ${CLOUD_MAX_DIRECTIONS} 个方向`
                        : `当前「${tier?.label ?? "免费体验"}」单次最多支持 ${maxDirections} 个方向，请分批生成`,
                    );
                    return;
                  }
                  if (customOverBudget) {
                    setCountOpen(false);
                    return reportCreditShortfall(`探索 ${parsedCustom} 个方向`, customEst, availableUnits);
                  }
                  updateGenerateConstraint(node.id, { directionCount: parsedCustom });
                  setCountOpen(false);
                }}
                className="mt-1.5 border-t border-line/70 px-1.5 pt-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 text-[10.5px] text-muted">自定义</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_DIRECTIONS}
                    placeholder="数量"
                    value={customCountDraft}
                    onChange={(e) => setCustomCountDraft(e.target.value)}
                    aria-label="自定义方向数量"
                    className="h-7 w-16 rounded-lg border border-line bg-well px-2 text-center text-[12px] text-ink [appearance:textfield] focus:border-primary focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button
                    type="submit"
                    className="h-7 flex-1 rounded-lg bg-primary px-2 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
                  >
                    应用
                  </button>
                </div>
                {customValid && (
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                    {customTierLocked ? (
                      <span className="text-amber-300">
                        免费版单次限 {maxDirections} 个 · 需 Pro
                      </span>
                    ) : customOverBudget && availableUnits !== undefined && affordableMax !== undefined ? (
                      <>
                        <span className="text-amber-300">
                          最多需 {customEst} 积分（差 {customEst - availableUnits} 积分）
                        </span>
                        {affordableMax >= 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomCountDraft(String(affordableMax));
                              updateGenerateConstraint(node.id, { directionCount: affordableMax });
                              setCountOpen(false);
                            }}
                            className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-medium text-amber-200 hover:bg-amber-500/30"
                          >
                            填最大 {affordableMax}
                          </button>
                        )}
                      </>
                    ) : customEst > 0 ? (
                      <span className="text-muted">
                        最多消耗 {customEst} 积分{parsedCustom > 12 ? " · 自动分批生成" : ""}
                      </span>
                    ) : null}
                  </div>
                )}
              </form>
              {tier && maxDirections < MAX_DIRECTIONS && (
                <div className="mt-1 px-1.5 pb-0.5 text-[10px] text-muted">
                  免费版限 {maxDirections} 个 · Pro 按积分不限数量
                </div>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {/* Local vs Cloud Capability Boundary Notice */}
      {!aiConfig.enabled && !node.branchBase && (
        <div className="nodrag nopan mt-3 flex items-center justify-between gap-2 rounded-xl border border-line bg-well/60 px-2.5 py-2 text-[11px] text-ink-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="truncate">
              {effectiveMode === "visual"
                ? "本机滤镜与调色预览（不会生成新场景）"
                : "本机版式与配色预览（不生成新主视觉图）"}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void useCanvasStore.getState().reconnectPlatform()}
            className="shrink-0 font-medium text-accent-bright underline-offset-2 hover:underline"
          >
            重新连接平台
          </button>
        </div>
      )}

      {/* Primary Start Explore CTA */}
      <button
        type="button"
        disabled={disabled}
        onClick={onRun}
        className="nodrag nopan mt-2.5 inline-flex disabled:opacity-40 h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>
          {!aiConfig.enabled && !node.branchBase
            ? effectiveMode === "visual"
              ? "本机滤镜预览"
              : "本机版式预览"
            : "开始探索"}
        </span>
        {aiConfig.enabled && !node.branchBase && estimatedUnits(count) > 0 && (
          <span className="text-[12px] opacity-70">· {costPrefix} {estimatedUnits(count)} 积分</span>
        )}
      </button>
    </div>
  );
}

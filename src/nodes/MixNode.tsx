import { memo, useMemo } from "react";
import {
  Download,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Palette,
  Pencil,
  Shuffle,
  Sparkles,
  Square,
  Type,
} from "lucide-react";
import { collectMixCandidates, resolveMixPicks, type MixCandidate } from "@core/mixEngine.ts";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

type DimKey = "layout" | "palette" | "image" | "copy";

const DIM_META: Record<DimKey, { label: string; icon: typeof Palette }> = {
  layout: { label: "构图 / 底稿", icon: LayoutGrid },
  palette: { label: "配色 / 风格", icon: Palette },
  image: { label: "主画面", icon: ImageIcon },
  copy: { label: "文案", icon: Type },
};

export const MixNode = memo(function MixNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const runMix = useCanvasStore((s) => s.runMix);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);

  const candidates = useMemo(
    () => collectMixCandidates(nodes, edges, node.id),
    [nodes, edges, node.id],
  );
  const resolved = useMemo(
    () => resolveMixPicks(candidates, node.mixPicks),
    [candidates, node.mixPicks],
  );

  const pools = useMemo(() => {
    const layout = candidates.filter((c) => Boolean(c.artwork));
    const palette = candidates.filter((c) =>
      Boolean(c.colors?.length || c.bg || c.moodTags?.length),
    );
    const image = candidates.filter((c) => Boolean(c.image));
    const copy = candidates.filter(
      (c) => c.artwork && c.artwork.mode !== "visual" && Boolean(c.title || c.sub || c.cta),
    );
    return { layout, palette, image, copy };
  }, [candidates]);

  const setPick = (dim: DimKey, key: string) => {
    updateNode(node.id, {
      mixPicks: {
        ...node.mixPicks,
        [dim]: key,
      },
    });
  };

  const shuffleMix = () => {
    const pickNext = (pool: MixCandidate[], current?: string) => {
      if (pool.length <= 1) return current;
      const idx = pool.findIndex((c) => c.key === current);
      return pool[(idx + 1) % pool.length]?.key ?? current;
    };
    updateNode(node.id, {
      mixPicks: {
        layout: pickNext(pools.layout, resolved.layout),
        palette: pickNext(pools.palette, resolved.palette),
        image: pools.image.length > 1 ? pickNext(pools.image, resolved.image) : resolved.image,
        copy: resolved.copy,
      },
    });
  };

  const isRunning = node.status === "running";
  const isVisual = node.artwork?.mode === "visual";
  const isAiFused = Boolean(node.artwork?.isAiGeneratedImage);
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
    ? "AI 融合中…"
    : sourceNodes.length
      ? `已连入 ${sourceNodes.length} 个来源 · N → 1 融合`
      : "N → 1 融合收敛";

  const toolbarActions = node.artwork && (
    <>
      <button
        type="button"
        onClick={() => void runMix(node.id)}
        disabled={isRunning}
        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        <Sparkles className="h-3 w-3" />
        {isAiFused ? "重新融合" : "AI 融合新图"}
      </button>
      <button
        type="button"
        onClick={() =>
          addNodeConnected(node.id, "edit", node.x + (node.width || 360) + 64, node.y)
        }
        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2 transition hover:border-line-strong hover:text-ink"
      >
        <Pencil className="h-3 w-3" />
        转精修编辑
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2 transition hover:border-line-strong hover:text-ink"
      >
        <Download className="h-3 w-3" />
        导出 PNG
      </button>
    </>
  );

  const visibleDims: DimKey[] = isVisual
    ? ["layout", "palette", "image"]
    : ["layout", "palette", "image", "copy"];

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={subtitle}
      toolbarActions={toolbarActions}
      disableEditDialog
      onQuickExtend={() =>
        addNodeConnected(node.id, "edit", node.x + (node.width || 360) + 64, node.y)
      }
      quickExtendTitle="转精修编辑"
    >
      <div className="space-y-2.5 p-2.5">
        {/* Step 1: Connected Upstream Sources Strip */}
        {sourceNodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {sourceNodes.map((src) => (
              <span
                key={src.nodeId}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/80 px-1.5 py-0.5 text-[10px] text-ink-2"
              >
                {src.image ? (
                  <img
                    src={src.image}
                    alt=""
                    className="h-3.5 w-3.5 rounded-[3px] object-cover"
                  />
                ) : src.colors?.length ? (
                  <span className="flex items-center gap-0.5">
                    {src.colors.slice(0, 3).map((c, i) => (
                      <span
                        key={`${c}-${i}`}
                        className="h-2.5 w-2.5 rounded-full border border-white/15"
                        style={{ background: c }}
                      />
                    ))}
                  </span>
                ) : null}
                <span className="max-w-[90px] truncate">{src.shortLabel}</span>
              </span>
            ))}
          </div>
        )}

        {node.artwork ? (
          <div className="space-y-2.5">
            {/* Result Preview */}
            <div className="relative overflow-hidden rounded-[10px] border border-line bg-well">
              <PosterPreview art={node.artwork} />
              <span
                className={`absolute top-2 left-2 rounded-md px-1.5 py-0.5 text-[10px] font-medium backdrop-blur-md ${
                  isAiFused
                    ? "bg-primary text-primary-foreground"
                    : "bg-black/60 text-white/85"
                }`}
              >
                {isAiFused ? "AI 融合新图" : "实时维度预览"}
              </span>
              {node.stale && (
                <span className="absolute top-2 right-2 rounded-md bg-amber-500/85 px-1.5 py-0.5 text-[10px] font-medium text-black">
                  上游已变 · 需重新融合
                </span>
              )}
            </div>

            {/* Lineage & Error feedback */}
            {node.reason && (
              <div className="rounded-lg border border-white/15 bg-white/6 px-2.5 py-1.5 text-[11px] leading-4 text-ink-2">
                {node.reason}
              </div>
            )}
            {node.status === "error" && node.lastRunMeta?.error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] leading-4 text-red-300">
                {node.lastRunMeta.error}
              </div>
            )}

            {/* Step 2: Dimension Source Pickers */}
            <div className="nodrag nopan grid grid-cols-2 gap-1.5">
              {visibleDims.map((dim) => {
                const pool = pools[dim];
                if (!pool.length) return null;
                const meta = DIM_META[dim];
                const Icon = meta.icon;
                const activeKey = resolved[dim] ?? pool[0]?.key ?? "";
                const active = pool.find((c) => c.key === activeKey);
                return (
                  <label
                    key={dim}
                    className="flex flex-col gap-1 rounded-lg border border-line bg-surface-2/80 px-2 py-1.5"
                  >
                    <span className="flex items-center justify-between text-[10px] text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Icon className="h-2.5 w-2.5 text-white/80" />
                        {meta.label}
                      </span>
                      {dim === "palette" && active?.colors?.length ? (
                        <span className="flex items-center gap-0.5">
                          {active.colors.slice(0, 4).map((c, idx) => (
                            <span
                              key={`${c}-${idx}`}
                              className="h-2 w-2 rounded-full border border-white/15"
                              style={{ background: c }}
                            />
                          ))}
                        </span>
                      ) : null}
                    </span>
                    <select
                      aria-label={`选择${meta.label}来源`}
                      value={activeKey}
                      onChange={(e) => setPick(dim, e.target.value)}
                      className="w-full truncate rounded bg-transparent text-[11px] font-medium text-ink focus:outline-none"
                    >
                      {pool.map((c) => (
                        <option key={c.key} value={c.key} className="bg-surface text-ink">
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>

            {/* Optional fusion instruction */}
            <input
              type="text"
              value={node.note ?? ""}
              onChange={(e) => updateNode(node.id, { note: e.target.value })}
              placeholder="可选：补充融合指令（如「保留主体，套用参考图光影」）"
              className="nodrag nopan w-full rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5 text-[11px] text-ink placeholder:text-muted focus:border-white/45 focus:outline-none"
            />

            {/* Primary CTA: Generate Fused Image */}
            {isRunning ? (
              <div className="nodrag nopan flex items-center gap-1.5">
                <div className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/12 px-3 py-2 text-xs font-medium text-ink">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {node.runMessage || "正在融合生成新图…"}
                </div>
                <button
                  type="button"
                  onClick={() => cancelExplore(node.id)}
                  aria-label="停止融合"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-ink-2 hover:text-ink"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void runMix(node.id)}
                className="nodrag nopan flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {isAiFused ? "重新融合生成新图" : "生成融合新图"}
              </button>
            )}

            {/* Step 3: Explicit Next-Step Action Bar */}
            <div className="nodrag nopan grid grid-cols-3 gap-1.5 border-t border-line pt-2">
              <button
                type="button"
                onClick={shuffleMix}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-surface-2/70 px-2 py-1.5 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Shuffle className="h-3 w-3" />
                换一组
              </button>
              <button
                type="button"
                onClick={() =>
                  addNodeConnected(node.id, "edit", node.x + (node.width || 360) + 64, node.y)
                }
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-surface-2/70 px-2 py-1.5 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Pencil className="h-3 w-3" />
                转精修
              </button>
              <button
                type="button"
                onClick={() => void exportNodeImage(node.id, "png")}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-surface-2/70 px-2 py-1.5 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <Download className="h-3 w-3" />
                导出 PNG
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-line bg-well/60 px-4 py-7 text-center">
            <img
              src="/node-icons/mix.png"
              alt="混搭"
              draggable={false}
              className="mb-2.5 h-10 w-10 rounded-xl object-contain shadow-sm"
            />
            <p className="text-xs font-medium text-ink">N → 1 跨稿融合收敛</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              {node.reason ||
                "把 2～4 个「参考图 / 探索 / 配色 / 情绪板」连进来，分配各维度来源后点击「生成融合新图」"}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5 text-[10px] text-ink-2">
              <span className="rounded-md border border-line bg-surface-2 px-2 py-0.5">
                ① 连入参考/探索/配色
              </span>
              <span className="rounded-md border border-line bg-surface-2 px-2 py-0.5">
                ② 选构图+配色来源
              </span>
              <span className="rounded-md border border-line bg-surface-2 px-2 py-0.5">
                ③ 一键融合并导出
              </span>
            </div>
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

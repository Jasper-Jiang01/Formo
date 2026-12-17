import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Pencil, Sparkles, Square } from "lucide-react";
import { collectMixCandidates, resolveMixPicks, type MixCandidate } from "@core/mixEngine.ts";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";
import { ShapeFlipLoader } from "@/components/ui/ShapeFlipLoader.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const MixNode = memo(function MixNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const runMix = useCanvasStore((s) => s.runMix);
  const cancelExplore = useCanvasStore((s) => s.cancelExplore);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const [noteDraft, setNoteDraft] = useState(node.note ?? "");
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
  const basePool = useMemo(
    () => candidates.filter((c) => Boolean(c.artwork)),
    [candidates],
  );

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
      ? `已连入 ${sourceNodes.length} 个来源`
      : "多来源融合";

  const toolbarActions = node.artwork && (
    <>
      <button
        type="button"
        onClick={() => void runMix(node.id)}
        disabled={isRunning}
        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        <Sparkles className="h-3 w-3" />
        {isAiFused ? "重新融合" : "生成融合新图"}
      </button>
      <button
        type="button"
        onClick={() =>
          addNodeConnected(node.id, "series", node.x + (node.width || 360) + 64, node.y)
        }
        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2 py-1 text-amber-200 transition hover:bg-amber-500/20"
      >
        延展整套
      </button>
      <button
        type="button"
        onClick={() =>
          addNodeConnected(node.id, "edit", node.x + (node.width || 360) + 64, node.y)
        }
        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2 transition hover:border-line-strong hover:text-ink"
      >
        <Pencil className="h-3 w-3" />
        转精修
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

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={subtitle}
      toolbarActions={toolbarActions}
    >
      <div className="space-y-2.5 p-2.5">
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
                <span className="max-w-[96px] truncate">{src.shortLabel}</span>
              </span>
            ))}
          </div>
        )}

        {node.artwork ? (
          <div className="space-y-2">
            <div className="relative overflow-hidden rounded-[10px] border border-line bg-well">
              <PosterPreview art={node.artwork} />
              {isRunning && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-canvas/75 backdrop-blur-[3px]">
                  <ShapeFlipLoader variant={2} size="md" />
                  <span className="text-[11.5px] font-medium text-ink">
                    {node.runMessage || "正在融合生成新图…"}
                  </span>
                </div>
              )}
              <span
                className={`absolute top-2 left-2 rounded-md px-1.5 py-0.5 text-[10px] font-medium backdrop-blur-md ${
                  isAiFused
                    ? "bg-white/92 text-[#111110]"
                    : "bg-black/65 text-white/90"
                }`}
              >
                {isAiFused
                  ? "AI 视觉融合（重绘）"
                  : node.artwork.mode === "visual" || node.artwork.nativeSize
                    ? "待 AI 视觉融合"
                    : "本机排版预览"}
              </span>
              {node.stale && (
                <span className="absolute top-2 right-2 rounded-md bg-amber-500/85 px-1.5 py-0.5 text-[10px] font-medium text-black">
                  {activeBaseTag && basePool.length > 1
                    ? `待用底图 ${activeBaseTag} 重新融合`
                    : "输入已变 · 需重新融合"}
                </span>
              )}
            </div>

            {basePool.length > 1 && (
              <div className="nodrag nopan flex flex-wrap items-center gap-1.5">
                <span className="shrink-0 text-[10px] text-muted">底图</span>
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
                            className="h-4 w-4 shrink-0 rounded-[3px] object-cover"
                          />
                        )}
                        <span className="truncate">{pillText}</span>
                      </button>
                    );
                  })}
                </div>
                {isAiFused && node.stale && activeBaseTag && (
                  <span className="ml-auto text-[10px] text-ink-2">
                    已选 {activeBaseTag}，点下方重跑
                  </span>
                )}
              </div>
            )}

            {node.status === "error" && node.lastRunMeta?.error && (
              <div
                role="alert"
                className="nodrag nopan rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-4 text-ink"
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
                    onClick={() => updateNode(node.id, { status: "ready", lastRunMeta: undefined })}
                    className="rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 text-[10.5px] text-ink-2 transition hover:text-ink"
                  >
                    保留本机预览
                  </button>
                </div>
              </div>
            )}

            <input
              type="text"
              spellCheck={false}
              value={noteDraft}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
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
              placeholder="补充融合要求（可选，如「保留主体，换冷绿氛围」）"
              className="nodrag nopan w-full rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5 text-[11px] text-ink placeholder:text-muted focus:border-white/40 focus:outline-none"
            />

            {isRunning ? (
              <div className="nodrag nopan flex items-center gap-1.5">
                <div className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/12 px-3 py-2 text-xs font-medium text-white">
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
                onClick={() => {
                  commitNote(noteDraft);
                  void runMix(node.id);
                }}
                className="nodrag nopan flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {isAiFused && node.stale && activeBaseTag && basePool.length > 1
                  ? `用底图 ${activeBaseTag} 重新融合`
                  : isAiFused
                    ? "重新融合生成新图"
                    : "生成融合新图"}
              </button>
            )}

            <div className="nodrag nopan grid grid-cols-2 gap-1.5 border-t border-line pt-2">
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
            <p className="text-xs font-medium text-ink">多来源融合</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              把参考图、探索、配色或情绪板拖线连进来，一键融合成 1 张新图
            </p>
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

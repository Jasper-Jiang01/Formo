import { Handle, Position } from "@xyflow/react";
import {
  ArrowUpRight,
  Dna,
  Images,
  Layers,
  LayoutGrid,
  Lock,
  Palette,
  Sparkles,
  Sun,
  Type,
  Unlock,
} from "lucide-react";
import { memo, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { dnaImages, dnaSources, extractSixDimensionDna } from "@core/designDeconstruct.ts";
import { quote } from "@core/platform.ts";
import { DNA_DIMENSION_META, type DnaDimension } from "@core/types.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const DnaNode = memo(function DnaNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const images = useCanvasStore(useShallow((s) =>
    [...dnaImages(dnaSources(node.id, s.nodes, s.edges)).values()],
  ));
  const parent = useCanvasStore((s) => {
    const edge = s.edges.find((e) => e.to === node.id && !e.dimension);
    return edge && s.nodes.find((n) => n.id === edge.from && n.kind === "generate");
  });
  const updateNode = useCanvasStore((s) => s.updateNode);
  const aiPlatform = useCanvasStore((s) => s.aiConfig.platform);
  const reference = images.length === 1 ? images[0] : undefined;
  const analyzeCost = useMemo(() => {
    if (!aiPlatform || !images.length) return undefined;
    try {
      return quote(aiPlatform, "vision", images.length).cost;
    } catch {
      return undefined;
    }
  }, [aiPlatform, images.length]);
  const analyzeDna = useCanvasStore((s) => s.analyzeDna);
  const [analyzing, setAnalyzing] = useState(false);
  const runAnalysis = async () => {
    if (analyzing) return;
    setAnalyzing(true);
    try {
      await analyzeDna(node.id);
    } finally {
      setAnalyzing(false);
    }
  };
  const updateAssetDnaTrait = useCanvasStore((s) => s.updateAssetDnaTrait);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const connectedDnaKey = useCanvasStore((s) =>
    s.edges
      .filter((e) => e.from === node.id && e.dimension)
      .map((e) => e.dimension)
      .join(","),
  );
  const connectedDims = useMemo(
    () =>
      new Set<DnaDimension>(connectedDnaKey ? (connectedDnaKey.split(",") as DnaDimension[]) : []),
    [connectedDnaKey],
  );

  const [editingDim, setEditingDim] = useState<DnaDimension | null>(null);
  const [draftValue, setDraftValue] = useState("");

  const hasPopulatedDna = Boolean(node.decomposition && (node.dnaActiveDims?.length ?? 6) > 0);
  const activeDimsSet = useMemo(
    () => (node.dnaActiveDims?.length ? new Set<DnaDimension>(node.dnaActiveDims) : null),
    [node.dnaActiveDims],
  );
  const entries = useMemo(() => {
    if (!hasPopulatedDna) return [];
    const all = extractSixDimensionDna(node);
    return activeDimsSet ? all.filter((e) => activeDimsSet.has(e.id)) : all;
  }, [hasPopulatedDna, node, activeDimsSet]);
  const isVlm = node.decomposition?.source === "vlm";
  const paletteEntry = entries.find((e) => e.id === "palette");
  const swatches = paletteEntry?.swatches?.length
    ? paletteEntry.swatches
    : paletteEntry
      ? (node.colors?.slice(0, 5) ?? node.analyzedColors?.slice(0, 5) ?? [])
      : [];
  const lockedCount = entries.filter((e) => e.locked).length;
  const populated = entries.filter((entry) => entry.summary).length;
  const canAnalyze = images.length > 0 && hasPopulatedDna;
  const titleText = !hasPopulatedDna
    ? "待连入参考图"
    : isVlm || entries.some((entry) => entry.source === "user")
      ? `${populated}/${entries.length} 项`
      : swatches.length ? "已取色" : canAnalyze ? "待分析" : "可手动填写";

  const commitEdit = (dim: DnaDimension) => {
    const trimmed = draftValue.trim();
    setEditingDim(null);
    if (trimmed && trimmed !== entries.find((entry) => entry.id === dim)?.summary) {
      updateAssetDnaTrait(node.id, dim, { summary: trimmed });
    }
  };

  return (
    <NodeFrame
      node={node}
      selected={selected}
      headerRight={
        <div className="flex items-center gap-1.5 text-xs text-node-ink-2">
          {parent?.directions?.length ? (
            <select aria-label="拆解探索方向" className="nodrag nopan rounded-full bg-node-chip px-2.5 py-1 text-node-ink"
              disabled={analyzing || parent.disabled || parent.stale}
              value={node.upstreamDirectionLabel ?? parent.directions.find((d) => !d.error)?.label ?? ""}
              onChange={(event) => updateNode(node.id, { upstreamDirectionLabel: event.target.value })}>
              {parent.directions.map((d) => (
                <option key={d.id} value={d.label} disabled={!!d.error}>方向 {d.label}</option>
              ))}
            </select>
          ) : !analyzing && <span className="rounded-full bg-node-chip px-2.5 py-0.5 text-[11.5px]">{titleText}</span>}
          {lockedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-node-chip px-2 py-0.5 text-[11px] text-node-accent">
              <Lock className="h-3 w-3" />
              {lockedCount}
            </span>
          )}
          {canAnalyze && (
            <button
              type="button"
              disabled={analyzing || node.disabled}
              onClick={(event) => {
                event.stopPropagation();
                void runAnalysis();
              }}
              title={`分析 ${images.length} 张参考图`}
              className={`nodrag nopan inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition disabled:opacity-60 ${isVlm
                ? "bg-node-btn text-node-ink hover:bg-node-btn-hover"
                : "bg-primary text-primary-foreground hover:opacity-90"}`}
            >
              <Sparkles className={`size-3 ${analyzing ? "animate-pulse" : ""}`} />
              {analyzing
                ? "分析中…"
                : `${isVlm ? "重新分析" : "AI 分析"}${analyzeCost ? ` · ${analyzeCost} 积分` : ""}`}
            </button>
          )}
        </div>
      }
      toolbarActions={
        <>
          {swatches.length > 0 && (
            <button
              type="button"
              onClick={() => extractPaletteFromAsset(node.id, swatches, node.lockColor || node.analyzedLock)}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-ink-2 hover:bg-fill-hover hover:text-ink"
            >
              拆出色板
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </>
      }
      details={
        hasPopulatedDna
          ? () => (
              <div className={reference ? "grid gap-6 md:grid-cols-[2fr_3fr]" : ""}>
                {reference && (
                  <img
                    src={reference}
                    alt="上游参考图"
                    className="h-full max-h-96 w-full rounded-xl bg-well object-contain"
                  />
                )}
                <div>
                  <h3 className="mb-4 text-base font-medium">
                    锁定需要保留的设计特征
                    <span className="float-right text-xs text-muted">
                      {titleText}
                    </span>
                  </h3>
                  <p className="mb-3 text-xs leading-relaxed text-muted">
                    色值从原图取样。点击卡片上的「AI 分析」识别风格，双击可手动填写或修改。
                  </p>
                  <div className="space-y-2">
                    {entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={!entry.summary}
                        aria-pressed={entry.locked}
                        className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line bg-well px-4 py-2 text-left hover:bg-fill-hover aria-pressed:border-line-strong"
                        onClick={() =>
                          updateAssetDnaTrait(node.id, entry.id, { locked: !entry.locked })
                        }
                      >
                        {entry.locked ? (
                          <Lock size={16} className="shrink-0 text-jade" />
                        ) : (
                          <Unlock size={16} className="shrink-0 text-muted" />
                        )}
                        <span className="mr-auto shrink-0">{entry.label}</span>
                        {entry.id === "palette" && (
                          <span className="flex overflow-hidden rounded">
                            {swatches.map((color, i) => (
                              <span key={i} className="size-5" style={{ backgroundColor: color }} />
                            ))}
                          </span>
                        )}
                        <span className="min-w-0 break-words text-right text-xs text-ink-2">{entry.summary || (isVlm ? "未识别" : "待填写")}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          : undefined
      }
      disableEditDialog
      widthOverride={Math.max(node.width || 320, 300)}
    >
      <div className="text-node-ink">
        {!hasPopulatedDna ? (
          <div className="px-3 pb-3">
            <div className="rounded-[18px] border border-dashed border-node-border bg-node-dock/80 px-3 py-6 text-center">
              <Dna className="mx-auto mb-2 h-5 w-5 text-node-ink-2" />
              <p className="text-[12px] font-medium text-node-ink">连入主图、参考或探索方向</p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-node-ink-2">
                自动取色，点击「AI 分析」识别画面风格
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-node-border/50 px-4 pb-2.5 pt-0.5">
            {entries.map((entry) => {
              const isConnected = connectedDims.has(entry.id);
              const isEditing = editingDim === entry.id;
              const isPalette = entry.id === "palette";
              const DimIcon =
                entry.id === "palette"
                  ? Palette
                  : entry.id === "composition"
                    ? LayoutGrid
                    : entry.id === "lighting"
                      ? Sun
                      : entry.id === "material"
                        ? Layers
                        : entry.id === "typography"
                          ? Type
                          : Images;
              return (
                <div
                  key={entry.id}
                  className="group/dna relative flex h-[40px] items-center gap-2.5"
                >
                  <DimIcon className="h-4 w-4 shrink-0 text-ink-2" />
                  <span className="shrink-0 text-[14px] font-medium text-ink">{entry.label}</span>

                  <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                    {isPalette && !isEditing && swatches.length > 0 && (
                      <div className="flex h-[14px] w-[70px] shrink-0 overflow-hidden rounded-[4px]">
                        {swatches.slice(0, 5).map((hex, i) => (
                          <span
                            key={`${hex}-${i}`}
                            className="flex-1"
                            title={hex}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    )}

                    {isEditing ? (
                      <input
                        type="text"
                        aria-label={`编辑${entry.label}`}
                        autoFocus
                        value={draftValue}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onChange={(e) => setDraftValue(e.target.value)}
                        onBlur={() => commitEdit(entry.id)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === "Enter") commitEdit(entry.id);
                          if (e.key === "Escape") setEditingDim(null);
                        }}
                        className="nodrag nopan min-w-0 flex-1 rounded-md border border-ink bg-well px-1.5 py-0.5 text-right text-[12px] text-ink outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setDraftValue(entry.summary);
                          setEditingDim(entry.id);
                        }}
                        aria-label={`${entry.label}，${entry.summary || "双击填写"}`}
                        title={entry.summary ? `${entry.summary}，双击修改` : "双击填写"}
                        className={`nodrag nopan min-w-0 truncate text-right text-[13px] transition hover:text-ink ${entry.summary ? "text-ink-2" : "text-muted"}`}
                      >
                        {entry.summary || (
                          <>
                            <span className="group-hover/dna:hidden">{isVlm ? "未识别" : "—"}</span>
                            <span className="hidden group-hover/dna:inline">双击填写</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateAssetDnaTrait(node.id, entry.id, { locked: !entry.locked });
                      }}
                      disabled={!entry.summary}
                      aria-label={entry.locked ? `解锁${entry.label}` : `锁定${entry.label}`}
                      className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md transition ${
                        entry.locked
                          ? "bg-fill-hover text-ink"
                          : "text-muted opacity-0 hover:bg-fill-hover hover:text-ink focus-visible:opacity-100 group-hover/dna:enabled:opacity-100"
                      }`}
                    >
                      {entry.locked ? (
                        <Lock className="h-2.5 w-2.5" />
                      ) : (
                        <Unlock className="h-2.5 w-2.5" />
                      )}
                    </button>
                  </div>

                  <Handle
                    id={`dna:${entry.id}`}
                    type="source"
                    position={Position.Right}
                    isConnectableStart={Boolean(entry.summary)}
                    title={entry.summary ? `拖出「${entry.label}」（${DNA_DIMENSION_META[entry.id].hint}）` : "先填写或分析此项"}
                    style={isConnected && entry.summary ? {
                      backgroundColor: entry.color,
                      borderColor: entry.color,
                      boxShadow: `0 0 0 3px ${entry.color}30`,
                    } : undefined}
                    className={`altera-handle !-right-[17px] ${entry.summary ? "!cursor-crosshair" : "!cursor-default !border-dashed !border-line-strong"}`}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

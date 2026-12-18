import { Handle, Position } from "@xyflow/react";
import {
  ArrowUpRight,
  Dna,
  Lock,
  Pencil,
  Unlock,
} from "lucide-react";
import { memo, useMemo, useState } from "react";
import { extractSixDimensionDna } from "@core/designDeconstruct.ts";
import { DNA_DIMENSION_META, type DnaDimension } from "@core/types.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const DnaNode = memo(function DnaNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateAssetDnaTrait = useCanvasStore((s) => s.updateAssetDnaTrait);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const connectedDnaKey = useCanvasStore((s) =>
    s.edges
      .filter((e) => e.from === node.id && e.dimension)
      .map((e) => e.dimension)
      .join(","),
  );
  const wholeConnectedCount = useCanvasStore(
    (s) => s.edges.filter((e) => e.from === node.id && !e.dimension).length,
  );
  const connectedDims = useMemo(
    () =>
      new Set<DnaDimension>(
        connectedDnaKey ? (connectedDnaKey.split(",") as DnaDimension[]) : [],
      ),
    [connectedDnaKey],
  );

  const [editingDim, setEditingDim] = useState<DnaDimension | null>(null);
  const [draftValue, setDraftValue] = useState("");

  const hasPopulatedDna = Boolean(
    node.decomposition && (node.dnaActiveDims?.length ?? 6) > 0,
  );
  const activeDimsSet = useMemo(
    () =>
      node.dnaActiveDims?.length
        ? new Set<DnaDimension>(node.dnaActiveDims)
        : null,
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
      ? node.colors?.slice(0, 5) ?? node.analyzedColors?.slice(0, 5) ?? []
      : [];
  const lockedCount = entries.filter((e) => e.locked).length;
  const titleText = !hasPopulatedDna
    ? "待连入来源"
    : node.name || node.decomposition?.palette.name || `已提取 ${entries.length} 项基因`;

  const commitEdit = (dim: DnaDimension) => {
    const trimmed = draftValue.trim();
    setEditingDim(null);
    if (trimmed) {
      updateAssetDnaTrait(node.id, dim, { summary: trimmed });
    }
  };

  return (
    <NodeFrame
      node={node}
      selected={selected}
      subtitle={titleText}
      headerRight={
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[9.5px] font-medium text-ink-2">
          {isVlm ? "风格基因卡" : "风格卡"}
        </span>
      }
      toolbarActions={
        swatches.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              extractPaletteFromAsset(node.id, swatches, node.lockColor || node.analyzedLock)
            }
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <span>拆出色板</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        ) : undefined
      }
      disableEditDialog
      widthOverride={Math.max(node.width || 320, 300)}
    >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="space-y-2 bg-well/90 p-2.5 text-ink"
        >
          {/* Status Summary Strip */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-accent/15 text-accent-bright">
                <Dna className="h-3 w-3" />
              </span>
              <span className="text-[11px] font-semibold text-ink">可借用的风格要素</span>
              {lockedCount > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-200">
                  <Lock className="h-2.5 w-2.5" />
                  锁 {lockedCount}
                </span>
              )}
            </div>
            <span className="text-[10px] text-muted">
              {connectedDims.size > 0
                ? `已单维移植 ${connectedDims.size} 项`
                : wholeConnectedCount > 0
                  ? `已整卡连出 ${wholeConnectedCount} 处`
                  : "可整卡或单维拖线"}
            </span>
          </div>

          {/* Empty State vs Populated Gene Cards */}
          {!hasPopulatedDna ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface/50 px-3 py-5 text-center">
              <p className="text-[11.5px] font-medium text-ink">尚未连入来源</p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted">
                从参考图整卡连入以提取全部 6 维基因，或拖动参考图右侧的单维圆点（如配色、光影）仅同步指定维度。
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
            {entries.map((entry) => {
              const isConnected = connectedDims.has(entry.id);
              const isEditing = editingDim === entry.id;
              const isPalette = entry.id === "palette";
              return (
                <div
                  key={entry.id}
                  className={`group/dna relative rounded-xl border transition ${
                    isConnected
                      ? "border-accent/45 bg-accent/[0.08]"
                      : entry.locked
                        ? "border-amber-400/35 bg-amber-500/[0.05]"
                        : "border-line/80 bg-surface/85 hover:border-line-strong hover:bg-surface"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="absolute top-2 bottom-2 left-1.5 w-[3px] rounded-full"
                    style={{
                      backgroundColor: entry.color,
                      opacity: isConnected || entry.locked ? 1 : 0.78,
                    }}
                  />

                  <div className="py-1.5 pl-3.5 pr-4">
                    <div className="flex items-center gap-1.5">
                      <span className="w-7 shrink-0 text-[10px] font-semibold tracking-wide text-muted">
                        {entry.label}
                      </span>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={draftValue}
                            onChange={(e) => setDraftValue(e.target.value)}
                            onBlur={() => commitEdit(entry.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitEdit(entry.id);
                              if (e.key === "Escape") setEditingDim(null);
                            }}
                            className="nodrag nopan w-full rounded-md border border-accent-bright bg-well px-1.5 py-0.5 text-[10.5px] text-ink outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setDraftValue(entry.summary);
                              setEditingDim(entry.id);
                            }}
                            className="nodrag nopan flex w-full items-center gap-1 truncate text-left text-[11px] font-medium text-ink transition hover:text-accent-bright"
                          >
                            <span className="truncate">{entry.summary}</span>
                            <Pencil className="h-2.5 w-2.5 shrink-0 text-muted opacity-0 transition group-hover/dna:opacity-70" />
                          </button>
                        )}
                      </div>

                      {isConnected ? (
                        <span
                          className="shrink-0 rounded px-1 py-px text-[9px] font-medium leading-none"
                          style={{
                            backgroundColor: `${entry.color}24`,
                            color: entry.color,
                          }}
                        >
                          已连
                        </span>
                      ) : (
                        <span className="hidden shrink-0 text-[9px] text-muted group-hover/dna:inline">
                          拖线→
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateAssetDnaTrait(node.id, entry.id, { locked: !entry.locked });
                        }}
                        aria-label={entry.locked ? `解锁${entry.label}` : `锁定${entry.label}`}
                        className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded-md transition ${
                          entry.locked
                            ? "bg-amber-400/20 text-amber-200"
                            : "text-muted/55 opacity-60 hover:bg-surface-2 hover:text-ink group-hover/dna:opacity-100"
                        }`}
                      >
                        {entry.locked ? (
                          <Lock className="h-2.5 w-2.5" />
                        ) : (
                          <Unlock className="h-2.5 w-2.5" />
                        )}
                      </button>
                    </div>

                    {isPalette && swatches.length > 0 && (
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <div className="flex h-4.5 flex-1 overflow-hidden rounded-md border border-white/10">
                          {swatches.slice(0, 5).map((hex, i) => (
                            <span
                              key={`${hex}-${i}`}
                              className="flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            extractPaletteFromAsset(
                              node.id,
                              swatches,
                              node.lockColor || node.analyzedLock,
                            );
                          }}
                          className="nodrag nopan inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border border-line bg-well px-1.5 text-[9.5px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                        >
                          <span>拆色板</span>
                          <ArrowUpRight className="h-2.5 w-2.5 text-muted" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Per-Dimension Protruding Right-Edge Source Handle */}
                  <Handle
                    id={`dna:${entry.id}`}
                    type="source"
                    position={Position.Right}
                    title={`拖出「${entry.label}」基因（${DNA_DIMENSION_META[entry.id].hint}）`}
                    style={{
                      backgroundColor: isConnected ? entry.color : "var(--al-surface)",
                      borderColor: entry.color,
                      boxShadow: isConnected ? `0 0 0 3px ${entry.color}30` : undefined,
                    }}
                    className="!-right-[5px] !h-[11px] !w-[11px] !cursor-crosshair !rounded-full !border-2 !transition-transform hover:!scale-125"
                  />
                </div>
              );
            })}
            </div>
          )}

          <p className="px-0.5 text-[9.5px] leading-relaxed text-muted">
            {!hasPopulatedDna
              ? "连入来源后才会解析真实基因，不预填默认风格配置。"
              : entries.length < 6
                ? `当前已同步 ${entries.length}/6 项连入基因；可继续从参考图拖入其他维度或整卡。`
                : "可同时连给多个「探索 / 混搭」节点；拖右侧单行圆点可只借用其中一项。"}
          </p>
        </div>
      </NodeFrame>
  );
});

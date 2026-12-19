import { Handle, Position } from "@xyflow/react";
import {
  ArrowUpRight,
  Dna,
  Images,
  Layers,
  LayoutGrid,
  Lock,
  Palette,
  Sun,
  Type,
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
  const reference = useCanvasStore((s) => {
    const edge = s.edges.find((e) => e.to === node.id);
    const source = edge && s.nodes.find((n) => n.id === edge.from);
    return source?.image || source?.artwork?.image || source?.images?.[0];
  });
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
  const titleText = !hasPopulatedDna
    ? "待连入参考图"
    : `${node.name || node.decomposition?.palette.name || "参考图"}  /  ${entries.length} 项`;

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
        lockedCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-200">
            <Lock className="h-2.5 w-2.5" />
            {lockedCount}
          </span>
        ) : undefined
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
                      {isVlm ? "模型分析" : "本机分析"}
                    </span>
                  </h3>
                  <div className="space-y-2">
                    {entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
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
                        <span className="truncate text-xs text-ink-2">{entry.summary}</span>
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
      <div onPointerDown={(e) => e.stopPropagation()} className="bg-surface text-ink">
        {/* Empty State vs Clean Design Specimen List */}
        {!hasPopulatedDna ? (
          <div className="p-3">
            <div className="rounded-xl border border-dashed border-line-strong bg-well/60 px-3 py-6 text-center">
              <Dna className="mx-auto mb-2 h-5 w-5 text-muted" />
              <p className="text-[12px] font-medium text-ink">连入参考图提取风格</p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                自动提取配色、光影、材质等风格要素，可单独拖线借用
              </p>
            </div>
          </div>
        ) : (
          /* Figma 6-Row Design DNA Table (209:13289) */
          <div className="divide-y divide-line px-4 py-1.5">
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
                    {isPalette && swatches.length > 0 && (
                      <div className="flex h-[14px] w-[70px] shrink-0 overflow-hidden rounded-[4px]">
                        {swatches.slice(0, 5).map((hex, i) => (
                          <span
                            key={`${hex}-${i}`}
                            className="flex-1"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    )}

                    {isEditing ? (
                      <input
                        type="text"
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
                        className="nodrag nopan w-28 rounded-md border border-ink bg-well px-1.5 py-0.5 text-right text-[12px] text-ink outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setDraftValue(entry.summary);
                          setEditingDim(entry.id);
                        }}
                        title="双击修改"
                        className="nodrag nopan min-w-0 truncate text-right text-[13px] text-ink-2 transition hover:text-ink"
                      >
                        {entry.summary}
                      </button>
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
                          ? "bg-amber-400/20 text-amber-200 opacity-100"
                          : "hidden text-muted hover:bg-surface-2 hover:text-ink group-hover/dna:grid"
                      }`}
                    >
                      {entry.locked ? (
                        <Lock className="h-2.5 w-2.5" />
                      ) : (
                        <Unlock className="h-2.5 w-2.5" />
                      )}
                    </button>
                  </div>

                  {/* Per-Dimension Protruding Right-Edge Source Handle (Figma 209:13305) */}
                  <Handle
                    id={`dna:${entry.id}`}
                    type="source"
                    position={Position.Right}
                    title={`拖出「${entry.label}」基因（${DNA_DIMENSION_META[entry.id].hint}）`}
                    style={{
                      backgroundColor: isConnected ? entry.color : "var(--al-surface)",
                      borderColor: isConnected ? entry.color : "#b5b3ad",
                      boxShadow: isConnected ? `0 0 0 3px ${entry.color}30` : undefined,
                    }}
                    className="!-right-[21px] !h-[11px] !w-[11px] !cursor-crosshair !rounded-full !border-2 !transition-transform hover:!scale-125"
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

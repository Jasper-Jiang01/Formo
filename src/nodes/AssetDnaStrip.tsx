import { Handle, Position, useNodeId, useUpdateNodeInternals } from "@xyflow/react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Lock,
  Pencil,
  Sparkles,
  Unlock,
} from "lucide-react";
import { useEffect, useState } from "react";
import { extractSixDimensionDna } from "@core/designDeconstruct.ts";
import { DNA_DIMENSION_META, type CanvasNode, type DnaDimension } from "@core/types.ts";

interface AssetDnaStripProps {
  node: CanvasNode;
  selected: boolean;
  deconstructing: boolean;
  connectedDims: Set<DnaDimension>;
  hasRealColors?: boolean;
  extractingColors?: boolean;
  onOpenColorPanel?: () => void;
  onExtractPalette?: () => void;
  onExtractDna?: () => void;
  onRunDeepDeconstruct: () => void;
  onUpdateTrait: (dim: DnaDimension, patch: { summary?: string; locked?: boolean }) => void;
}

export function AssetDnaStrip({
  node,
  deconstructing,
  connectedDims,
  hasRealColors = false,
  extractingColors = false,
  onOpenColorPanel,
  onExtractPalette,
  onExtractDna,
  onRunDeepDeconstruct,
  onUpdateTrait,
}: AssetDnaStripProps) {
  const [expanded, setExpanded] = useState(false);
  const [editingDim, setEditingDim] = useState<DnaDimension | null>(null);
  const [draftValue, setDraftValue] = useState("");

  const entries = extractSixDimensionDna(node);
  const isOpen = expanded || connectedDims.size > 0;
  const nodeId = useNodeId();
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    if (nodeId) updateNodeInternals(nodeId);
  }, [nodeId, isOpen, updateNodeInternals]);
  const isVlm = node.decomposition?.source === "vlm";
  const paletteEntry = entries.find((e) => e.id === "palette");
  const swatches = paletteEntry?.swatches?.length
    ? paletteEntry.swatches
    : node.analyzedColors?.slice(0, 5) ?? [];

  // Build one clean, human-readable style summary line for the collapsed state
  const summaryParts = entries
    .filter((e) => e.id === "palette" || e.id === "lighting" || e.id === "material")
    .filter((e) => isVlm || e.id === "palette" || e.source === "user")
    .map((e) => e.summary)
    .filter(Boolean)
    .slice(0, 3);

  const commitEdit = (dim: DnaDimension) => {
    const trimmed = draftValue.trim();
    setEditingDim(null);
    if (trimmed) {
      onUpdateTrait(dim, { summary: trimmed });
    }
  };

  return (
    <div
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement | null)?.closest(".react-flow__handle")) e.stopPropagation();
      }}
      className="border-t border-line bg-surface/95 text-ink"
    >
      {/* Collapsed View: 2 clean rows — (1) Color + 1-line style summary, (2) 2 clear non-competing actions */}
      {!isOpen && (
        <div className="relative space-y-2.5 px-3 py-2.5">
          {/* Row 1: Visual summary (color bar + plain-language description) */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenColorPanel?.();
              }}
              aria-label="调整提取色彩"
              title="点击微调这组配色"
              className="nodrag nopan flex h-4 w-[76px] shrink-0 overflow-hidden rounded-full border border-white/15 bg-well transition hover:border-white/35"
            >
              {swatches.length > 0 ? (
                swatches.slice(0, 5).map((hex, i) => (
                  <span
                    key={`${hex}-${i}`}
                    className="flex-1"
                    style={{ backgroundColor: hex }}
                  />
                ))
              ) : (
                <span className="flex-1 bg-surface-2" />
              )}
            </button>
            <p className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2">
              {deconstructing
                ? "正在分析画面风格…"
                : extractingColors
                  ? "正在提取画面配色…"
                  : summaryParts.length > 0
                    ? summaryParts.join(" · ")
                    : "已提取色彩，可展开查看风格要素"}
            </p>
          </div>

          {/* Row 2: Two clear, mutually-distinct actions */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(true);
              }}
              className="nodrag nopan inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <span>选择借用部分</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            </button>

            {onExtractDna ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExtractDna();
                }}
                className="nodrag nopan inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[11px] font-medium text-ink transition hover:border-accent-bright/60 hover:text-accent-bright"
              >
                <span>风格拆解</span>
                <ArrowUpRight className="h-3 w-3 text-muted" />
              </button>
            ) : (
              !isVlm && (
                <button
                  type="button"
                  disabled={deconstructing}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(true);
                    onRunDeepDeconstruct();
                  }}
                  className="nodrag nopan inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[11px] font-medium text-ink transition hover:border-accent-bright/60 hover:text-accent-bright disabled:opacity-50"
                >
                  <Sparkles className={`h-3 w-3 ${deconstructing ? "animate-spin" : ""}`} />
                  <span>{deconstructing ? "分析中…" : "分析风格"}</span>
                </button>
              )
            )}
          </div>

          {/* Collapsed Anchor Handles: preserve any existing DNA wires even when collapsed */}
          <div className="pointer-events-none relative h-0 overflow-visible">
            {entries.map((entry) => (
              <Handle
                key={entry.id}
                id={`dna:${entry.id}`}
                type="source"
                position={Position.Right}
                className="!pointer-events-none !right-0 !-top-6 !h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0"
              />
            ))}
          </div>
        </div>
      )}

      {/* Expanded View: Plain-language "Borrow specific parts" checklist */}
      {isOpen && (
        <div className="bg-well/70 px-3 py-2.5">
          {/* Clean Header */}
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11.5px] font-semibold text-ink">可借用的风格要素</span>
                {connectedDims.size > 0 && (
                  <span className="rounded-md bg-accent/18 px-1.5 py-0.5 text-[9.5px] font-medium text-accent-bright">
                    已连出 {connectedDims.size} 项
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-muted">
                从右侧圆点拖线到「探索 / 混搭」，只借用其中一项
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={deconstructing}
                onClick={(e) => {
                  e.stopPropagation();
                  onRunDeepDeconstruct();
                }}
                aria-label="重新分析画面风格"
                className="nodrag nopan inline-flex h-6 items-center gap-1 rounded-md border border-line bg-surface px-2 text-[10px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-50"
              >
                <Sparkles className={`h-2.5 w-2.5 ${deconstructing ? "animate-spin" : ""}`} />
                {deconstructing ? "分析中" : isVlm ? "重析" : "AI 分析"}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded(false);
                }}
                aria-label="收起风格要素"
                className="nodrag nopan grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-ink"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* 6 Plain-Language Dimension Rows */}
          <div className="space-y-1">
            {entries.map((entry) => {
              const isConnected = connectedDims.has(entry.id);
              const isEditing = editingDim === entry.id;
              const isPalette = entry.id === "palette";
              const pendingVlm = !entry.summary;
              const displaySummary = pendingVlm
                ? deconstructing
                  ? "分析中…"
                  : "未识别，双击填写"
                : entry.summary;

              return (
                <div
                  key={entry.id}
                  className={`group/dna relative rounded-lg border transition ${
                    isConnected
                      ? "border-accent/45 bg-accent/[0.08]"
                      : entry.locked
                        ? "border-amber-400/35 bg-amber-500/[0.05]"
                        : "border-line/70 bg-surface/80 hover:border-line-strong hover:bg-surface"
                  }`}
                >
                  <div className="flex items-center gap-2 py-1.5 pl-2.5 pr-4">
                    <span className="w-7 shrink-0 text-[10.5px] font-medium text-muted">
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
                          className="nodrag nopan w-full rounded border border-accent-bright bg-well px-1.5 py-0.5 text-[10.5px] text-ink outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setDraftValue(pendingVlm ? "" : entry.summary);
                            setEditingDim(entry.id);
                          }}
                          className={`nodrag nopan flex w-full items-center gap-1.5 truncate text-left text-[11px] transition hover:text-accent-bright ${
                            pendingVlm ? "text-muted/75" : "text-ink"
                          }`}
                        >
                          {isPalette && swatches.length > 0 && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenColorPanel?.();
                              }}
                              className="inline-flex h-3 w-12 shrink-0 overflow-hidden rounded-full border border-white/15"
                            >
                              {swatches.slice(0, 5).map((hex, i) => (
                                <span
                                  key={`${hex}-${i}`}
                                  className="flex-1"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </span>
                          )}
                          <span className="truncate">{displaySummary}</span>
                          <Pencil className="h-2.5 w-2.5 shrink-0 text-muted opacity-0 transition group-hover/dna:opacity-70" />
                        </button>
                      )}
                    </div>

                    {isConnected ? (
                      <span className="shrink-0 text-[9.5px] font-medium text-accent-bright">
                        已连
                      </span>
                    ) : (
                      <span className="hidden shrink-0 text-[9.5px] text-muted group-hover/dna:inline">
                        拖线→
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrait(entry.id, { locked: !entry.locked });
                      }}
                      aria-label={entry.locked ? `解锁${entry.label}` : `锁定${entry.label}`}
                      className={`nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded transition ${
                        entry.locked
                          ? "bg-amber-400/20 text-amber-200"
                          : "text-muted/50 opacity-50 hover:bg-surface-2 hover:text-ink group-hover/dna:opacity-100"
                      }`}
                    >
                      {entry.locked ? (
                        <Lock className="h-2.5 w-2.5" />
                      ) : (
                        <Unlock className="h-2.5 w-2.5" />
                      )}
                    </button>
                  </div>

                  {/* Protruding Right-Edge Draggable Source Handle */}
                  <Handle
                    id={`dna:${entry.id}`}
                    type="source"
                    position={Position.Right}
                    title={`拖出「${entry.label}」连到探索或混搭节点（${DNA_DIMENSION_META[entry.id].hint}）`}
                    style={{
                      backgroundColor: isConnected ? entry.color : "var(--al-surface)",
                      borderColor: entry.color,
                      boxShadow: isConnected ? `0 0 0 3px ${entry.color}30` : undefined,
                    }}
                    className="!-right-[5px] !h-[10px] !w-[10px] !cursor-crosshair !rounded-full !border-2 !transition-transform hover:!scale-125"
                  />
                </div>
              );
            })}
          </div>

          {/* Bottom Clean Actions */}
          {(onExtractDna || onExtractPalette) && (
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line/60 pt-2">
              {onExtractPalette ? (
                <button
                  type="button"
                  disabled={!hasRealColors}
                  onClick={(e) => {
                    e.stopPropagation();
                    onExtractPalette();
                  }}
                  className="nodrag nopan inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                >
                  <span>只拆色板</span>
                  <ArrowUpRight className="h-3 w-3 text-muted" />
                </button>
              ) : (
                <span />
              )}
              {onExtractDna && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExtractDna();
                  }}
                  className="nodrag nopan inline-flex h-6 items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-2.5 text-[10.5px] font-medium text-ink transition hover:border-accent-bright/60 hover:text-accent-bright"
                >
                  <span>风格拆解</span>
                  <ArrowUpRight className="h-3 w-3 text-muted" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { Handle, Position, useNodeId, useUpdateNodeInternals } from "@xyflow/react";
import { ChevronDown, ChevronUp, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DNA_DIMENSION_META,
  type DesignDecomposition,
  type DnaDimension,
} from "@core/types.ts";

export type MoodboardDnaDim = "palette" | "composition" | "material" | "mood";

const MOODBOARD_DIMS: { id: MoodboardDnaDim; label: string; color: string; hint: string }[] = [
  {
    id: "palette",
    label: "配色",
    color: DNA_DIMENSION_META.palette.color,
    hint: "拖出配色基因给探索节点（仅传色板与色彩词，不带原图物体）",
  },
  {
    id: "composition",
    label: "构图",
    color: DNA_DIMENSION_META.composition.color,
    hint: "拖出构图基因给探索节点（仅借骨架、重心与留白）",
  },
  {
    id: "material",
    label: "质感",
    color: DNA_DIMENSION_META.material.color,
    hint: "拖出质感与光影基因给探索节点（仅借表面肌理与布光）",
  },
  {
    id: "mood",
    label: "情绪",
    color: DNA_DIMENSION_META.mood.color,
    hint: "拖出情绪氛围基因给探索节点",
  },
];

function summarizeMoodboardDim(decomp: DesignDecomposition, dim: MoodboardDnaDim): string {
  const custom = decomp.dnaTraits?.[dim]?.summary?.trim();
  if (custom) return custom;
  switch (dim) {
    case "palette":
      return decomp.palette.name || "未识别";
    case "composition":
      return decomp.layout.summary || "未识别";
    case "material":
      return [decomp.texture.lighting, decomp.texture.material].filter(Boolean).join(" / ") || "未识别";
    case "mood":
      return decomp.texture.moodTags.slice(0, 3).join(" / ") || decomp.palette.mood || "未识别";
  }
}

interface MoodboardDnaStripProps {
  decomposition?: DesignDecomposition;
  analyzing: boolean;
  connectedDims: Set<DnaDimension>;
  onReanalyze: () => void;
  onUpdateTrait: (dim: MoodboardDnaDim, summary: string) => void;
}

export function MoodboardDnaStrip({
  decomposition,
  analyzing,
  connectedDims,
  onReanalyze,
  onUpdateTrait,
}: MoodboardDnaStripProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [editingDim, setEditingDim] = useState<MoodboardDnaDim | null>(null);
  const [draft, setDraft] = useState("");

  const isOpen = !collapsed || connectedDims.size > 0 || analyzing;
  const nodeId = useNodeId();
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    if (nodeId) updateNodeInternals(nodeId);
  }, [nodeId, isOpen, updateNodeInternals]);
  const isVlm = decomposition?.source === "vlm";
  const swatches = decomposition?.palette.colors.slice(0, 4) ?? [];

  const commitEdit = (dim: MoodboardDnaDim) => {
    const trimmed = draft.trim();
    setEditingDim(null);
    if (trimmed) onUpdateTrait(dim, trimmed);
  };

  return (
    <div
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement | null)?.closest(".react-flow__handle")) e.stopPropagation();
      }}
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement | null)?.closest(".react-flow__handle")) e.stopPropagation();
      }}
      className="nodrag nopan border-t border-node-border/60 bg-node-dock/80 text-node-ink"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          title={isOpen ? "收起四维关键词" : "展开四维关键词（可单维拖线给探索节点）"}
        >
          <Sparkles className="h-3 w-3 shrink-0 text-accent-bright" />
          <span className="text-[10.5px] font-medium text-ink-2">智能分析</span>
          <span
            className={`rounded px-1 py-px text-[9.5px] font-medium ${
              analyzing || isVlm
                ? "bg-accent/15 text-accent-bright"
                : "bg-surface-2 text-muted"
            }`}
          >
            {analyzing ? "分析中…" : isVlm ? "AI 4维" : "本机 4维"}
          </span>
          <span className="ml-auto text-muted">
            {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </span>
        </button>

        {isOpen && (
          <button
            type="button"
            disabled={analyzing}
            onClick={onReanalyze}
            title="重新调用大模型分析四维关键词"
            className="inline-flex h-5 shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-1.5 text-[10px] font-medium text-ink-2 transition hover:border-accent-bright/60 hover:text-accent-bright disabled:opacity-50"
          >
            {analyzing ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <Sparkles className="h-2.5 w-2.5" />
            )}
            重析
          </button>
        )}
      </div>

      {/* Keep handles mounted when collapsed so existing typed wires stay attached */}
      {!isOpen && (
        <div className="relative h-0 overflow-visible">
          {MOODBOARD_DIMS.map((dim) => (
            <Handle
              key={dim.id}
              id={`dna:${dim.id}`}
              type="source"
              position={Position.Right}
              className="!pointer-events-none !right-1 !-top-3 !h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0"
            />
          ))}
        </div>
      )}

      {/* 4 Dimension Rows with per-dimension source Handles */}
      {isOpen && (
        <div className="divide-y divide-line/60 border-t border-line/70">
          {MOODBOARD_DIMS.map((dim) => {
            const isConnected = connectedDims.has(dim.id);
            const isEditing = editingDim === dim.id;
            const summary = decomposition
              ? summarizeMoodboardDim(decomposition, dim.id)
              : analyzing
                ? "AI 正在分析…"
                : "待分析";
            return (
              <div
                key={dim.id}
                title={dim.hint}
                className={`relative flex items-center gap-1.5 py-1.5 pl-2.5 pr-6 text-[11px] transition ${
                  isConnected ? "bg-accent/[0.07]" : "hover:bg-fill-hover/60"
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: dim.color }}
                />
                <span className="w-8 shrink-0 text-[10.5px] font-medium text-ink-2">
                  {dim.label}
                </span>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      type="text"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit(dim.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(dim.id);
                        if (e.key === "Escape") setEditingDim(null);
                      }}
                      className="w-full rounded border border-accent-bright bg-surface px-1.5 py-0.5 text-[10.5px] text-ink outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={!decomposition}
                      onDoubleClick={() => {
                        if (!decomposition) return;
                        setDraft(summary);
                        setEditingDim(dim.id);
                      }}
                      title={decomposition ? `${summary}（双击可手动修改关键词）` : summary}
                      className={`flex w-full items-center gap-1.5 truncate text-left text-[10.5px] transition hover:text-accent-bright ${
                        !decomposition ? "italic text-muted/75" : "text-ink"
                      }`}
                    >
                      {dim.id === "palette" && swatches.length > 0 && (
                        <span className="inline-flex shrink-0 items-center -space-x-0.5">
                          {swatches.map((hex, i) => (
                            <span
                              key={`${hex}-${i}`}
                              className="h-2.5 w-2.5 rounded-full border border-surface"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      )}
                      <span className="truncate">{summary}</span>
                    </button>
                  )}
                </div>

                {/* Independent draggable source handle per dimension */}
                <Handle
                  id={`dna:${dim.id}`}
                  type="source"
                  position={Position.Right}
                  title={`拖出「${dim.label}」连给探索节点`}
                  style={{
                    backgroundColor: isConnected ? dim.color : "var(--al-surface)",
                    borderColor: dim.color,
                  }}
                  className="!right-1.5 !h-2.5 !w-2.5 !cursor-crosshair !rounded-full !border-2 !transition-transform hover:!scale-125"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

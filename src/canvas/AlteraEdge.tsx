import {
  BaseEdge,
  useReactFlow,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import { useEffect } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { DNA_DIMENSION_META, type DnaDimension } from "@core/types.ts";

export interface AlteraEdgeData extends Record<string, unknown> {
  from: number;
  to: number;
  paused: boolean;
  active: boolean;
  /** Downstream node is generating — animate data flow along the wire */
  flowing?: boolean;
  originLabel?: string;
  groupLabel?: string;
  /** Optional Design DNA dimension transplanted along this edge */
  dimension?: DnaDimension;
}

export type AlteraFlowEdge = Edge<AlteraEdgeData>;

export function AlteraEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps<AlteraFlowEdge>) {
  const { fitView } = useReactFlow();
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const hovered = useCanvasStore((s) => s.hoveredEdge?.id === id);
  const clearHoveredEdge = useCanvasStore((s) => s.clearHoveredEdge);

  useEffect(() => {
    return () => clearHoveredEdge(id);
  }, [clearHoveredEdge, id]);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const paused = Boolean(data?.paused);
  const flowing = !paused && Boolean(data?.flowing);
  const active = !paused && Boolean(data?.active || selected || flowing || hovered);
  const dnaMeta = data?.dimension ? DNA_DIMENSION_META[data.dimension] : undefined;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={`altera-wire ${active ? "altera-wire-active" : ""} ${flowing ? "altera-wire-flow" : ""}`}
        style={{
          stroke: paused
            ? "var(--al-wire-idle)"
            : dnaMeta
              ? dnaMeta.color
              : active
                ? "var(--al-wire-active)"
                : "var(--al-wire-idle)",
          strokeWidth: active ? 2.2 : dnaMeta ? 1.8 : 1.75,
          strokeDasharray: paused ? "5 5" : flowing ? "6 6" : undefined,
          opacity: paused ? 0.35 : active ? 1 : dnaMeta ? 0.85 : 0.82,
        }}
      />
      {active && data?.originLabel && (
        <EdgeLabelRenderer>
          <button
            type="button"
            title="定位来源节点"
            onClick={(e) => {
              e.stopPropagation();
              useCanvasStore.getState().selectNode(data.from);
              void fitView({
                nodes: [{ id: String(data.from) }],
                duration: 200,
                padding: 0.16,
                maxZoom: 1,
              });
            }}
            className="pointer-events-auto nodrag nopan absolute rounded-full border border-accent/30 bg-surface px-2.5 py-0.5 text-[11px] font-medium text-accent-bright shadow-[var(--al-shadow-float)] transition hover:border-accent-bright"
            style={{
              transform:
                "translate(-50%,-100%) translate(" + labelX + "px," + (labelY - 14) + "px)",
            }}
          >
            {data.originLabel}
          </button>
        </EdgeLabelRenderer>
      )}
      {!selected && dnaMeta && !data?.originLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "none",
              borderColor: active ? dnaMeta.color : undefined,
            }}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface/95 px-2 py-0.5 text-[10.5px] font-medium text-ink shadow-sm backdrop-blur-md transition"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: dnaMeta.color }}
            />
            {dnaMeta.label}
          </div>
        </EdgeLabelRenderer>
      )}
      {!selected && data?.groupLabel && !data.originLabel && !dnaMeta && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "none",
            }}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
              active
                ? "border-accent-bright/45 bg-surface/95 text-ink backdrop-blur-md"
                : "border-line bg-surface/90 text-ink-2 backdrop-blur-md"
            }`}
          >
            {data.groupLabel}
          </div>
        </EdgeLabelRenderer>
      )}
      {selected && data && !data.originLabel && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeEdge(data.from, data.to, data.dimension);
            }}
            title="断开连线"
            aria-label="断开连线"
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="nodrag nopan grid h-5 w-5 place-items-center rounded-full border border-line-strong bg-surface text-muted shadow-md transition hover:border-rose-400 hover:bg-rose-500 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

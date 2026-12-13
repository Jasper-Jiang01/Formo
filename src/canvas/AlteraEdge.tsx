import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import { useCanvasStore } from "@/store/canvasStore.ts";

export interface AlteraEdgeData extends Record<string, unknown> {
  from: number;
  to: number;
  paused: boolean;
  active: boolean;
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
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const paused = Boolean(data?.paused);
  const active = !paused && Boolean(data?.active || selected);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={`altera-wire ${active ? "altera-wire-active" : ""}`}
        style={{
          stroke: paused
            ? "var(--al-wire-idle)"
            : active
              ? "var(--al-wire-active)"
              : "var(--al-wire-idle)",
          strokeWidth: active ? 2.4 : 1.75,
          strokeDasharray: paused ? "5 5" : undefined,
          opacity: paused ? 0.35 : active ? 1 : 0.72,
        }}
      />
      {selected && data && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeEdge(data.from, data.to);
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

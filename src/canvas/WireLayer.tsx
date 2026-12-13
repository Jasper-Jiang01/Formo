import type { CanvasEdge, CanvasNode } from "@core/types.ts";

interface WireLayerProps {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedIds: number[];
}

function approxHeight(n: CanvasNode): number {
  if (n.kind === "generate") return (n.directions?.length ?? 0) >= 3 ? 290 : 280;
  if (n.kind === "edit") return 280;
  if (n.kind === "asset" || n.kind === "brief" || n.kind === "style") return 190;
  return 115;
}

export function WireLayer({ nodes, edges, selectedIds }: WireLayerProps) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const selected = new Set(selectedIds);

  return (
    <svg className="pointer-events-none absolute h-px w-px overflow-visible">
      {edges.map((edge, idx) => {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to) return null;

        const incoming = edges.filter((e) => e.to === edge.to);
        const slotIndex = incoming.findIndex((e) => e.from === edge.from);
        const x1 = from.x + from.width;
        const y1 = from.y + approxHeight(from) / 2;
        const x2 = to.x;
        const y2 = to.y + (approxHeight(to) * (slotIndex + 1)) / (incoming.length + 1);
        const dx = Math.max(54, Math.abs(x2 - x1) * 0.45);
        const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

        const paused = Boolean(from.disabled || to.disabled);
        const active = !paused && (selected.has(from.id) || selected.has(to.id));

        return (
          <path
            key={`${edge.from}-${edge.to}-${idx}`}
            d={d}
            fill="none"
            stroke={paused ? "var(--al-wire-idle)" : active ? "var(--al-accent-bright)" : "var(--al-wire-idle)"}
            strokeWidth={active ? 2.4 : 1.75}
            strokeDasharray={paused ? "5 5" : undefined}
            opacity={paused ? 0.35 : active ? 1 : 0.72}
            className={`altera-wire ${active ? "altera-wire-active" : ""}`}
          />
        );
      })}
    </svg>
  );
}

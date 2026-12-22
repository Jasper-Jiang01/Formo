import { getBezierPath, useNodesStore, type ConnectionLineComponentProps } from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";
import {
  buildWavyConnectionPath,
  evaluateConnectionConflict,
  type TargetBox,
} from "@core/connectionConflict.ts";
import type { DnaDimension } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

function lerpColor(t: number): string {
  // Interpolate from 墨岩 lavender (#c3baed = 195,186,237) to vivid warning red (#ff4d5a = 255,77,90)
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(195 + (255 - 195) * clamped);
  const g = Math.round(186 + (77 - 186) * clamped);
  const b = Math.round(237 + (90 - 237) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

export function AlteraConnectionLine({
  fromX,
  fromY,
  toX,
  toY,
  fromPosition,
  toPosition,
  fromNode,
  fromHandle,
}: ConnectionLineComponentProps) {
  const fromId = Number(fromNode.id);
  const dimension = fromHandle?.id?.startsWith("dna:")
    ? (fromHandle.id.slice(4) as DnaDimension)
    : undefined;

  const storeNodes = useCanvasStore((s) => s.nodes);
  const storeEdges = useCanvasStore((s) => s.edges);

  const nodeLookup = useNodesStore((s) => s.nodeLookup);
  const targets = useMemo<TargetBox[]>(() => {
    const list: TargetBox[] = [];
    for (const internal of nodeLookup.values()) {
      const id = Number(internal.id);
      if (!Number.isFinite(id) || internal.hidden) continue;
      const w = internal.measured.width ?? 280;
      const h = internal.measured.height ?? 160;
      list.push({
        id,
        x: internal.internals.positionAbsolute.x,
        y: internal.internals.positionAbsolute.y,
        width: w,
        height: h,
      });
    }
    return list;
  }, [nodeLookup]);

  const conflict = evaluateConnectionConflict(
    fromId,
    dimension,
    toX,
    toY,
    targets,
    storeNodes,
    storeEdges,
  );
  const tension = conflict?.tension ?? 0;

  // Drive live wriggling animation only while tension > 0.02
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (tension <= 0.02) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setPhase((p) => p + dt * (7 + tension * 13));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tension > 0.02, Math.round(tension * 4)]);

  // Slight magnetic repulsion push-back right at the conflicting port
  let renderToX = toX;
  let renderToY = toY;
  if (conflict && tension > 0.25) {
    const rx = toX - conflict.portX;
    const ry = toY - conflict.portY;
    const rLen = Math.hypot(rx, ry);
    const push = tension * tension * 12;
    if (rLen > 0.5) {
      renderToX += (rx / rLen) * push;
      renderToY += (ry / rLen) * push;
    } else {
      renderToX -= push;
    }
  }

  const [fallbackPath] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: renderToX,
    targetY: renderToY,
    targetPosition: toPosition,
  });

  const path =
    tension > 0.015
      ? buildWavyConnectionPath(fromX, fromY, renderToX, renderToY, tension, phase)
      : fallbackPath;

  const strokeColor = tension > 0.02 ? lerpColor(Math.min(1, tension * 1.25)) : "var(--al-wire-active)";
  const showBadge = Boolean(
    conflict && (conflict.kind === "duplicate" ? tension > 0.28 : tension > 0.6),
  );

  return (
    <g className="pointer-events-none">
      {/* Soft red repulsion aura under the wriggling wire */}
      {tension > 0.08 && (
        <path
          d={path}
          fill="none"
          stroke="#ff4d5a"
          strokeWidth={4 + tension * 6}
          strokeLinecap="round"
          strokeOpacity={tension * 0.26}
        />
      )}

      {/* Main animated connection wire */}
      <path
        d={path}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2.2 + tension * 1.1}
        strokeLinecap="round"
      />

      {/* Repulsion pulse ring at the conflicting target port */}
      {conflict && tension > 0.22 && (
        <g transform={`translate(${conflict.portX}, ${conflict.portY})`}>
          <circle
            r={9 + tension * 8 + Math.sin(phase * 1.2) * 2.5}
            fill="rgba(255, 77, 90, 0.14)"
            stroke="#ff4d5a"
            strokeWidth={1.6}
            strokeDasharray="4 3"
            strokeOpacity={Math.min(1, tension * 1.1)}
          />
          <circle r={4} fill="#ff4d5a" fillOpacity={Math.min(1, tension * 1.2)} />
        </g>
      )}

      {/* Cursor tip dot */}
      <circle
        cx={renderToX}
        cy={renderToY}
        r={4.5 + tension * 1.2}
        fill={tension > 0.08 ? strokeColor : "var(--al-node-port-bg)"}
        stroke={strokeColor}
        strokeWidth={2}
      />

      {/* Lightweight non-blocking repulsion hint pill near the cursor */}
      {showBadge && conflict && (
        <foreignObject
          x={renderToX - 110}
          y={renderToY - 44}
          width={220}
          height={34}
          className="overflow-visible"
        >
          <div className="flex justify-center">
            <span
              style={{ opacity: Math.min(1, (tension - 0.2) * 2.2) }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-500/50 bg-[#221518]/95 px-3 py-1 text-[11.5px] font-medium text-rose-200 shadow-[0_8px_24px_-4px_rgba(255,77,90,0.4)] backdrop-blur-md"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
              {conflict.label}
            </span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}

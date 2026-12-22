import { connection, inputs, NODE_META } from "./graph.ts";
import { DNA_DIMENSION_META, type DnaDimension, type Kind } from "./types.ts";

export interface ConflictProximity {
  kind: "duplicate" | "incompatible";
  /** 0 = far away / no conflict, 1 = right on top of the conflicting target */
  tension: number;
  portX: number;
  portY: number;
  label: string;
}

export interface TargetBox {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

const DUPLICATE_SENSE_RADIUS = 280;
const INCOMPATIBLE_PORT_RADIUS = 52;

function distanceToBox(px: number, py: number, box: TargetBox): number {
  const dx = Math.max(box.x - px, 0, px - (box.x + box.width));
  const dy = Math.max(box.y - py, 0, py - (box.y + box.height));
  return Math.hypot(dx, dy);
}

/**
 * Evaluate how close the dragging cursor (toX, toY) is to any conflicting target node.
 * Duplicate-category conflicts (e.g. connecting a 2nd palette to a generate node)
 * are sensed from further away so the wire visibly turns red and twists more intensely
 * as the user approaches the target.
 */
export function evaluateConnectionConflict(
  fromId: number,
  dimension: DnaDimension | undefined,
  toX: number,
  toY: number,
  targets: TargetBox[],
  nodes: { id: number; kind: Kind }[],
  edges: { from: number; to: number; dimension?: DnaDimension }[],
): ConflictProximity | null {
  const fromNode = nodes.find((n) => n.id === fromId);
  if (!fromNode) return null;

  let best: ConflictProximity | null = null;

  for (const box of targets) {
    if (box.id === fromId) continue;
    const targetNode = nodes.find((n) => n.id === box.id);
    if (!targetNode) continue;

    // DNA wire dropped directly onto an asset node is a valid transplant
    if (dimension && targetNode.kind === "asset") continue;

    const res = connection(nodes, edges, fromId, box.id, dimension);
    const isDuplicate = "replace" in res && Boolean(res.replace);
    const isIncompatible = "error" in res && Boolean(res.error);
    if (!isDuplicate && !isIncompatible) continue;

    // Skip nodes that have no input port at all (e.g. asset, brief)
    if (!inputs[targetNode.kind].length) continue;

    const portX = box.x;
    const portY = box.y + box.height / 2;
    const distPort = Math.hypot(toX - portX, toY - portY);
    const distBox = distanceToBox(toX, toY, box);
    const dist = isDuplicate ? Math.min(distPort, distBox) : distPort;

    const radius = isDuplicate ? DUPLICATE_SENSE_RADIUS : INCOMPATIBLE_PORT_RADIUS;
    if (dist >= radius) continue;

    const raw = Math.max(0, Math.min(1, 1 - dist / radius));
    // Smooth ramp that intensifies strongly as cursor approaches the port
    const tension = raw * raw * (3 - 2 * raw);

    if (!best || tension > best.tension) {
      const sourceLabel = dimension
        ? DNA_DIMENSION_META[dimension].label
        : NODE_META[fromNode.kind].label;
      best = {
        kind: isDuplicate ? "duplicate" : "incompatible",
        tension,
        portX,
        portY,
        label: isDuplicate
          ? `已有${sourceLabel} · 不可重复连接`
          : res.error || "无法连接到此节点",
      };
    }
  }

  return best;
}

/**
 * Build a cubic-bezier-based SVG path that progressively twists/waves along its normal
 * as `tension` increases from 0 to 1.
 */
export function buildWavyConnectionPath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  tension: number,
  phase: number,
): string {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dist = Math.hypot(dx, dy);
  const ctrlOffset = Math.max(48, Math.min(220, Math.abs(dx) * 0.5 + dist * 0.12));

  const p0x = fromX;
  const p0y = fromY;
  const p1x = fromX + ctrlOffset;
  const p1y = fromY;
  const p2x = toX - ctrlOffset;
  const p2y = toY;
  const p3x = toX;
  const p3y = toY;

  if (tension <= 0.015 || dist < 8) {
    return `M ${p0x.toFixed(1)},${p0y.toFixed(1)} C ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)} ${p3x.toFixed(1)},${p3y.toFixed(1)}`;
  }

  const steps = 44;
  // Wave amplitude & frequency ramp sharply as tension approaches 1
  const amp = (4 + tension * tension * 20) * tension;
  const cycles = 2.2 + tension * 4.6;
  const pts: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;

    const bx = mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x;
    const by = mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y;

    const tx =
      3 * mt2 * (p1x - p0x) + 6 * mt * t * (p2x - p1x) + 3 * t2 * (p3x - p2x);
    const ty =
      3 * mt2 * (p1y - p0y) + 6 * mt * t * (p2y - p1y) + 3 * t2 * (p3y - p2y);
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    // Keep endpoints anchored; weight twisting heavier toward the approaching cursor end
    const envelope = Math.sin(Math.PI * t) * (0.35 + 0.65 * t);
    const primaryWave = Math.sin(t * cycles * Math.PI * 2 - phase);
    const secondaryWave = 0.32 * Math.sin(t * cycles * 2.15 * Math.PI * 2 + phase * 1.6);
    const offset = (primaryWave + secondaryWave) * amp * envelope;

    const x = bx + nx * offset;
    const y = by + ny * offset;
    pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return pts.join(" ");
}

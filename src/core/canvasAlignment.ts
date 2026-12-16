import type { CanvasEdge, CanvasNode } from "./types.ts";
import { estimatedHeight } from "../store/graphHelpers.ts";

export interface NodeBox {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AlignmentGuide {
  orientation: "vertical" | "horizontal";
  pos: number;
  from: number;
  to: number;
}

export interface SmartSnapResult {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
  guides: AlignmentGuide[];
}

export const DEFAULT_GRID_SIZE = 12;
export const DEFAULT_SNAP_THRESHOLD = 10;

function snapToGridValue(value: number, gridSize: number): number {
  return gridSize > 0 ? Math.round(value / gridSize) * gridSize : value;
}

/**
 * Computes Figma/Flora-style magnetic alignment against sibling nodes (edges & centers),
 * falling back to subtle grid snapping when no alignment guide is within threshold.
 */
export function computeSmartSnap(
  dragging: NodeBox,
  others: NodeBox[],
  options: { threshold?: number; gridSize?: number } = {},
): SmartSnapResult {
  const threshold = options.threshold ?? DEFAULT_SNAP_THRESHOLD;
  const gridSize = options.gridSize ?? DEFAULT_GRID_SIZE;

  const dLeft = dragging.x;
  const dCenterX = dragging.x + dragging.width / 2;
  const dRight = dragging.x + dragging.width;
  const dTop = dragging.y;
  const dCenterY = dragging.y + dragging.height / 2;
  const dBottom = dragging.y + dragging.height;

  let bestDx = threshold + 1;
  let snappedX = dragging.x;
  let vGuide: AlignmentGuide | null = null;

  let bestDy = threshold + 1;
  let snappedY = dragging.y;
  let hGuide: AlignmentGuide | null = null;

  for (const other of others) {
    if (other.id === dragging.id) continue;
    const oLeft = other.x;
    const oCenterX = other.x + other.width / 2;
    const oRight = other.x + other.width;
    const oTop = other.y;
    const oCenterY = other.y + other.height / 2;
    const oBottom = other.y + other.height;

    const xPairs: Array<[number, number, number]> = [
      [dLeft, oLeft, oLeft],
      [dCenterX, oCenterX, oCenterX - dragging.width / 2],
      [dRight, oRight, oRight - dragging.width],
      [dLeft, oRight, oRight],
      [dRight, oLeft, oLeft - dragging.width],
    ];
    for (const [dragAnchor, targetAnchor, candidateX] of xPairs) {
      const dist = Math.abs(dragAnchor - targetAnchor);
      if (dist <= threshold && dist < bestDx) {
        bestDx = dist;
        snappedX = Math.round(candidateX);
        vGuide = {
          orientation: "vertical",
          pos: Math.round(targetAnchor),
          from: Math.min(dTop, oTop) - 24,
          to: Math.max(dBottom, oBottom) + 24,
        };
      }
    }

    const yPairs: Array<[number, number, number]> = [
      [dTop, oTop, oTop],
      [dCenterY, oCenterY, oCenterY - dragging.height / 2],
      [dBottom, oBottom, oBottom - dragging.height],
      [dTop, oBottom, oBottom],
      [dBottom, oTop, oTop - dragging.height],
    ];
    for (const [dragAnchor, targetAnchor, candidateY] of yPairs) {
      const dist = Math.abs(dragAnchor - targetAnchor);
      if (dist <= threshold && dist < bestDy) {
        bestDy = dist;
        snappedY = Math.round(candidateY);
        hGuide = {
          orientation: "horizontal",
          pos: Math.round(targetAnchor),
          from: Math.min(dLeft, oLeft) - 24,
          to: Math.max(dRight, oRight) + 24,
        };
      }
    }
  }

  const guides: AlignmentGuide[] = [];
  const didSnapX = vGuide !== null;
  const didSnapY = hGuide !== null;

  if (vGuide) {
    // Re-extend guide bounds using final snapped Y
    vGuide.from = Math.min(vGuide.from, snappedY - 24);
    vGuide.to = Math.max(vGuide.to, snappedY + dragging.height + 24);
    guides.push(vGuide);
  } else {
    snappedX = snapToGridValue(dragging.x, gridSize);
  }

  if (hGuide) {
    hGuide.from = Math.min(hGuide.from, snappedX - 24);
    hGuide.to = Math.max(hGuide.to, snappedX + dragging.width + 24);
    guides.push(hGuide);
  } else {
    snappedY = snapToGridValue(dragging.y, gridSize);
  }

  return {
    x: snappedX,
    y: snappedY,
    snappedX: didSnapX,
    snappedY: didSnapY,
    guides,
  };
}

/**
 * Computes clean left-to-right topological column layout for all free (non-grouped) canvas nodes.
 */
export function computeAutoLayout(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  measuredSizes?: Map<number, { width: number; height: number }>,
): Array<{ id: number; x: number; y: number }> {
  const freeNodes = nodes.filter((n) => n.groupId == null);
  if (!freeNodes.length) return [];

  const byId = new Map(freeNodes.map((n) => [n.id, n]));
  const incoming = new Map<number, number[]>();
  const outgoing = new Map<number, number[]>();
  for (const n of freeNodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    incoming.get(e.to)!.push(e.from);
    outgoing.get(e.from)!.push(e.to);
  }

  // Assign column depth via longest-path BFS with cycle protection
  const col = new Map<number, number>();
  const kindBaseCol = (kind: CanvasNode["kind"]) =>
    kind === "edit" || kind === "export" || kind === "mix" ? 2 : kind === "generate" ? 1 : 0;

  for (const n of freeNodes) {
    col.set(n.id, incoming.get(n.id)!.length === 0 ? kindBaseCol(n.kind) : 0);
  }
  for (let pass = 0; pass < freeNodes.length; pass++) {
    let changed = false;
    for (const e of edges) {
      if (!byId.has(e.from) || !byId.has(e.to)) continue;
      const nextCol = Math.max(col.get(e.from)! + 1, kindBaseCol(byId.get(e.to)!.kind));
      if (nextCol > (col.get(e.to) ?? 0)) {
        col.set(e.to, nextCol);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Compact column indices (0, 1, 2, ...)
  const uniqueCols = Array.from(new Set(col.values())).sort((a, b) => a - b);
  const colIndexMap = new Map(uniqueCols.map((c, idx) => [c, idx]));

  const columns = new Map<number, CanvasNode[]>();
  for (const n of freeNodes) {
    const c = colIndexMap.get(col.get(n.id) ?? 0) ?? 0;
    const list = columns.get(c) ?? [];
    list.push(n);
    columns.set(c, list);
  }

  const COL_GAP = 108;
  const ROW_GAP = 48;
  const START_X = 72;
  const START_Y = 84;

  const sizeOf = (n: CanvasNode) => {
    const m = measuredSizes?.get(n.id);
    return {
      width: Math.max(220, Math.round(m?.width || n.width || 320)),
      height: Math.max(120, Math.round(m?.height || estimatedHeight(n))),
    };
  };

  const results: Array<{ id: number; x: number; y: number }> = [];
  let cursorX = START_X;

  for (let c = 0; c < uniqueCols.length; c++) {
    const list = (columns.get(c) ?? []).slice().sort((a, b) => a.y - b.y || a.id - b.id);
    let cursorY = START_Y;
    let maxColW = 0;
    for (const n of list) {
      const { width, height } = sizeOf(n);
      maxColW = Math.max(maxColW, width);
      results.push({
        id: n.id,
        x: snapToGridValue(cursorX, DEFAULT_GRID_SIZE),
        y: snapToGridValue(cursorY, DEFAULT_GRID_SIZE),
      });
      cursorY += height + ROW_GAP;
    }
    cursorX += maxColW + COL_GAP;
  }

  return results;
}

interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: BoxRect, b: BoxRect, pad = 24): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

/**
 * Places a batch of newly imported cards (up to 3 per row) near `preferredOrigin`
 * while guaranteeing zero overlap with existing canvas nodes.
 */
export function placeNonOverlappingBatch(
  existingNodes: CanvasNode[],
  items: Array<{ width: number; height: number }>,
  preferredOrigin: { x: number; y: number },
  cols = 3,
  colGap = 32,
  rowGap = 40,
): Array<{ x: number; y: number }> {
  if (!items.length) return [];

  const relOffsets: Array<{ dx: number; dy: number; width: number; height: number }> = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowMaxH = 0;
  let totalW = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (i > 0 && i % cols === 0) {
      cursorX = 0;
      cursorY += Math.max(420, rowMaxH) + rowGap;
      rowMaxH = 0;
    }
    relOffsets.push({ dx: cursorX, dy: cursorY, width: item.width, height: item.height });
    cursorX += item.width + colGap;
    totalW = Math.max(totalW, cursorX - colGap);
    rowMaxH = Math.max(rowMaxH, item.height);
  }
  const totalH = cursorY + rowMaxH;

  const occupied: BoxRect[] = existingNodes
    .filter((n) => n.groupId == null)
    .map((n) => ({
      x: n.x,
      y: n.y,
      width: Math.max(220, n.width || 320),
      height: Math.max(120, estimatedHeight(n)),
    }));

  const collidesAt = (ox: number, oy: number) =>
    relOffsets.some((r) => {
      const box: BoxRect = { x: ox + r.dx, y: oy + r.dy, width: r.width, height: r.height };
      return occupied.some((occ) => rectsOverlap(box, occ));
    });

  let chosenX = preferredOrigin.x;
  let chosenY = preferredOrigin.y;

  if (occupied.length > 0 && collidesAt(chosenX, chosenY)) {
    const minX = Math.min(...occupied.map((o) => o.x));
    const minY = Math.min(...occupied.map((o) => o.y));
    const maxX = Math.max(...occupied.map((o) => o.x + o.width));
    const maxY = Math.max(...occupied.map((o) => o.y + o.height));

    const overlappingAtOrigin = occupied.filter((occ) =>
      rectsOverlap({ x: preferredOrigin.x, y: preferredOrigin.y, width: totalW, height: totalH }, occ),
    );
    const localMaxBottom = overlappingAtOrigin.length
      ? Math.max(...overlappingAtOrigin.map((o) => o.y + o.height))
      : maxY;

    const candidates: Array<{ x: number; y: number }> = [
      { x: preferredOrigin.x, y: snapToGridValue(localMaxBottom + 48, DEFAULT_GRID_SIZE) },
      { x: preferredOrigin.x, y: snapToGridValue(maxY + 56, DEFAULT_GRID_SIZE) },
      { x: snapToGridValue(minX, DEFAULT_GRID_SIZE), y: snapToGridValue(maxY + 56, DEFAULT_GRID_SIZE) },
      { x: snapToGridValue(maxX + 64, DEFAULT_GRID_SIZE), y: snapToGridValue(minY, DEFAULT_GRID_SIZE) },
      { x: snapToGridValue(minX - totalW - 64, DEFAULT_GRID_SIZE), y: snapToGridValue(minY, DEFAULT_GRID_SIZE) },
    ];

    const free = candidates.find((c) => !collidesAt(c.x, c.y)) ?? candidates[1]!;
    chosenX = free.x;
    chosenY = free.y;
  }

  return relOffsets.map((r) => ({
    x: Math.round(chosenX + r.dx),
    y: Math.round(chosenY + r.dy),
  }));
}

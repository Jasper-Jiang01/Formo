import type { CanvasNode } from "./types.ts";

export interface GroupBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MiniThumbRect {
  node: CanvasNode;
  left: number;
  top: number;
  width: number;
  height: number;
}

export const GROUP_PAD_X = 24;
export const GROUP_PAD_TOP = 64;
export const GROUP_PAD_BOTTOM = 24;
export const COLLAPSED_BOARD_WIDTH = 360;
export const COLLAPSED_BOARD_HEIGHT = 228;

/**
 * Returns active/all member reference (`asset`) nodes belonging to a moodboard (`style`) container.
 */
export function getGroupMembers(nodes: CanvasNode[], boardId: number): CanvasNode[] {
  return nodes.filter((n) => n.kind === "asset" && n.groupId === boardId);
}

/**
 * Estimates the rendered height of a reference (`asset`) card on the canvas,
 * including its minimal top header label (~28px) and image aspect ratio.
 */
export function estimateAssetCardHeight(node: CanvasNode): number {
  const width = Math.max(node.width || 240, 200);
  if (node.analyzedSize && node.analyzedSize[0] > 0 && node.analyzedSize[1] > 0) {
    const ratio = node.analyzedSize[1] / node.analyzedSize[0];
    const clamped = Math.max(0.45, Math.min(1.5, ratio));
    return Math.round(width * clamped + 32);
  }
  if (node.analyzedRatio) {
    const [w, h] = node.analyzedRatio.split(":").map(Number);
    if (w && h) {
      const clamped = Math.max(0.45, Math.min(1.5, h / w));
      return Math.round(width * clamped + 32);
    }
  }
  return Math.round(width * 0.85 + 32);
}

/**
 * Computes the expanded moodboard container frame enclosing all member `asset` nodes
 * while preserving every member's exact canvas `(x, y)` position.
 */
export function computeGroupBounds(members: CanvasNode[]): GroupBounds {
  if (!members.length) {
    return { x: 0, y: 0, width: 420, height: 280 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of members) {
    const w = Math.max(m.width || 240, 320);
    const h = estimateAssetCardHeight(m);
    if (m.x < minX) minX = m.x;
    if (m.y < minY) minY = m.y;
    if (m.x + w > maxX) maxX = m.x + w;
    if (m.y + h > maxY) maxY = m.y + h;
  }

  return {
    x: Math.round(minX - GROUP_PAD_X),
    y: Math.round(minY - GROUP_PAD_TOP),
    width: Math.max(380, Math.round(maxX - minX + GROUP_PAD_X * 2)),
    height: Math.max(240, Math.round(maxY - minY + GROUP_PAD_TOP + GROUP_PAD_BOTTOM)),
  };
}

/**
 * Projects member `asset` nodes' spatial arrangement into a compact proportional
 * thumbnail map for the collapsed moodboard summary card (`04.03.06`).
 */
export function computeCollapsedPreviewLayout(
  members: CanvasNode[],
  boxW: number,
  boxH: number,
): MiniThumbRect[] {
  if (!members.length || boxW <= 0 || boxH <= 0) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const rects = members.map((node) => {
    const w = Math.max(node.width || 240, 320);
    const h = estimateAssetCardHeight(node);
    if (node.x < minX) minX = node.x;
    if (node.y < minY) minY = node.y;
    if (node.x + w > maxX) maxX = node.x + w;
    if (node.y + h > maxY) maxY = node.y + h;
    return { node, x: node.x, y: node.y, w, h };
  });

  const spanW = Math.max(1, maxX - minX);
  const spanH = Math.max(1, maxY - minY);
  const scale = Math.min(boxW / spanW, boxH / spanH);
  const usedW = spanW * scale;
  const usedH = spanH * scale;
  const offsetX = (boxW - usedW) / 2;
  const offsetY = (boxH - usedH) / 2;

  return rects.map((r) => ({
    node: r.node,
    left: Math.round(offsetX + (r.x - minX) * scale),
    top: Math.round(offsetY + (r.y - minY) * scale),
    width: Math.max(22, Math.round(r.w * scale)),
    height: Math.max(20, Math.round(r.h * scale)),
  }));
}

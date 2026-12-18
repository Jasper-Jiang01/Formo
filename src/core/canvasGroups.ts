import { estimateAssetCardHeight, getGroupMembers } from "./moodboard.ts";
import type { CanvasGroup, CanvasNode } from "./types.ts";

export interface SectionBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Shared by the card and by starter graphs that position a downstream node.
export const EXPLORATION_CARD_WIDTH = 752;

export const SECTION_PAD_X = 28;
export const SECTION_PAD_TOP = 54;
export const SECTION_PAD_BOTTOM = 28;
export const COLLAPSED_SECTION_WIDTH = 300;
export const COLLAPSED_SECTION_HEIGHT = 76;

export function estimateNodeSize(node: CanvasNode): { width: number; height: number } {
  if (node.kind === "asset") {
    const width = Math.max(node.width || 240, 220);
    return { width, height: estimateAssetCardHeight(node) + 32 };
  }
  if (node.kind === "style") {
    return {
      width: Math.max(node.width || 320, 260),
      height: Math.max(node.height || 240, 220),
    };
  }
  if (node.kind === "generate") {
    const width = Math.max(node.width || 0, EXPLORATION_CARD_WIDTH);
    const hasDirs = (node.directions?.length ?? 0) > 0;
    return { width, height: hasDirs ? 540 : 420 };
  }
  if (node.kind === "palette") {
    return { width: Math.max(node.width || 396, 260), height: 210 };
  }
  if (node.kind === "brief") {
    return { width: Math.max(node.width || 340, 280), height: 240 };
  }
  if (node.kind === "edit") {
    return { width: Math.max(node.width || 300, 260), height: 390 };
  }
  return { width: Math.max(node.width || 260, 220), height: 220 };
}

/**
 * Expand group membership to include moodboard child `asset` nodes whenever a `style` container is in the group.
 */
export function expandGroupNodeIds(nodes: CanvasNode[], nodeIds: readonly number[]): number[] {
  const idSet = new Set<number>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const id of nodeIds) {
    const node = byId.get(id);
    if (!node) continue;
    idSet.add(id);
    if (node.kind === "style") {
      for (const child of getGroupMembers(nodes, id)) {
        idSet.add(child.id);
      }
    }
  }
  return [...idSet];
}

export function computeCanvasGroupBounds(nodes: CanvasNode[], group: CanvasGroup): SectionBounds {
  if (group.collapsed && typeof group.x === "number" && typeof group.y === "number") {
    return {
      x: group.x,
      y: group.y,
      width: COLLAPSED_SECTION_WIDTH,
      height: COLLAPSED_SECTION_HEIGHT,
    };
  }
  const expandedIds = new Set(expandGroupNodeIds(nodes, group.nodeIds));
  const members = nodes.filter((n) => expandedIds.has(n.id));
  if (!members.length) {
    return {
      x: group.x ?? 0,
      y: group.y ?? 0,
      width: COLLAPSED_SECTION_WIDTH,
      height: 200,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of members) {
    const { width, height } = estimateNodeSize(m);
    if (m.x < minX) minX = m.x;
    if (m.y < minY) minY = m.y;
    if (m.x + width > maxX) maxX = m.x + width;
    if (m.y + height > maxY) maxY = m.y + height;
  }

  return {
    x: Math.round(minX - SECTION_PAD_X),
    y: Math.round(minY - SECTION_PAD_TOP),
    width: Math.max(320, Math.round(maxX - minX + SECTION_PAD_X * 2)),
    height: Math.max(180, Math.round(maxY - minY + SECTION_PAD_TOP + SECTION_PAD_BOTTOM)),
  };
}

/**
 * Remove deleted node IDs from all groups and drop groups with no remaining members.
 */
export function pruneGroupsForNodes(groups: CanvasGroup[], nodes: CanvasNode[]): CanvasGroup[] {
  if (!groups.length) return groups;
  const existing = new Set(nodes.map((n) => n.id));
  let changed = false;
  const next: CanvasGroup[] = [];
  for (const g of groups) {
    const kept = g.nodeIds.filter((id) => existing.has(id));
    if (kept.length !== g.nodeIds.length) changed = true;
    if (kept.length === 0) {
      changed = true;
      continue;
    }
    next.push(kept.length === g.nodeIds.length ? g : { ...g, nodeIds: kept });
  }
  return changed ? next : groups;
}

/**
 * Returns all node IDs hidden because they belong to a collapsed CanvasGroup.
 */
export function collapsedSectionMemberIds(groups: CanvasGroup[], nodes: CanvasNode[]): Set<number> {
  const hidden = new Set<number>();
  for (const g of groups) {
    if (!g.collapsed) continue;
    for (const id of expandGroupNodeIds(nodes, g.nodeIds)) {
      hidden.add(id);
    }
  }
  return hidden;
}

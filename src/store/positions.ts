import { computeGroupBounds } from "../core/moodboard.ts";
import type { CanvasNode } from "../core/types.ts";
import { selectNodes } from "./graphIndex.ts";

type Position = Pick<CanvasNode, "id" | "x" | "y">;

// A drag changes geometry only. Consumers that never read coordinates or sizes
// can keep their last content snapshot. Always point to the base, never a chain.
const content = new WeakMap<CanvasNode[], CanvasNode[]>();
export function contentNodes(nodes: CanvasNode[]): CanvasNode[] {
  return content.get(nodes) ?? nodes;
}

// A drag can report the group and its children together. Explicit coordinates
// win, and the group's delta is applied exactly once to each remaining child.
export function moveCards(nodes: CanvasNode[], updates: Position[]) {
  if (!updates.length) return nodes;
  const { byId, members } = selectNodes(nodes);
  const positions = new Map(updates.map((p) => [p.id, p]));
  const changed = new Map<number, CanvasNode>();
  const resized = new Set<number>();
  for (const [id, update] of positions) {
    const node = byId.get(id);
    if (!node || !Number.isFinite(update.x) || !Number.isFinite(update.y)) continue;
    const x = Math.round(update.x);
    const y = Math.round(update.y);
    if (node.x === x && node.y === y) continue;
    changed.set(id, { ...node, x, y });
    if (node.kind === "style") {
      for (const member of members.get(id) ?? []) {
        if (!positions.has(member.id))
          changed.set(member.id, { ...member, x: member.x + x - node.x, y: member.y + y - node.y });
      }
    } else if (node.groupId != null && !positions.has(node.groupId)) {
      resized.add(node.groupId);
    }
  }
  if (!changed.size) return nodes;
  for (const id of resized) {
    const board = byId.get(id);
    const group = members.get(id);
    if (board?.kind !== "style" || board.collapsed || !group?.length) continue;
    const bounds = computeGroupBounds(group.map((n) => changed.get(n.id) ?? n));
    if (bounds.x !== board.x || bounds.y !== board.y ||
        bounds.width !== board.width || bounds.height !== board.height)
      changed.set(id, { ...board, ...bounds });
  }
  const moved = nodes.map((node) => changed.get(node.id) ?? node);
  content.set(moved, contentNodes(nodes));
  return moved;
}

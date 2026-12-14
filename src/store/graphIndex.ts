import type { CanvasEdge, CanvasNode } from "@core/types.ts";

function append<T>(groups: Map<number, T[]>, id: number, value: T) {
  const group = groups.get(id);
  if (group) group.push(value);
  else groups.set(id, [value]);
}

export function indexNodes(nodes: CanvasNode[]) {
  const byId = new Map<number, CanvasNode>();
  const members = new Map<number, CanvasNode[]>();
  const collapsed = new Set<number>();
  for (const n of nodes) {
    byId.set(n.id, n);
    if (n.kind === "asset" && n.groupId != null) append(members, n.groupId, n);
    if (n.kind === "style" && n.collapsed) collapsed.add(n.id);
  }
  return { byId, members, collapsed };
}

export function indexEdges(edges: CanvasEdge[]) {
  const incoming = new Map<number, CanvasEdge[]>();
  const outgoing = new Map<number, CanvasEdge[]>();
  for (const edge of edges) {
    append(incoming, edge.to, edge);
    append(outgoing, edge.from, edge);
  }
  return { incoming, outgoing };
}

// Only use with immutable store snapshots. Keep one entry, so undo history
// does not retain a copy of each index. Moving a node reuses the wire index.
function latest<T, R>(build: (items: T[]) => R) {
  let previous: T[] | undefined;
  let result: R;
  return (items: T[]) => {
    if (items !== previous) {
      result = build(items);
      previous = items;
    }
    return result;
  };
}
export const selectNodes = latest(indexNodes);
export const selectEdges = latest(indexEdges);

export function exploreEdges(nodes: CanvasNode[], edges: CanvasEdge[], id: number) {
  const { byId } = selectNodes(nodes);
  return selectEdges(edges).outgoing.get(id)?.filter((e) => byId.get(e.to)?.kind === "generate") ?? [];
}

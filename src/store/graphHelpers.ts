import type { ExploreMode } from "@core/posterSvg.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";

/**
 * 严格沿入边向上追溯所有已连接且未暂停的上游节点（不偷取画布上未连线的其他节点）
 */
export function collectUpstreamNodes(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  targetId: number,
): CanvasNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<number, number[]>();
  for (const { from, to } of edges) {
    const parents = incoming.get(to) ?? [];
    parents.push(from);
    incoming.set(to, parents);
  }
  const visited = new Set<number>([targetId]);
  const queue: number[] = [targetId];
  const result: CanvasNode[] = [];
  for (const cur of queue) {
    for (const id of incoming.get(cur) ?? []) {
      if (visited.has(id)) continue;
      visited.add(id);
      const src = byId.get(id);
      if (!src || src.disabled) continue;
      result.push(src);
      queue.push(src.id);
    }
  }
  return result;
}

export function isIconColorRepairIntent(brief?: CanvasNode, gen?: CanvasNode): boolean {
  const combined = `${brief?.title || ""} ${brief?.text || ""} ${gen?.note || ""}`.toLowerCase();
  const mentionsIconOrColor = /图标|icon|logo|颜色|配色|改色|调色|色彩|偏色|发灰/.test(combined);
  const mentionsBgOnly = /只改背景|换背景色|背景颜色/.test(combined);
  return mentionsIconOrColor && !mentionsBgOnly;
}

export function inferExploreMode(brief?: CanvasNode, gen?: CanvasNode): ExploreMode {
  const combined = `${brief?.title || ""} ${brief?.text || ""} ${gen?.note || ""}`.toLowerCase();
  // Explicit no-text / image-repair / icon intent ALWAYS wins so brief text never leaks onto the image
  if (/图标|icon|logo|修复|修图|图片修改|纯图|无字|不要文字|不需要文字|去字|重绘/.test(combined)) {
    return "visual";
  }
  const hasBriefContent = Boolean(
    brief &&
      (brief.title?.trim() ||
        brief.text?.trim() ||
        Object.values(brief.lockedFacts || {}).some((v) => v?.trim())),
  );
  if (!hasBriefContent) return gen?.mode ?? "visual";
  if (gen?.mode) return gen.mode;
  return "poster";
}

export function sourceImage(upstream: CanvasNode[]) {
  const assets = upstream.filter((n) => n.kind === "asset" && n.image);
  return (
    assets.find((n) => n.role === "已有原稿")?.image ??
    assets.find((n) => n.role === "作为主图")?.image
  );
}

// Explicit actions and selections take precedence. Ambiguous targets require selection.
export function chooseNode(
  state: { nodes: CanvasNode[]; selectedIds: number[] },
  eligible: (node: CanvasNode) => boolean,
  id?: number,
) {
  const ids = id === undefined ? state.selectedIds : [id];
  const candidates = state.nodes.filter((n) => (!ids.length || ids.includes(n.id)) && eligible(n));
  return candidates.length === 1 ? candidates[0] : undefined;
}

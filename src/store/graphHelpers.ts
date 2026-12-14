import { needsVisual, noText } from "@core/imageTask.ts";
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
  const note = gen?.note ?? "";
  const content = [brief?.title, brief?.text].join(" ");
  if (gen?.imageTask === "visual" || gen?.imageTask === "style") return "visual";
  if (noText.test(note) || noText.test(content)) return "visual";
  if (gen?.imageTask === "poster" && gen.mode === "poster") return "poster";
  if (needsVisual(note) || needsVisual(content)) return "visual";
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

// Rough on-canvas height. Image cards grow with their ratio; text cards stay compact.
export function estimatedHeight(n: CanvasNode) {
  if (n.kind === "generate") return 520;
  const ratio = n.artwork?.ratio || n.analyzedRatio || (n.kind === "asset" ? "1:1" : "");
  const [w, h] = ratio.split(":").map(Number);
  const media = w && h ? (n.width * h) / w : 0;
  return Math.max(n.kind === "edit" || n.kind === "asset" ? 260 : 200, media + 140);
}

// First free spot below (x, y) that does not cover an existing card.
export function freeSlot(nodes: CanvasNode[], x: number, y: number, width: number, height = 360) {
  const gap = 32;
  let top = y;
  for (let pass = 0; pass < 50; pass++) {
    const hit = nodes.find(
      (n) =>
        x < n.x + n.width + gap &&
        n.x < x + width + gap &&
        top < n.y + estimatedHeight(n) + gap &&
        n.y < top + height + gap,
    );
    if (!hit) return top;
    top = hit.y + estimatedHeight(hit) + gap;
  }
  return top;
}

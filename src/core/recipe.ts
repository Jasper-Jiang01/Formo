import { template } from "./graph.ts";
import type { AlteraRecipeFile, CanvasEdge, CanvasNode } from "./types.ts";

/**
 * Local-First .altera.json 配方序列化：
 * 通过 graph.ts 的正白名单剥离私人文案与原图，只保留可复用的结构、连线与设计规则。
 */
export function buildRecipeFile(
  name: string,
  nodes: CanvasNode[],
  edges: CanvasEdge[],
): AlteraRecipeFile {
  const normalized = nodes.map((n) => ({
    id: n.id,
    kind: n.kind,
    x: n.x,
    y: n.y,
    count: n.directions?.length,
  }));
  const sanitized = template(normalized, edges);
  return {
    schema: "altera.recipe.v1",
    name,
    exportedAt: new Date().toISOString(),
    nodes: sanitized.nodes,
    edges: sanitized.edges,
  };
}

export function downloadRecipeJson(recipe: AlteraRecipeFile): void {
  const blob = new Blob([JSON.stringify(recipe, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${recipe.name.replace(/\s+/g, "-") || "altera"}.altera.json`;
  a.click();
  URL.revokeObjectURL(url);
}

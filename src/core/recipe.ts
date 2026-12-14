import { template, inputs, inputLimit } from "./graph.ts";
import type { AlteraRecipeFile, CanvasEdge, CanvasNode } from "./types.ts";

/**
 * Local-First .altera.json 配方序列化：
 * 通过 graph.ts 的正白名单剥离私人文案与原图，只保留可复用的结构、连线与设计规则。
 */
const ratios = ["3:4", "1:1", "16:9", "9:16"];
const layouts = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
const roles = ["作为主图", "Logo", "已有原稿", "只作参考"];
const strengths = ["轻微借鉴", "适中融合", "高度贴合"];

function encode(options: string[], value?: string) {
  const index = options.indexOf(value || "");
  return index < 0 ? undefined : index;
}

export function decodeConfiguration(n: AlteraRecipeFile["nodes"][number]): Partial<CanvasNode> {
  const structure = n.layouts?.map((i) => layouts[i]!).filter(Boolean);
  if (n.kind === "asset") return { role: roles[n.role ?? 3] || "只作参考" };
  if (n.kind === "style") return { strength: strengths[n.strength ?? 1] };
  if (n.kind !== "generate" && n.kind !== "layout") return {};
  return {
    ratio: ratios[n.ratio ?? 0],
    layouts: structure?.length ? structure : layouts.slice(0, 3),
    directionCount: n.count || 3,
    mode: n.mode,
    typography: n.typography,
  };
}

type GraphNode = Pick<CanvasNode, "id" | "kind" | "x" | "y">;
export function validGraph(nodes: GraphNode[], edges: CanvasEdge[], workspace = false): boolean {
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return false;
  const ids = new Map<number, GraphNode>();
  for (const n of nodes) {
    if (
      !n ||
      !Number.isSafeInteger(n.id) ||
      n.id < 0 ||
      ids.has(n.id) ||
      typeof n.kind !== "string" ||
      !Object.hasOwn(inputs, n.kind) ||
      !Number.isFinite(n.x) ||
      !Number.isFinite(n.y)
    )
      return false;
    ids.set(n.id, n);
  }
  // Validate a whole document in one pass over its wires, then check for cycles.
  const outgoing = new Map<number, Set<number>>();
  const degree = new Map<number, number>();
  const counts = new Map<string, number>();
  for (const edge of edges) {
    if (!edge) return false;
    const { from, to } = edge;
    const source = ids.get(from),
      target = ids.get(to);
    if (!source || !target || !inputs[target.kind].includes(source.kind)) return false;
    const children = outgoing.get(from) ?? new Set<number>();
    if (children.has(to)) return false;
    children.add(to);
    outgoing.set(from, children);
    degree.set(to, (degree.get(to) ?? 0) + 1);
    const key = to + ":" + source.kind;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    // Two generated parents are allowed only for a cross-branch edit.
    // Older workspaces may already contain multiple links to single-input slots.
    if (target.kind === "edit" || target.kind === "export") {
      const mix = target.kind === "edit" && source.kind === "generate" && count === 2;
      if (!workspace && degree.get(to)! > 1 && !mix) return false;
    } else {
      const limit = inputLimit(source.kind, target.kind);
      if (count > limit && (!workspace || limit > 1)) return false;
    }
  }
  const ready = [...ids.keys()].filter((id) => !degree.has(id));
  for (const id of ready) {
    for (const child of outgoing.get(id) ?? []) {
      const remaining = degree.get(child)! - 1;
      degree.set(child, remaining);
      if (!remaining) ready.push(child);
    }
  }
  return ready.length === ids.size;
}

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
    count: n.directionCount || n.directions?.length || undefined,
    typography:
      n.typography === "display" || n.typography === "compact" || n.typography === "balanced"
        ? n.typography
        : undefined,
    mode: n.mode === "poster" || n.mode === "visual" ? n.mode : undefined,
    ratio: encode(ratios, n.ratio),
    layouts: n.layouts?.flatMap((l) => encode(layouts, l) ?? []),
    role: encode(roles, n.role),
    strength: encode(strengths, n.strength),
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

export function parseRecipeJson(rawText: string): AlteraRecipeFile {
  const parsed = JSON.parse(rawText) as Partial<AlteraRecipeFile>;
  if (
    parsed?.schema !== "altera.recipe.v1" ||
    !Array.isArray(parsed.nodes) ||
    !Array.isArray(parsed.edges) ||
    parsed.nodes.length > 1000 ||
    parsed.edges.length > 4000 ||
    !validGraph(parsed.nodes, parsed.edges) ||
    parsed.nodes.some(
      (n) =>
        (n.typography !== undefined &&
          !["balanced", "compact", "display"].includes(n.typography)) ||
        (n.mode !== undefined && !["visual", "poster"].includes(n.mode)) ||
        (n.count !== undefined && (!Number.isInteger(n.count) || n.count < 0 || n.count > 4)) ||
        (n.layouts !== undefined &&
          (!Array.isArray(n.layouts) ||
            n.layouts.some((i) => !Number.isInteger(i) || !layouts[i]))) ||
        (n.ratio !== undefined && (!Number.isInteger(n.ratio) || !ratios[n.ratio])) ||
        (n.role !== undefined && (!Number.isInteger(n.role) || !roles[n.role])) ||
        (n.strength !== undefined && (!Number.isInteger(n.strength) || !strengths[n.strength])),
    )
  ) {
    throw new Error("无效的 .altera.json 配方文件");
  }
  return {
    schema: "altera.recipe.v1",
    name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : "导入配方",
    exportedAt:
      typeof parsed.exportedAt === "string" ? parsed.exportedAt : new Date().toISOString(),
    nodes: parsed.nodes,
    edges: parsed.edges,
  };
}

import { z } from "zod/mini";
import { template, inputs, inputLimit } from "./graph.ts";
import type { AlteraRecipeFile, CanvasEdge, CanvasNode } from "./types.ts";

/**
 * Local-First .altera.json 配方序列化：
 * 通过 graph.ts 的正白名单剥离私人文案与原图，只保留可复用的结构、连线与设计规则。
 */
const ratios = ["3:4", "1:1", "16:9", "9:16", "4:5"];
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
  return checkGraph(nodes, edges, workspace);
}

// v1 wrote these snapshot origins as live edges. Validate the original topology
// (including duplicates and cycles) before detaching only these known pairs.
export function restoreGraph<T extends GraphNode>(nodes: T[], edges: CanvasEdge[], workspace = false) {
  const origins = new Map<number, CanvasNode["sourceRef"]>();
  if (!checkGraph(nodes, edges, workspace, origins)) return null;
  if (!origins.size) return { nodes, edges };
  return {
    nodes: workspace ? nodes.map((n) =>
      origins.has(n.id) ? { ...n, sourceRef: origins.get(n.id) } : n,
    ) : nodes,
    edges: edges.filter((e) => origins.get(e.to)?.nodeId !== e.from),
  };
}

function checkGraph(
  nodes: GraphNode[], edges: CanvasEdge[], workspace: boolean,
  origins?: Map<number, CanvasNode["sourceRef"]>,
): boolean {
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
    if (!source || !target) return false;
    if (!inputs[target.kind].includes(source.kind)) {
      const legacyGenBranch = workspace && source.kind === "generate" && target.kind === "generate";
      if (!legacyGenBranch) {
        if (!origins || target.kind !== "palette" || origins.has(to) ||
            (source.kind !== "generate" && source.kind !== "palette")) return false;
        origins.set(to, { nodeId: from, kind: source.kind });
      }
    }
    const children = outgoing.get(from) ?? new Set<number>();
    if (children.has(to)) return false;
    children.add(to);
    outgoing.set(from, children);
    degree.set(to, (degree.get(to) ?? 0) + 1);
    const key = to + ":" + source.kind;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    // Preserve legacy links on workspace load. New edit previews have one
    // source, while mixed artwork stores frozen origins outside the graph.
    if (target.kind === "edit" || target.kind === "export") {
      // Only v1 imports may retain two generated parents for manual resolution.
      const legacyMix = origins && target.kind === "edit" && source.kind === "generate" &&
        count === 2 && degree.get(to) === 2;
      if (!workspace && degree.get(to)! > 1 && !legacyMix) return false;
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

const optionIndex = (values: string[]) => z.optional(z.int().check(z.gte(0), z.lt(values.length)));
const recipeNodeSchema = z.object({
  id: z.int().check(z.gte(0)),
  kind: z.string(),
  x: z.number(),
  y: z.number(),
  count: z.optional(z.int().check(z.gte(0), z.lte(4))),
  typography: z.optional(z.enum(["balanced", "compact", "display"])),
  mode: z.optional(z.enum(["visual", "poster"])),
  ratio: optionIndex(ratios),
  layouts: z.optional(z.array(z.int().check(z.gte(0), z.lt(layouts.length)))),
  role: optionIndex(roles),
  strength: optionIndex(strengths),
});

const recipeFileSchema = z.object({
  schema: z.literal("altera.recipe.v1"),
  name: z.optional(z.string()),
  exportedAt: z.optional(z.string()),
  nodes: z.array(recipeNodeSchema).check(z.maxLength(1000)),
  edges: z.array(z.object({ from: z.int(), to: z.int() })).check(z.maxLength(4000)),
});

export function parseRecipeJson(rawText: string): AlteraRecipeFile {
  const parsed = JSON.parse(rawText) as unknown;
  const result = recipeFileSchema.safeParse(parsed);
  if (!result.success) throw new Error("无效的 .altera.json 配方文件");
  const graph = restoreGraph(result.data.nodes as AlteraRecipeFile["nodes"], result.data.edges);
  if (!graph) throw new Error("无效的 .altera.json 配方文件");
  return {
    schema: "altera.recipe.v1",
    name: result.data.name?.trim() || "导入配方",
    exportedAt: result.data.exportedAt || new Date().toISOString(),
    ...graph,
  };
}

import { EXPLORATION_CARD_WIDTH } from "./canvasGroups.ts";
import { mutationState, MUTATION_WIDTH } from "./mutation.ts";
import { MATERIALS, materialSettings } from "./material.ts";
import { z } from "zod/mini";
import { template, inputs, inputLimit } from "./graph.ts";
import type { AlteraRecipeFile, BorrowDimension, CanvasEdge, CanvasNode } from "./types.ts";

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
  if (n.kind === "mutation") return {
    mutation: mutationState({axes:n.mutationAxes,level:n.mutationLevel}),
  };
  if (n.kind === "material") return {
    materialSettings: materialSettings({
      preset: MATERIALS[n.finish ?? 0]?.id, strength: n.intensity,
      keepColor: n.tint, subjectOnly: n.isolate,
    }),
  };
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
// Only the decoder knows about the retired node. Recipes carry no rendered
// artwork, so route its downstream mockup directly to the original source.
function isRetiredSeries(node: { kind: string }) {
  return node.kind === "series";
}

function withoutSeries<T extends GraphNode>(nodes: T[], edges: CanvasEdge[], keep = new Set<number>()) {
  const retired = new Set(nodes.filter(isRetiredSeries).map((n) => n.id));
  if (!retired.size) return { nodes, edges };
  const sources = new Map(edges.filter((e) => retired.has(e.to)).map((e) => [e.to, e.from]));
  return {
    nodes: nodes.filter((n) => !retired.has(n.id) || keep.has(n.id)),
    edges: edges.flatMap((edge) => {
      if (retired.has(edge.to)) return [];
      if (!retired.has(edge.from) || keep.has(edge.from)) return [edge];
      const from = sources.get(edge.from);
      return from == null ? [] : [{ ...edge, from }];
    }),
  };
}

export function restoreSeriesArtwork(nodes: CanvasNode[], edges: CanvasEdge[]) {
  if (!nodes.some(isRetiredSeries)) return { nodes, edges };
  const restored = new Map<number, CanvasNode>();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sourceOf = new Map(edges.map((edge) => [edge.to, byId.get(edge.from)]));
  const extra: CanvasNode[] = [];
  let nextId = Math.max(...nodes.map((node) => node.id)) + 1;
  const right = Math.max(...nodes.map((node) => node.x + (node.width || 320))) + 96;
  const top = Math.min(...nodes.map((node) => node.y));
  for (const node of nodes) {
    if (!isRetiredSeries(node)) continue;
    const { seriesItems } = node as CanvasNode & { seriesItems?: import("./seriesEngine.ts").SeriesItem[] };
    if (!Array.isArray(seriesItems)) continue;
    const items = seriesItems.filter((item) => item?.artwork);
    const source = sourceOf.get(node.id);
    const locks = source?.directions?.[source.keepIdx ?? 0]?.locks;
    const lockedFacts = node.lockedFacts ?? source?.lockedFacts ?? locks?.lockedFacts ?? locks?.reviewFacts;
    const lockedSnippets = node.lockedSnippets ?? source?.lockedSnippets ?? locks?.lockedSnippets;
    const lead = items.find((item) => item.id === "poster") ?? items[0];
    // Keep the lead ID so downstream mockups and selection references survive.
    for (const item of items) {
      const primary = item === lead;
      const draft: CanvasNode = {
        id: primary ? node.id : nextId++,
        kind: "edit",
        width: 320,
        x: primary ? node.x : right + extra.length * 400,
        y: primary ? node.y : top,
        artwork: item.artwork,
        name: item.label + " · " + item.ratio,
        reason: "独立稿 · " + item.label,
        status: "ready",
        ...(node.disabled && { disabled: true }),
        ...(lockedFacts && { lockedFacts }),
        ...(lockedSnippets && { lockedSnippets }),
      };
      if (primary) restored.set(node.id, draft);
      else extra.push(draft);
    }
  }
  const graph = withoutSeries(nodes, edges, new Set(restored.keys()));
  return { nodes: [...graph.nodes.map((n) => restored.get(n.id) ?? n), ...extra], edges: graph.edges };
}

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

const VALID_DNA_DIMENSIONS = new Set([
  "palette",
  "composition",
  "lighting",
  "material",
  "typography",
  "mood",
]);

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
      (!Object.hasOwn(inputs, n.kind) && !((workspace || origins) && isRetiredSeries(n))) ||
      !Number.isFinite(n.x) ||
      !Number.isFinite(n.y)
    )
      return false;
    ids.set(n.id, n);
  }
  // Validate a whole document in one pass over its wires, then check for cycles.
  // Keep DAG adjacency (`outgoing`/`degree`) separate from multi-dimension edge dedup
  // so multiple typed DNA dimensions between the same (from, to) pair stay valid.
  const outgoing = new Map<number, Set<number>>();
  const degree = new Map<number, number>();
  const seenEdges = new Set<string>();
  const seenDimensions = new Set<string>();
  const totalIncoming = new Map<number, number>();
  const mixUntypedIncoming = new Map<number, number>();
  const counts = new Map<string, number>();
  for (const edge of edges) {
    if (!edge) return false;
    const { from, to, dimension } = edge;
    if (dimension !== undefined && !VALID_DNA_DIMENSIONS.has(dimension)) return false;
    const source = ids.get(from),
      target = ids.get(to);
    if (!source || !target) return false;
    if (from === to) return false;
    if (edge.workflowSlot !== undefined && (!Number.isInteger(edge.workflowSlot) ||
        edge.workflowSlot < 1 || edge.workflowSlot > 4 || source.kind !== "asset" ||
        !["generate", "palette", "dna"].includes(target.kind))) return false;
    if (edge.imageRole !== undefined && (dimension || source.kind !== "asset" || target.kind !== "generate" ||
        (edge.imageRole !== "main" && edge.imageRole !== "reference"))) return false;
    if (isRetiredSeries(target) || isRetiredSeries(source)) {
      // Accept only the original wire shapes when decoding a saved graph.
      if (dimension || (isRetiredSeries(target)
        ? !["generate", "edit", "mix"].includes(source.kind)
        : target.kind !== "mockup")) return false;
    } else if (!inputs[target.kind].includes(source.kind)) {
      const legacyGenBranch = workspace && source.kind === "generate" && target.kind === "generate";
      // Older canvases linked keywords to a reference. Keep the wire readable
      // without allowing new indirect instructions in the canvas.
      const legacyBrief = source.kind === "brief" && target.kind === "style" && !dimension;
      if (!legacyGenBranch && !legacyBrief) {
        if (!origins || target.kind !== "palette" || origins.has(to) ||
            (source.kind !== "generate" && source.kind !== "palette" && source.kind !== "style")) return false;
        origins.set(to, { nodeId: from, kind: source.kind });
      }
    }
    const edgeKey = `${from}->${to}:${dimension ?? ""}`;
    if (seenEdges.has(edgeKey)) return false;
    seenEdges.add(edgeKey);
    if (dimension) {
      if (!workspace && (!["asset", "style", "dna"].includes(source.kind) ||
          !["generate", "dna", "mix"].includes(target.kind))) return false;
      const dimKey = `${to}:${dimension}`;
      if (seenDimensions.has(dimKey)) return false;
      seenDimensions.add(dimKey);
    }
    const children = outgoing.get(from) ?? new Set<number>();
    if (!children.has(to)) {
      children.add(to);
      outgoing.set(from, children);
      degree.set(to, (degree.get(to) ?? 0) + 1);
    }
    const incomingCount = (totalIncoming.get(to) ?? 0) + 1;
    totalIncoming.set(to, incomingCount);
    const key = dimension ? `${to}:dim:${dimension}` : to + ":" + (target.kind === "dna" ? "base" : source.kind);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    // Preserve legacy links on workspace load. New edit previews have one
    // source, while mixed artwork stores frozen origins outside the graph.
    if ((target.kind === "material" || target.kind === "mutation") && incomingCount > 1) return false;
    if (dimension && (target.kind === "mutation" || source.kind === "mutation")) return false;
    if (dimension && (target.kind === "material" || source.kind === "material")) return false;
    if ((isRetiredSeries(target) || (!workspace && target.kind === "mockup")) && incomingCount > 1)
      return false;
    if (target.kind === "edit" || target.kind === "export") {
      // Only v1 imports may retain two generated parents for manual resolution.
      const legacyMix = origins && target.kind === "edit" && source.kind === "generate" &&
        count === 2 && incomingCount === 2;
      if (!workspace && incomingCount > 1 && !legacyMix) return false;
    } else if (target.kind === "mix") {
      // Mix accepts up to 7 total inputs (primary subject + 6 typed DNA dimensions),
      // and at most 4 untyped sources (matching graph.ts `connection()`).
      if (incomingCount > 7) return false;
      if (!dimension) {
        const untypedCount = (mixUntypedIncoming.get(to) ?? 0) + 1;
        mixUntypedIncoming.set(to, untypedCount);
        if (untypedCount > inputLimit(source.kind, target.kind)) return false;
      }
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
    ...(n.kind === "mutation" && {
      mutationAxes: mutationState(n.mutation).axes, mutationLevel:mutationState(n.mutation).level,
    }),
    ...(n.kind === "material" && {
      finish: MATERIALS.findIndex((m) => m.id === materialSettings(n.materialSettings).preset),
      intensity: materialSettings(n.materialSettings).strength,
      tint: n.materialSettings?.keepColor === true,
      isolate: n.materialSettings?.subjectOnly === true,
    }),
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
  count: z.optional(z.int().check(z.gte(0), z.lte(100))),
  typography: z.optional(z.enum(["balanced", "compact", "display"])),
  mode: z.optional(z.enum(["visual", "poster"])),
  ratio: optionIndex(ratios),
  layouts: z.optional(z.array(z.int().check(z.gte(0), z.lt(layouts.length)))),
  role: optionIndex(roles),
  strength: optionIndex(strengths),
  finish: optionIndex(MATERIALS.map((m) => m.id)),
  intensity: z.optional(z.int().check(z.gte(1), z.lte(100))),
  tint: z.optional(z.boolean()),
  isolate: z.optional(z.boolean()),
  mutationAxes: z.optional(z.int().check(z.gte(1),z.lte(7))),
  mutationLevel: z.optional(z.int().check(z.gte(0),z.lte(2))),
});

const recipeFileSchema = z.object({
  schema: z.literal("altera.recipe.v1"),
  name: z.optional(z.string()),
  exportedAt: z.optional(z.string()),
  nodes: z.array(recipeNodeSchema).check(z.maxLength(1000)),
  edges: z
    .array(
      z.object({
        from: z.int(),
        to: z.int(),
        dimension: z.optional(z.string()),
        imageRole: z.optional(z.enum(["main", "reference"])),
      }),
    )
    .check(z.maxLength(4000)),
});

export function parseRecipeJson(rawText: string): AlteraRecipeFile {
  const parsed = JSON.parse(rawText) as unknown;
  const result = recipeFileSchema.safeParse(parsed);
  if (!result.success) throw new Error("无效的 .altera.json 配方文件");
  const graph = restoreGraph(
    result.data.nodes as AlteraRecipeFile["nodes"],
    result.data.edges as AlteraRecipeFile["edges"],
  );
  if (!graph) throw new Error("无效的 .altera.json 配方文件");
  return {
    schema: "altera.recipe.v1",
    name: result.data.name?.trim() || "导入配方",
    exportedAt: result.data.exportedAt || new Date().toISOString(),
    ...withoutSeries(graph.nodes, graph.edges),
  };
}

/**
 * 将已解析的脱敏配方还原为可直接创建新画布的节点与连线骨架。
 */
export function materializeRecipeGraph(
  recipe: AlteraRecipeFile,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const idMap = new Map<number, number>();
  const nodes: CanvasNode[] = recipe.nodes.map((rn, idx) => {
    const nid = idx + 1;
    idMap.set(rn.id, nid);
    return {
      id: nid,
      kind: rn.kind,
      x: rn.x,
      y: rn.y,
      width:
        rn.kind === "generate"
          ? EXPLORATION_CARD_WIDTH
          : rn.kind === "material"
            ? 380
            : rn.kind === "mutation"
              ? MUTATION_WIDTH
              : 260,
      ...(rn.kind === "brief" && {
        title: `${recipe.name} · 新需求`,
        text: "请补齐本次项目的品牌主题与必留信息，再触发探索。",
        lockedCount: 0,
        ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
      }),
      ...(rn.kind === "asset" && {
        name: "待补齐参考图",
        role: "只作参考",
        dimensions: ["palette", "composition", "mood"] as BorrowDimension[],
      }),
      ...(rn.kind === "palette" && {
        name: "品牌色板",
        colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
        lockColor: "#6247EF",
      }),
      ...(rn.kind === "style" && {
        name: `${recipe.name} · 参考`,
        images: [],
        tags: ["极简留白"],
        strength: "适中融合",
      }),
      ...(rn.kind === "generate" && {
        source: `配方自「${recipe.name}」`,
        ratio: "3:4",
        layouts: ["大图沉浸", "票面分区", "杂志分栏"],
        status: "idle",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
      }),
      ...decodeConfiguration(rn),
      ...(rn.kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
    };
  });
  const edges: CanvasEdge[] = recipe.edges
    .map((re) => {
      const from = idMap.get(re.from);
      const to = idMap.get(re.to);
      return from !== undefined && to !== undefined
        ? {
            from,
            to,
            ...(re.dimension && { dimension: re.dimension }),
            ...(re.imageRole && { imageRole: re.imageRole }),
          }
        : null;
    })
    .filter((e): e is CanvasEdge => Boolean(e));

  if (edges.length !== recipe.edges.length || !validGraph(nodes, edges, true)) {
    throw new Error("配方连线结构无效，无法创建画布");
  }
  return { nodes, edges };
}

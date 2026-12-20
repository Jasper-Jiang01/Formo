// Connection compatibility and per-target limits for the canvas wire format.
export type Kind =
  | "asset"
  | "model3d"
  | "mutation"
  | "material"
  | "brief"
  | "palette"
  | "dna"
  | "layout"
  | "style"
  | "generate"
  | "mix"
  | "edit"
  | "mockup"
  | "export";
export type DnaDimension =
  | "palette"
  | "composition"
  | "lighting"
  | "material"
  | "typography"
  | "mood";
type NodeRef = { id: number; kind: Kind };
type Wire = { from: number; to: number; dimension?: DnaDimension; imageRole?: "main" | "reference" };
export const inputs: Record<Kind, Kind[]> = {
  asset: [],
  model3d: [],
  mutation: ["asset","model3d","material","generate","edit","mix","mutation"],
  material: ["asset", "model3d", "generate", "edit", "mix"],
  brief: [],
  palette: ["asset", "edit", "dna", "style"],
  dna: ["asset", "edit", "style", "generate"],
  layout: ["asset"],
  style: ["asset", "edit"],
  generate: ["asset", "mutation", "material", "model3d", "brief", "palette", "dna", "layout", "style", "edit", "generate", "mix"],
  mix: ["mutation", "material", "generate", "palette", "dna", "asset", "model3d", "style", "edit"],
  edit: ["mutation", "material", "asset", "model3d", "generate", "mix"],
  mockup: ["mutation", "material", "generate", "edit", "mix", "asset"],
  export: ["generate", "edit", "mix"],
};
export function inputLimit(from: Kind, to: Kind) {
  if (to === "mix") return 4;
  if ((from === "asset" || from === "dna" || from === "style") && to === "generate") return Infinity;
  return 1;
}
export function connection(
  nodes: NodeRef[],
  edges: Wire[],
  from: number,
  to: number,
  dimension?: DnaDimension,
) {
  const a = nodes.find((n) => n.id === from),
    b = nodes.find((n) => n.id === to);
  if (a?.kind === "brief" && b?.kind === "style")
    return { error: "请将关键词和参考分别连接到探索" };
  if (!a || !b || from === to || !inputs[b.kind].includes(a.kind))
    return { error: "无法连接，请从右侧拖到兼容的节点" };
  if (
    edges.some(
      (e) =>
        e.from === from &&
        e.to === to &&
        (dimension ? e.dimension === dimension : !e.dimension),
    )
  )
    return { error: dimension ? "该维度已经连接过了" : "已经连接过了" };
  const seen = new Set([to]);
  for (const id of seen) for (const edge of edges) if (edge.from === id) seen.add(edge.to);
  if (seen.has(from)) return { error: "无法接回上游" };
  // Typed DNA edges (e.g. lighting, material) replace an existing edge of the same dimension on the target,
  // and allow multi-source 6-dimension transplants (up to 7 total edges on mix).
  if (dimension && (b.kind === "mutation" || a.kind === "mutation"))
    return { error: "灵感突变需要一份完整原稿，请使用主输出端口" };
  if (dimension && (b.kind === "material" || a.kind === "material"))
    return { error: "材质转换使用完整图片，请从主输出端口连线" };
  if (dimension) {
    if (!["asset", "dna", "style"].includes(a.kind) || !["generate", "dna", "mix"].includes(b.kind))
      return { error: "单项特征只能接入探索、风格拆解或混搭" };
    const sameDim = edges.find((e) => e.to === to && e.dimension === dimension);
    if (sameDim) return { replace: sameDim };
    if (b.kind === "mix") {
      const totalIncoming = edges.filter((e) => e.to === to).length;
      if (totalIncoming >= 7) {
        return { error: "混搭最多连接 7 个输入（主图 + 6 项风格特征）" };
      }
      return { replace: undefined };
    }
    return { replace: undefined };
  }
  if (b.kind === "mix" && edges.filter((e) => e.to === to).length >= 7) {
    return { error: "混搭最多连接 7 个输入" };
  }
  const isMedia = (kind: Kind) => kind === "asset" || kind === "edit";
  const incoming = edges.filter(
    (e) =>
      e.to === to && !e.dimension &&
      nodes.some(
        (n) =>
          n.id === e.from &&
          (n.kind === a.kind ||
            b.kind === "edit" ||
            b.kind === "mockup" || b.kind === "dna" ||
            b.kind === "material" || b.kind === "mutation" ||
            b.kind === "export" ||
            b.kind === "mix" ||
            b.kind === "palette" ||
            (b.kind === "style" && isMedia(a.kind) && isMedia(n.kind))),
      ),
  );
  const limit = inputLimit(a.kind, b.kind);
  if (limit > 1 && incoming.length >= limit) {
    return {
      error: b.kind === "mix" ? "混搭最多连接 4 个上游来源" : "「参考」节点仅支持 1 张图片",
    };
  }
  return { replace: limit > 1 ? undefined : incoming[0] };
}
export function downstream(edges: Wire[], from: number) {
  const found = new Set([from]);
  for (const id of found) for (const e of edges) if (e.from === id) found.add(e.to);
  found.delete(from);
  return found;
}
// Positive allow-list. Never serialize captions, filenames, images or rendered results.
export function template(
  nodes: (NodeRef & {
    x: number;
    y: number;
    role?: number;
    layouts?: number[];
    ratio?: number;
    strength?: number;
    typography?: "balanced" | "display" | "compact";
    mode?: "poster" | "visual";
    count?: number;
    format?: number;
    mult?: number;
    finish?: number;
    intensity?: number;
    tint?: boolean;
    isolate?: boolean;
    mutationAxes?: number;
    mutationLevel?: number;
  })[],
  edges: Wire[],
) {
  const ids = new Set(nodes.map((n) => n.id));
  return {
    nodes: nodes.map(
      ({
        id,
        kind,
        x,
        y,
        role,
        layouts,
        ratio,
        strength,
        mode,
        typography,
        count,
        format,
        mult,
        finish, intensity, tint, isolate, mutationAxes, mutationLevel,
      }) => ({
        id,
        kind,
        x,
        y,
        role,
        layouts,
        ratio,
        strength,
        mode,
        typography,
        count,
        format,
        mult,
        ...(kind === "mutation" && {
          mutationAxes: Number.isInteger(mutationAxes) && mutationAxes!>=1 && mutationAxes!<=7 ? mutationAxes : undefined,
          mutationLevel: Number.isInteger(mutationLevel) && mutationLevel!>=0 && mutationLevel!<=2 ? mutationLevel : undefined,
        }),
        ...(kind === "material" && {
          finish: Number.isInteger(finish) ? finish : undefined,
          intensity: Number.isInteger(intensity) ? intensity : undefined,
          tint: tint === true, isolate: isolate === true,
        }),
      }),
    ),
    edges: edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map(({ from, to, dimension, imageRole }) => ({
        from, to,
        ...(dimension ? { dimension } :
          imageRole === "main" || imageRole === "reference" ? { imageRole } : {}),
      })),
  };
}

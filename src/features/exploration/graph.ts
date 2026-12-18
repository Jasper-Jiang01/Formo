// The wire protocol has eight node kinds. Only assets are multi-input.
export type Kind =
  | "asset"
  | "model3d"
  | "brief"
  | "palette"
  | "dna"
  | "layout"
  | "style"
  | "generate"
  | "mix"
  | "edit"
  | "series"
  | "export";
export type DnaDimension =
  | "palette"
  | "composition"
  | "lighting"
  | "material"
  | "typography"
  | "mood";
type NodeRef = { id: number; kind: Kind };
type Wire = { from: number; to: number; dimension?: DnaDimension };
export const inputs: Record<Kind, Kind[]> = {
  asset: [],
  model3d: [],
  brief: [],
  palette: ["asset", "edit", "dna"],
  dna: ["asset", "edit", "style"],
  layout: ["asset"],
  style: ["asset", "brief", "edit"],
  generate: ["asset", "model3d", "brief", "palette", "dna", "layout", "style", "edit", "generate"],
  mix: ["generate", "palette", "dna", "asset", "model3d", "style", "edit"],
  edit: ["asset", "model3d", "generate", "mix"],
  series: ["mix", "edit", "generate"],
  export: ["generate", "edit", "mix"],
};
export function inputLimit(from: Kind, to: Kind) {
  if ((from === "asset" || from === "edit") && to === "style") return 4;
  if (from === "asset" && to === "dna") return 6;
  if (to === "mix") return 4;
  if ((from === "asset" || from === "dna") && to === "generate") return Infinity;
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
  if (dimension) {
    const sameDim = edges.find((e) => e.to === to && e.dimension === dimension);
    if (sameDim) return { replace: sameDim };
    if (b.kind === "mix") {
      const totalIncoming = edges.filter((e) => e.to === to).length;
      if (totalIncoming >= 7) {
        return { error: "混搭最多连接 7 个输入（主图 + 6 个设计基因维度）" };
      }
      return { replace: undefined };
    }
  }
  const isMedia = (kind: Kind) => kind === "asset" || kind === "edit";
  const incoming = edges.filter(
    (e) =>
      e.to === to &&
      nodes.some(
        (n) =>
          n.id === e.from &&
          (n.kind === a.kind ||
            b.kind === "edit" ||
            b.kind === "export" ||
            b.kind === "mix" ||
            (b.kind === "palette" && isMedia(a.kind) && isMedia(n.kind)) ||
            (b.kind === "style" && isMedia(a.kind) && isMedia(n.kind))),
      ),
  );
  const limit = inputLimit(a.kind, b.kind);
  if (limit > 1 && incoming.length >= limit) {
    return {
      error: b.kind === "mix" ? "混搭最多连接 4 个上游来源" : "风格最多引用 4 张图",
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
      }),
    ),
    edges: edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map(({ from, to, dimension }) => (dimension ? { from, to, dimension } : { from, to })),
  };
}

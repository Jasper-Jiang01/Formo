import { getMockupScene } from "./mockupEngine.ts";
import { MATERIALS } from "./material.ts";
import { completeStylePlan, namedStyles, requestedMaterial } from "./styleDirections.ts";
import { countOf, creativeMode, ratioOf } from "./creativePlan.ts";
import {
  DNA_DIMENSION_META,
  type CanvasEdge,
  type CanvasNode,
  type DnaDimension,
} from "./types.ts";

export interface WorkflowSlot {
  optional?: boolean;
  styleIndex?: number;
  observation?: import("./designDeconstruct.ts").VlmDeconstructFields;
  index: number;
  main: boolean;
  reference: boolean;
  dimensions: DnaDimension[];
}
export interface WorkflowPlan {
  steps?: import("./ai/workflowSteps.ts").WorkflowStep[];
  styles?: string[];
  material?: import("./material.ts").MaterialId;
  vision?: boolean;
  axis?: Exclude<CanvasNode["exploreDimension"], "breed">;
  divergence?: CanvasNode["divergence"];
  protectProduct?: boolean;
  slots: WorkflowSlot[];
  mode: "visual" | "poster";
  count?: number;
  ratio?: string;
}
const traits: [DnaDimension, RegExp][] = [
  ["palette", /配色|色板|颜色|色调|色彩|取色/],
  ["composition", /构图|布局|留白|视觉重心/],
  ["lighting", /光影|打光|光照|光线|布光/],
  ["material", /材质|质感|纹理/],
  ["typography", /字体|字形|字型/],
  ["mood", /情绪|氛围/],
];
export function slotLabel(slot: WorkflowSlot, styles?: string[]) {
  return (
    "图 " +
    slot.index +
    " · " +
    [
      ...(slot.main ? ["主图"] : []),
      ...(slot.reference
        ? [
            slot.styleIndex != null && styles?.[slot.styleIndex]
              ? styles[slot.styleIndex] + "参考"
              : "风格参考",
          ]
        : []),
      ...slot.dimensions.map((d) => DNA_DIMENSION_META[d].short),
    ].join("、") +
    (slot.optional ? "（可选）" : "")
  );
}
export function workflowSummary(plan: WorkflowPlan) {
  if (plan.styles?.length) {
    const main = plan.slots.find((s) => s.main);
    const refs = plan.slots.filter((s) => s.styleIndex != null);
    return [
      main && slotLabel(main),
      refs.length && refs.length + " 个分方向参考位",
      plan.slots
        .filter((s) => !s.main && s.styleIndex == null)
        .map((s) => slotLabel(s))
        .join(" / "),
      "探索 × " + plan.count + " · " + plan.styles.slice(0, plan.count).join(" / "),
    ]
      .filter(Boolean)
      .join(" → ");
  }
  return (
    plan.slots.map((slot) => slotLabel(slot, plan.styles)).join("  /  ") +
    " → 探索" +
    (plan.count ? " × " + plan.count : "")
  );
}

// Only handle explicit source assignments. Leave ordinary generation, questions,
// editing commands and stand-alone tools to the existing creative assistant.
export function planWorkflow(
  text: string,
  mode?: string,
  inferUnnumbered = true,
  localStyles = false,
): WorkflowPlan | { error: string } | undefined {
  const raw = text
    .trim()
    .replace(/[「“"【][^」”"】]*[」”"】]/g, "")
    // Declining a downstream operation does not negate an earlier source assignment.
    .replace(
      /(^|[，,。；;])\s*也?(?:不要|无需|不用)(?:做样机|转换材质|做材质转换)\s*(?=[，,。；;]|$)/g,
      "$1",
    );
  if (
    mode === "edit" ||
    /^(?:[/#]|如何|怎么)|为什么|怎么做|如何做|[?？]|[吗呢]$|样机|断开|撤销|重试|技法卡|变量矩阵/.test(
      raw,
    )
  )
    return;
  const indexed = raw
    .replace(/\s+/g, "")
    .replace(
      /第([一二两三四五六七八九十\d]+)张(?:图片|图像|照片|图(?!标))?|图(?:片)?([一二两三四五六七八九十\d]+|[A-D]\b)|\b([A-D])图/gi,
      (_, a, b, c) => {
        const v = (a || b || c).toUpperCase();
        return (
          "【" +
          (Number(v) ||
            "一二三四五六七八九十".indexOf(v.replace("两", "二")) + 1 ||
            "ABCD".indexOf(v) + 1) +
          "】"
        );
      },
    );
  if (/印(?:在|到|上)|贴(?:在|到|上)|选好后|选定后|我选|再做样机/.test(indexed)) return;
  const output =
    /生成|探索|设计|创作|方案|方向|工作流|搭建|出图|做(?:一|个|张|成)|海报|应用到|迁移到/.test(
      indexed,
    );
  let normalized = indexed;
  if (!indexed.includes("【")) {
    if (
      localStyles &&
      mode !== "style" &&
      creativeMode(text, mode) === "visual" &&
      (namedStyles(raw).length || requestedMaterial(raw))
    ) {
      return completeStylePlan(
        {
          mode: "visual",
          slots: [],
          count: countOf(raw, namedStyles(raw).length),
          ratio: ratioOf(raw),
        },
        raw,
        0,
      );
    }
    if (!inferUnnumbered) return;
    if (
      !output ||
      !/(?:提取|借用|参考|沿用|复用|取色|拆解).{0,10}(?:配色|色板|色彩|构图|质感|材质|光影|氛围|字体)|取色/.test(
        indexed,
      )
    )
      return;
    normalized = indexed.replace(/参考图(?:片)?|这张图(?:片)?|原图/g, "【1】");
    if (!normalized.includes("【")) normalized = "【1】" + normalized;
    if (
      /主图|产品图|商品图/.test(normalized) &&
      !/【1】(?:的)?(?:主图|产品图|商品图)/.test(normalized)
    )
      normalized = normalized.replace(/主图|产品图|商品图/g, "【2】主图");
  }
  const mentions = [...normalized.matchAll(/【(\d+)】/g)];
  if (!output && mentions.length < 2) return;
  const slots = new Map<number, WorkflowSlot>();
  for (const [i, m] of mentions.entries()) {
    const index = Number(m[1]);
    const slot = slots.get(index) ?? {
      index,
      main: false,
      reference: false,
      dimensions: [] as DnaDimension[],
    };
    slots.set(index, slot);
    const before = normalized
      .slice(Math.max(0, m.index! - 24), m.index)
      .split(/[，,。；;】]/)
      .at(-1)!;
    const after = normalized
      .slice(m.index! + m[0].length, mentions[i + 1]?.index)
      .split(/[，,。；;]|生成|设计|探索|出图|做(?:一|个|张|成)|再用|并用|用于|应用到|迁移到/)[0]!;
    const prefix =
      before.match(
        /(?:配色|颜色|色调|构图|布局|光影|材质|质感|字体|氛围|主图|主体)(?:参考|借用|沿用|取自|用|是|选|来自)$/,
      )?.[0] ?? "";
    if (/取色$/.test(before) && !slot.dimensions.includes("palette"))
      slot.dimensions.push("palette");
    const role = prefix + after;
    if (
      /主体|主图|原稿|主角|为主/.test(role) ||
      /(?:保留|锁定|作为主图|给|为|应用到|迁移到)$/.test(before) ||
      (/产品|商品/.test(role) && !traits.some(([, pattern]) => pattern.test(role)))
    )
      slot.main = true;
    for (const [dim, pattern] of traits) {
      if (pattern.test(role) && !slot.dimensions.includes(dim)) slot.dimensions.push(dim);
    }
    if (slot.dimensions.length || slot.main) slot.reference = false;
    else if (/风格|参考/.test(after) || /参考$/.test(before)) slot.reference = true;
  }
  const list = [...slots.values()].sort((a, b) => a.index - b.index);
  if (!list.some((s) => s.dimensions.length) && !(list.length > 1 && list.some((s) => s.reference)))
    return;
  if (list.some((s) => s.index < 1 || s.index > 4))
    return { error: "请按图 1 至图 4 标注图片用途" };
  if (
    /(?:不用|不要|别用|忽略|排除|不参考|不提取).{0,6}(?:【|配色|构图|光影|材质|氛围|字体)/.test(
      normalized,
    )
  )
    return { error: "请只写需要使用的图片和特征，例如「图 1 取色，图 2 做主图」" };
  const unknown = list.filter((s) => !s.main && !s.reference && !s.dimensions.length);
  if (unknown.length === 1 && list.length > 1 && !list.some((s) => s.main)) unknown[0]!.main = true;
  else if (unknown.length)
    return { error: "请说明图 " + unknown[0]!.index + " 的用途，例如作为主图或参考构图" };
  if (
    !list.some((s) => s.main) &&
    /(?:保留|保持|锁定|给|为)(?:原有|原来|我的)?(?:主图|商品|产品|主体)/.test(indexed)
  )
    return { error: "请标明要保留的主图，例如「图 2 作为主图」" };
  if (list.filter((s) => s.main).length > 1)
    return { error: "请指定一张主图，其余图片注明要参考的特征" };
  for (const [dim] of traits)
    if (list.filter((s) => s.dimensions.includes(dim)).length > 1)
      return { error: "请指定一张图片提供" + DNA_DIMENSION_META[dim].label };
  const content = normalized.replace(/【\d+】/g, "");
  const resolved = creativeMode(content, mode);
  if (resolved === "visual" && list.some((s) => s.dimensions.includes("typography")))
    return { error: "字体只用于海报排版，请注明海报或去掉字体参考" };
  return {
    slots: list,
    mode: resolved,
    count: countOf(content),
    ratio: ratioOf(content),
    ...(resolved === "visual" && requestedMaterial(text) && { material: requestedMaterial(text) }),
  };
}

// Recover bindings from live connections, including after reload, undo or manual disconnection.
export function workflowInputs(nodes: CanvasNode[], edges: CanvasEdge[], target: number) {
  if (!edges.some((e) => e.workflowSlot)) return [];
  const parents = new Set(edges.filter((e) => e.to === target).map((e) => e.from));
  const tools = new Set(
    nodes
      .filter((n) => parents.has(n.id) && (n.kind === "dna" || n.kind === "palette"))
      .map((n) => n.id),
  );
  return edges.filter(
    (e) =>
      e.workflowSlot &&
      (e.to === target ||
        (tools.has(e.to) &&
          edges.some(
            (out) =>
              out.from === e.to &&
              out.to === target &&
              (!out.dimension || out.dimension === e.dimension),
          ))),
  );
}

export function sampleWorkflowPalettes(nodes: CanvasNode[], edges: CanvasEdge[]) {
  if (!nodes.some((n) => n.kind === "palette" && n.pendingSample)) return nodes;
  let changed = false;
  const next = nodes.map((n) => {
    if (n.kind !== "palette" || !n.pendingSample) return n;
    const wire = edges.find((e) => e.to === n.id && e.workflowSlot);
    const src = wire && nodes.find((s) => s.id === wire.from && s.kind === "asset" && !s.disabled);
    const colors = src?.analyzedColors;
    if (n.colors?.length) {
      changed = true;
      return { ...n, pendingSample: undefined };
    }
    if (!src?.image || !colors?.length) return n;
    changed = true;
    return {
      ...n,
      pendingSample: undefined,
      colors: [...colors],
      lockColor: src.analyzedLock ?? colors[0],
    };
  });
  return changed ? next : nodes;
}

export function workflowMissingInput(nodes: CanvasNode[], edges: CanvasEdge[], target: number) {
  const pendingPalette = nodes.find(
    (n) => n.pendingSample && !n.disabled && edges.some((e) => e.from === n.id && e.to === target),
  );
  for (const edge of workflowInputs(nodes, edges, target)) {
    const tool = nodes.find((n) => n.id === edge.to);
    if (tool?.disabled || (tool?.kind === "palette" && tool.colors?.length)) continue;
    const source = nodes.find((n) => n.id === edge.from);
    if (edge.optionalInput && !source?.image) continue;
    if (source?.disabled || !source?.image)
      return "请先" + (source?.disabled ? "启用" : "上传") + "图 " + edge.workflowSlot;
    if (tool?.kind === "palette") return "图 " + edge.workflowSlot + " 暂无取色结果，请先补充色板";
  }
  if (pendingPalette) return "请先补充或断开空色板";
}

// The assistant mirrors the current wires, including manual changes made after planning.
export function liveWorkflowSummary(nodes: CanvasNode[], edges: CanvasEdge[], gen: CanvasNode) {
  const slots = new Map<number, WorkflowSlot>();
  for (const e of workflowInputs(nodes, edges, gen.id)) {
    const index = e.workflowSlot!;
    const slot = slots.get(index) ?? {
      index,
      main: false,
      reference: false,
      dimensions: [] as DnaDimension[],
    };
    if (e.to === gen.id) {
      slot.styleIndex = e.styleIndex;
      slot.optional = e.optionalInput;
      slot.main = e.imageRole === "main";
      slot.reference = e.imageRole === "reference";
    } else if (!e.dimension) slot.dimensions.push("palette");
    else slot.dimensions.push(e.dimension);
    slots.set(index, slot);
  }
  if (!slots.size && !gen.aiWorkflow) return;
  const summary = workflowSummary({
    styles: gen.exploreDimension === "style" ? gen.styleDirections : undefined,
    slots: [...slots.values()].sort((a, b) => a.index - b.index),
    mode: gen.mode ?? "visual",
    count: gen.directionCount,
  });
  if (!gen.aiWorkflow) return summary;
  const axis = {
    smart: "智能",
    style: "风格",
    composition: "构图",
    palette: "配色",
    texture: "材质",
    concept: "概念",
    breed: "融合",
  };
  const operations: Partial<Record<CanvasNode["kind"], string>> = {
    material: "换材质",
    mutation: "生成变体",
    edit: "精修",
    mix: "混搭",
    mockup: "实景样机",
  };
  const downstream = new Set([gen.id]);
  const labels: string[] = [];
  for (const id of downstream) {
    for (const edge of edges) {
      if (edge.from !== id || !edge.workflowStep || downstream.has(edge.to)) continue;
      const target = nodes.find((n) => n.id === edge.to);
      if (!target || !operations[target.kind]) continue;
      downstream.add(edge.to);
      const detail =
        target.kind === "mockup" && target.mockup
          ? (gen.directionCount && gen.directionCount > 1 && target.upstreamDirectionLabel
              ? target.upstreamDirectionLabel + " · "
              : "") + getMockupScene(target.mockup.sceneId).short
          : target.kind === "material"
            ? MATERIALS.find((m) => m.id === target.materialSettings?.preset)?.name
            : undefined;
      labels.push(
        detail ? detail + (target.kind === "mockup" ? "样机" : "材质") : operations[target.kind]!,
      );
    }
  }
  return [
    gen.visionWorkflow ? "AI 读图规划" : "AI 规划",
    gen.mode === "poster" ? "海报" : "纯视觉",
    gen.ratio,
    axis[gen.exploreDimension ?? "smart"] + "探索",
    gen.productProtectionMode === "ai_preserve" && "保护主体",
    (slots.size ? "" : "需求") + summary,
    labels.length && "后续 · " + labels.join(" / "),
  ]
    .filter(Boolean)
    .join(" · ");
}

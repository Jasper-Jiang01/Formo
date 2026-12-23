import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
import type { FontPersonality } from "./typography.ts";
import {
  DNA_DIMENSION_META,
  DNA_DIMENSION_ORDER,
  type BorrowDimension,
  type CanvasEdge,
  type CanvasNode,
  type DesignDecomposition,
  type DnaDimension,
  type DnaTraitOverride,
  type TechniqueItem,
} from "./types.ts";

export type DeconstructIntent =
  | "borrow_layout"
  | "swap_subject"
  | "keep_lighting_swap_bg"
  | "apply_to_brand";

export interface DeconstructIntentMeta {
  id: DeconstructIntent;
  label: string;
  description: string;
}

export const DECONSTRUCT_INTENTS: DeconstructIntentMeta[] = [
  {
    id: "borrow_layout",
    label: "我要这张海报的排版",
    description: "仅锁定构图骨架与留白节奏，用你的文案与配色重排",
  },
  {
    id: "swap_subject",
    label: "把这个产品换成我的",
    description: "保留参考图场景、构图与布光，创建主体替换混搭流",
  },
  {
    id: "keep_lighting_swap_bg",
    label: "保留光影，换掉背景",
    description: "锁定前景主体与光影质感基因，自由替换背景环境",
  },
  {
    id: "apply_to_brand",
    label: "应用到我的品牌",
    description: "提取整套配色、字体与光影语言为可复用技法卡并拆出资产",
  },
];

export interface VlmDeconstructFields {
  paletteName?: string;
  layouts?: string[];
  moodTags?: string[];
  layoutSummary?: string;
  focalPoint?: string;
  whitespace?: string;
  subjectLabel?: string;
  backgroundDesc?: string;
  typographyStyle?: string;
  typographyHierarchy?: string;
  lighting?: string;
  material?: string;
}

function joinKnown(...values: (string | undefined)[]) {
  return values.filter(Boolean).join(" · ");
}

// Keep layout recommendations for poster generation separate from observed composition.
function localComposition(node: Pick<CanvasNode, "analyzedSize" | "analyzedRatio" | "analyzedFocus">) {
  const [w, h] = node.analyzedSize ?? node.analyzedRatio?.split(":").map(Number) ?? [];
  const orientation = w && h ? w === h ? "方形" : w > h ? "横幅" : "竖幅" : "";
  return joinKnown(orientation, node.analyzedFocus);
}

export function isLegacyPalette(name?: string) {
  return /^(炽热撞色|霓虹冷调|深邃夜色|暗调暖光|柔和克制)$/.test(name ?? "");
}

/** Local sampling cannot identify typefaces, materials, objects or light direction. */
export function buildLocalDecomposition(
  node: Pick<
    CanvasNode,
    | "name"
    | "analyzedColors"
    | "analyzedLock"
    | "analyzedPaletteName"
    | "analyzedRatio"
    | "analyzedSize"
    | "analyzedFocus"
    | "analyzedLayouts"
    | "analyzedMoodTags"
    | "decomposition"
  >,
): DesignDecomposition {
  const colors = [...(node.analyzedColors ?? [])];
  const lockColor = node.analyzedLock || colors[Math.min(2, colors.length - 1)];
  const moodTags = [...(node.analyzedMoodTags ?? [])];
  const paletteName = node.analyzedPaletteName;
  const oldPreset = isLegacyPalette(paletteName);
  const lighting = moodTags.filter((tag) => /^(高对比光影|高对比|低对比|中等对比|柔和过渡)$/.test(tag));
  return {
    source: "local",
    updatedAt: Date.now(),
    palette: {
      name: paletteName && !oldPreset ? paletteName : colors.length ? `${colors.length} 色取样` : "",
      colors,
      lockColor,
      mood: moodTags[0],
    },
    layout: {
      skeleton: node.analyzedLayouts?.[0] || "大图沉浸",
      ratio: node.analyzedRatio || "3:4",
      focalPoint: node.analyzedFocus ?? "",
      whitespace: "",
      summary: localComposition(node),
    },
    subject: {
      label: "原图主体",
      background: "原图背景",
      replaceable: true,
      cutoutImage: node.decomposition?.subject.cutoutImage,
    },
    typography: { style: "", hierarchy: "", tone: "" },
    texture: {
      lighting: lighting.join(" · ").replace("高对比光影", "高对比"),
      material: "",
      moodTags: moodTags.filter((tag) => !lighting.includes(tag) && tag !== "极简留白"),
    },
    dnaTraits: node.decomposition?.dnaTraits,
  };
}

/** Remove only the old local template fingerprint. Explicit edits live in dnaTraits. */
export function restoreLocalAnalysis(node: CanvasNode): CanvasNode {
  const d = node.decomposition;
  if (d?.source !== "local" || !/^(编辑感与人文温度|先锋科技与锋利秩序|高张力海报表达|克制留白与当代感)$/.test(d.typography?.tone)) {
    return node;
  }
  const local = buildLocalDecomposition({
    ...node,
    analyzedColors: node.analyzedColors ?? d.palette.colors,
    analyzedPaletteName: node.analyzedPaletteName ?? d.palette.name,
    analyzedMoodTags: node.analyzedMoodTags ?? d.texture.moodTags,
    analyzedRatio: node.analyzedRatio ?? d.layout.ratio,
    analyzedLayouts: node.analyzedLayouts ?? [d.layout.skeleton],
  });
  return { ...node, decomposition: local };
}

/**
 * Merges VLM semantic decomposition on top of local analysis while keeping
 * OKLab-extracted Hex colors strictly anchored (never trusting model-invented Hex).
 */
export function mergeVlmDecomposition(
  base: DesignDecomposition,
  vlm: VlmDeconstructFields,
): DesignDecomposition {
  const observed = (text?: string) => {
    const value = text?.trim();
    return value && !/^(?:无|无文字|无字体|无可辨文字|未识别|不适用|未知|无法判断|无法识别|不确定|\bnone\b|\bn\/a\b)$/i.test(value)
      ? value : undefined;
  };
  // An absent model field must not inherit a pixel heuristic or an earlier model answer.
  const nextMoodTags = (vlm.moodTags ?? []).map(observed).filter((tag): tag is string => !!tag).slice(0, 4);
  const nextSkeleton = vlm.layouts?.[0] || base.layout.skeleton;
  return {
    source: "vlm",
    updatedAt: Date.now(),
    palette: {
      ...base.palette,
      name: vlm.paletteName?.trim() || base.palette.name,
      mood: nextMoodTags[0],
    },
    layout: {
      ...base.layout,
      skeleton: nextSkeleton,
      focalPoint: observed(vlm.focalPoint) ?? "",
      whitespace: observed(vlm.whitespace) ?? "",
      summary: observed(vlm.layoutSummary) ||
        joinKnown(observed(vlm.focalPoint), observed(vlm.whitespace), vlm.layouts?.[0]),
    },
    subject: {
      ...base.subject,
      label: vlm.subjectLabel?.trim() || base.subject.label,
      background: vlm.backgroundDesc?.trim() || base.subject.background,
    },
    typography: {
      style: observed(vlm.typographyStyle) ?? "",
      hierarchy: observed(vlm.typographyHierarchy) ?? "",
      tone: "",
    },
    texture: {
      lighting: observed(vlm.lighting) ?? "",
      material: observed(vlm.material) ?? "",
      moodTags: nextMoodTags,
    },
    ...(base.dnaTraits ? { dnaTraits: base.dnaTraits } : {}),
  };
}

/**
 * Formats active decomposition dimensions into concise prompt directives
 * for mix / exploration engines.
 */
export function buildDecompositionPromptDirectives(
  decomp: DesignDecomposition,
  activeDims?: BorrowDimension[],
  options?: { isVisual?: boolean },
): string[] {
  const dims = new Set<BorrowDimension>(activeDims ?? ["palette", "composition", "texture", "mood"]);
  const directives: string[] = [];

  const add = (dim: DnaDimension, label: string) => {
    const value = dimensionValue(decomp, dim);
    if (value) directives.push(`${decomp.dnaTraits?.[dim]?.locked ? "[LOCKED HARD CONSTRAINT] " : ""}${label}: ${value}.`);
  };
  if (dims.has("composition")) {
    add("composition", "Composition blueprint");
    if (!options?.isVisual) add("typography", "Typography direction");
  }
  if (dims.has("texture")) {
    add("lighting", "Lighting");
    add("material", "Surface texture");
  }
  if (dims.has("mood")) add("mood", "Mood");
  return directives;
}

/**
 * Builds a reusable TechniqueItem ("技法卡") from a deconstructed reference asset
 * so users can apply the entire visual language to any future brand brief.
 */
export function buildBrandTechniqueFromDecomposition(
  node: CanvasNode,
  decomp: DesignDecomposition,
): TechniqueItem {
  const cleanName = (node.name || "参考设计").replace(/\.[^.]+$/, "").slice(0, 18);
  const styleDnaSummary = [
    decomp.palette.name && `Palette: ${decomp.palette.name}`,
    ...buildDecompositionPromptDirectives(decomp),
  ].filter(Boolean).join(" | ");

  return {
    id: `decomp-${Date.now()}-${node.id}`,
    name: `${cleanName} · 视觉语言`,
    description: joinKnown(decomp.palette.name, decomp.layout.skeleton, decomp.texture.lighting),
    badge: "设计解构",
    mode: "poster",
    styleStrength: "适中融合",
    styleDnaSummary,
    styleRefs: node.image
      ? [
          {
            image: node.image,
            dimensions: ["palette", "composition", "texture", "mood"],
            analyzedColors: decomp.palette.colors,
            analyzedLock: decomp.palette.lockColor,
            analyzedMoodTags: decomp.texture.moodTags,
            analyzedLayouts: [decomp.layout.skeleton],
          },
        ]
      : undefined,
    layouts: [decomp.layout.skeleton],
    ratio: decomp.layout.ratio,
    tags: [
      ...new Set([
        ...decomp.texture.moodTags,
        decomp.typography.style,
        decomp.texture.lighting,
      ]),
    ].filter(Boolean).slice(0, 6),
    colors: decomp.palette.colors,
    lockColor: decomp.palette.lockColor || decomp.palette.colors[0] || "#7C62FF",
  };
}

export interface DnaDimensionEntry {
  id: DnaDimension;
  label: string;
  color: string;
  summary: string;
  detail: string;
  locked: boolean;
  swatches?: string[];
  source: "local" | "vlm" | "user";
}

function dimensionValue(d: DesignDecomposition, dim: DnaDimension): string {
  const custom = d.dnaTraits?.[dim]?.summary?.trim();
  if (custom) return custom;
  switch (dim) {
    case "palette": return d.palette.name;
    case "composition": return d.layout.summary || joinKnown(d.layout.focalPoint, d.layout.whitespace);
    case "lighting": return d.texture.lighting;
    case "material": return d.texture.material;
    case "typography": return joinKnown(d.typography.style, d.typography.hierarchy, d.typography.tone);
    case "mood": return d.texture.moodTags.join(" · ");
  }
}

/** Projection for downstream consumers. Never forward the source subject or cutout. */
export function scopedDna(d: DesignDecomposition, dims: DnaDimension[]): DesignDecomposition {
  return {
    source: d.source,
    updatedAt: d.updatedAt,
    palette: dims.includes("palette")
      ? { name: d.palette.name, colors: d.palette.colors, lockColor: d.palette.lockColor }
      : { name: "", colors: [] },
    layout: dims.includes("composition") ? d.layout :
      { skeleton: "", ratio: "", focalPoint: "", whitespace: "", summary: "" },
    subject: { label: "", background: "", replaceable: false },
    typography: dims.includes("typography") ? d.typography : { style: "", hierarchy: "", tone: "" },
    texture: {
      lighting: dims.includes("lighting") ? d.texture.lighting : "",
      material: dims.includes("material") ? d.texture.material : "",
      moodTags: dims.includes("mood") ? d.texture.moodTags : [],
    },
    dnaTraits: Object.fromEntries(dims.filter((dim) => d.dnaTraits?.[dim]).map((dim) => [dim, d.dnaTraits![dim]])),
  };
}

/** Match the editable poster layer to the closest supported type family. */
export function dnaFontPersonality(d: DesignDecomposition): FontPersonality | undefined {
  const text = dimensionValue(d, "typography");
  if (/等宽|打字机|mono\b|monospace/i.test(text)) return "mono";
  if (/几何|圆体|geometric/i.test(text)) return "geometric";
  if (/无衬线|黑体|sans|grotes[kq]/i.test(text)) return "grotesque";
  if (/衬线|宋体|明朝|serif|editorial/i.test(text)) return "editorial";
  return undefined;
}

/** Empty ports may be wired before analysis, but must never start a paid run silently. */
export function dnaInputError(nodes: CanvasNode[], edges: CanvasEdge[], target: number, visual: boolean) {
  const wires = edges.filter((edge) => edge.to === target && edge.dimension &&
    nodes.some((node) => node.id === edge.from && !node.disabled));
  if (visual && wires.length && wires.every((edge) => edge.dimension === "typography")) {
    return "字体只用于海报排版，请切换到海报或断开字体连线";
  }
  for (const { from, dimension } of wires) {
    if (!dimension || (visual && dimension === "typography")) continue;
    const card = nodes.find((node) => node.id === from && node.kind === "dna");
    if (card && (!card.decomposition || (card.dnaActiveDims && !card.dnaActiveDims.includes(dimension)) ||
        !buildDnaDimensionDirective(card.decomposition, dimension))) {
      return `风格拆解的「${DNA_DIMENSION_META[dimension].label}」暂无内容，请先 AI 分析、双击填写或断开该连线`;
    }
  }
}

export function extractSixDimensionDna(
  node: Pick<
    CanvasNode,
    | "name"
    | "analyzedColors"
    | "analyzedLock"
    | "analyzedPaletteName"
    | "analyzedRatio"
    | "analyzedFocus"
    | "analyzedSize"
    | "analyzedLayouts"
    | "analyzedMoodTags"
    | "decomposition"
  >,
): DnaDimensionEntry[] {
  const decomp = node.decomposition ?? buildLocalDecomposition(node);
  const traits = decomp.dnaTraits ?? {};

  const details: Record<DnaDimension, string> = {
    palette: decomp.palette.colors.slice(0, 5).join(" · "),
    composition: joinKnown(decomp.layout.focalPoint, decomp.layout.whitespace),
    lighting: decomp.texture.lighting,
    material: decomp.texture.material,
    typography: decomp.typography.hierarchy,
    mood: decomp.texture.moodTags.join(" · "),
  };

  return DNA_DIMENSION_ORDER.map((id) => {
    const meta = DNA_DIMENSION_META[id];

    const override = traits[id];
    const customSummary = override?.summary?.trim();
    return {
      id,
      label: meta.label,
      color: meta.color,
      summary: customSummary || (id === "typography" && decomp.typography.style) || dimensionValue(decomp, id),
      detail: details[id],
      locked: Boolean(override?.locked),
      swatches: id === "palette" ? decomp.palette.colors.slice(0, 5) : undefined,
      source: customSummary ? "user" : decomp.source,
    };
  });
}

/**
 * Updates a single Design DNA dimension's summary or lock state immutably.
 */
export function updateDnaTrait(
  decomp: DesignDecomposition,
  dim: DnaDimension,
  patch: Partial<DnaTraitOverride>,
): DesignDecomposition {
  const prev = decomp.dnaTraits?.[dim] ?? {};
  const nextTrait: DnaTraitOverride = {
    ...prev,
    ...patch,
  };
  return {
    ...decomp,
    updatedAt: Date.now(),
    dnaTraits: {
      ...decomp.dnaTraits,
      [dim]: nextTrait,
    },
  };
}

/**
 * Formats a single transplanted Design DNA dimension into a strict anti-contamination
 * prompt directive for multi-source synthesis.
 */
export function buildDnaDimensionDirective(
  decomp: DesignDecomposition,
  dim: DnaDimension,
  options?: { isVisual?: boolean; sourceLabel?: string },
): string | null {
  if (dim === "typography" && options?.isVisual) return null;
  const trait = decomp.dnaTraits?.[dim];
  const lockPrefix = trait?.locked ? "[LOCKED HARD CONSTRAINT] " : "";
  const fromTag = options?.sourceLabel ? ` (from "${options.sourceLabel}")` : "";
  const value = dimensionValue(decomp, dim);
  if (!value && !(dim === "palette" && decomp.palette.colors.length)) return null;

  switch (dim) {
    case "palette": {
      const hexList = decomp.palette.colors.slice(0, 5).join(", ");
      return `${lockPrefix}Palette DNA${fromTag}: ${value}${hexList ? ` (${hexList})` : ""}. Transfer ONLY these exact color relationships and accents; discard all original objects and scene geometry from the palette reference.`;
    }
    case "composition": {
      return `${lockPrefix}Composition DNA${fromTag}: ${value}. Transfer ONLY framing, symmetry, and negative space rhythm; do not copy original subject or colors.`;
    }
    case "lighting": {
      return `${lockPrefix}Lighting DNA${fromTag}: ${value}. Transfer ONLY the specified lighting attributes; discard original objects and architecture.`;
    }
    case "material": {
      return `${lockPrefix}Material DNA${fromTag}: ${value}. Transfer ONLY surface finish, micro-texture, specular reflectance, and tactile medium; strictly preserve the target subject silhouette.`;
    }
    case "typography": {
      return `${lockPrefix}Typography DNA${fromTag}: ${value}. Follow this typographic personality and hierarchy without copying original words.`;
    }
    case "mood": {
      return `${lockPrefix}Atmosphere & Mood DNA${fromTag}: ${value}. Transfer ONLY emotional tone and visual tension without importing unrelated subjects.`;
    }
  }
}

/**
 * Builds the natural-language direction note for a deconstruct intent.
 */
export function buildIntentNote(intent: DeconstructIntent, decomp: DesignDecomposition): string {
  const layout = dimensionValue(decomp, "composition") || "原图构图";
  const lighting = dimensionValue(decomp, "lighting") || "原图光影";
  const typography = dimensionValue(decomp, "typography");
  switch (intent) {
    case "borrow_layout":
      return `严格沿用参考海报的排版结构（${layout}）${typography ? `，字体采用${typography}` : ""}，不要照搬原图主体或文案。`;
    case "swap_subject":
      return `保留参考图的构图骨架（${layout}）、${lighting}与${decomp.subject.background}，将画面中的「${decomp.subject.label}」无缝替换为用户上传的新产品主体；严格保护原产品颜色、包装与无标/原标外观，严禁虚构品牌标签，仅重绘背景与接触阴影。`;
    case "keep_lighting_swap_bg":
      return `完整保留当前前景主体「${decomp.subject.label}」以及${lighting}与原图材质，替换原有「${decomp.subject.background}」为全新干净高级的场景背景。`;
    case "apply_to_brand":
      return `将整套视觉语言（${DNA_DIMENSION_ORDER.map((dim) => dimensionValue(decomp, dim)).filter(Boolean).join("、")}）完整应用到当前品牌内容中。`;
  }
}

function decompositionForSource(src: CanvasNode): DesignDecomposition | null {
  if (src.disabled) return null;
  if (src.kind === "asset") {
    if (!src.image && !src.decomposition && !src.analyzedColors?.length) return null;
    return src.decomposition ?? buildLocalDecomposition(src);
  }
  if (src.kind === "edit" && src.artwork) {
    const colors = src.artwork.colors?.length ? src.artwork.colors : [src.artwork.bg, src.artwork.accent, src.artwork.fg];
    return buildLocalDecomposition({
      name: src.name,
      analyzedColors: colors,
      analyzedLock: src.artwork.accent,
      analyzedRatio: src.artwork.ratio,
      analyzedLayouts: [src.artwork.layout],
    });
  }
  if (src.kind === "style") {
    if (src.decomposition) return src.decomposition;
    if (!src.tags?.length && !src.images?.length && !src.analyzedColors?.length) return null;
    return buildLocalDecomposition({
      ...src.imageSettings?.[0],
      name: src.name,
      analyzedColors: src.analyzedColors ?? src.imageSettings?.[0]?.analyzedColors,
      analyzedMoodTags: src.tags?.length ? src.tags : src.imageSettings?.[0]?.analyzedMoodTags,
    });
  }
  return null;
}

/** Match each row to its effective input before preview, quoting or sending any image. */
export function dnaSources(id: number, nodes: CanvasNode[], edges: CanvasEdge[]) {
  const sources = new Map<DnaDimension, CanvasNode>();
  const incoming = edges.filter((e) => e.to === id);
  const active = (node: CanvasNode) => !node.disabled && !(node.kind === "edit" && node.stale);
  for (const edge of [...incoming.filter((e) => !e.dimension), ...incoming.filter((e) => e.dimension)]) {
    const src = nodes.find((n) => n.id === edge.from);
    if (!src || !active(src)) continue;
    let source = src;
    if (src.kind === "generate") {
      if (src.stale || src.status === "stale" || src.status === "error" || src.status === "running") continue;
      const label = nodes.find((n) => n.id === id)?.upstreamDirectionLabel;
      const selected = label ? src.directions?.find((d) => d.label === label)
        : src.directions?.find((d) => !d.error);
      if (!selected?.artwork || selected.error) continue;
      // Use only the chosen direction, never the exploration's own inputs.
      source = { ...src, kind: "edit", artwork: selected.artwork, image: selected.artwork.image };
    }
    if (src.kind === "style" && !src.images?.length && !src.image) {
      const member = nodes.find((n) => n.kind === "asset" && n.groupId === src.id && active(n) && n.image);
      const wired = edges.filter((e) => e.to === src.id && !e.dimension)
        .map((e) => nodes.find((n) => n.id === e.from))
        .find((n) => n && active(n) && (n.kind === "asset" || n.kind === "edit") && (n.image || n.artwork?.image));
      source = member ?? wired ?? src;
    }
    for (const dim of edge.dimension ? [edge.dimension] : DNA_DIMENSION_ORDER) sources.set(dim, source);
  }
  return sources;
}

function sourceImage(src: CanvasNode) {
  if (src.kind === "edit") return src.artwork?.image;
  return src.image || src.images?.[0];
}

export function dnaImages(sources: Map<DnaDimension, CanvasNode>) {
  const images = new Map<string, string>();
  for (const [dim, src] of sources) {
    const image = sourceImage(src);
    if (dim !== "palette" && image) images.set(fingerprintParts([imageFingerprint(image)]), image);
  }
  return images;
}

/** Only actual samples, model observations and explicit overrides are transferable here. */
function cardAnalysis(src: CanvasNode, cache: CanvasNode["dnaAnalysis"]) {
  const base = decompositionForSource(src);
  if (!base) return null;
  const image = sourceImage(src);
  const fields = image && cache?.[fingerprintParts([imageFingerprint(image)])];
  const sampled: DesignDecomposition = {
    ...base,
    source: "local",
    palette: {
      colors: base.palette.colors,
      lockColor: base.palette.lockColor,
      name: base.palette.colors.length ? `${base.palette.colors.length} 色取样` : "",
    },
    layout: { ...base.layout, skeleton: "", focalPoint: "", whitespace: "", summary: "" },
    texture: { lighting: "", material: "", moodTags: [] },
    typography: { style: "", hierarchy: "", tone: "" },
  };
  if (fields) return mergeVlmDecomposition(sampled, fields);
  return base.source === "vlm" ? base : sampled;
}

function sameStringArray(a?: readonly string[], b?: readonly string[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Reactively synchronizes standalone `dna` (Design DNA) nodes from their incoming edges:
 * - No incoming edges -> stays blank (NEVER fabricates default config).
 * - Single-dimension wire(s) (e.g. `palette` only) -> populates ONLY the wired dimension(s).
 * - Whole-card wire (`asset` / `edit` / `style`) -> populates all 6 real extracted dimensions.
 */
export function syncDnaNodes(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  if (!nodes.some((n) => n.kind === "dna")) return nodes;

  let changed = false;

  const next = nodes.map((n) => {
    if (n.kind !== "dna") return n;
    const sources = dnaSources(n.id, nodes, edges);
    if (!sources.size && (n.sourceRef || n.projectDnaSnapshot)) return n;
    const images = dnaImages(sources);
    const cache = n.dnaAnalysis;
    const retained = cache && Object.keys(cache).some((key) => !images.has(key))
      ? Object.fromEntries(Object.entries(cache).filter(([key]) => images.has(key)))
      : cache;
    const dimSourceMap = new Map<DnaDimension, { src: CanvasNode; decomp: DesignDecomposition }>();
    const results = new Map<CanvasNode, DesignDecomposition | null>();
    for (const [dim, src] of sources) {
      if (!results.has(src)) results.set(src, cardAnalysis(src, retained));
      let decomp = results.get(src);
      // Explicitly planned composition uses the measured focus only, never a suggested poster layout.
      if (dim === "composition" && decomp?.source === "local" && src.analyzedFocus &&
          edges.some(e => e.to === n.id && e.from === src.id && e.workflowSlot && e.dimension === dim)) {
        decomp = { ...decomp, layout: { ...decomp.layout, focalPoint: src.analyzedFocus, summary: localComposition(src) } };
      }
      if (decomp) dimSourceMap.set(dim, { src, decomp });
    }
    const activeDims = DNA_DIMENSION_ORDER.filter((dim) => dimSourceMap.has(dim));
    if (activeDims.length === 0) {
      if (!n.decomposition && !n.dnaAnalysis && !n.dnaActiveDims?.length && !n.colors?.length &&
          !n.analyzedColors?.length && n.status === "idle") return n;
      changed = true;
      return {
        ...n,
        status: "idle" as const,
        decomposition: undefined,
        dnaActiveDims: undefined,
        dnaOverrides: undefined,
        dnaAnalysis: undefined,
        analyzedRatio: undefined,
        analyzedLayouts: undefined,
        colors: undefined,
        lockColor: undefined,
        analyzedColors: undefined,
        analyzedLock: undefined,
        analyzedPaletteName: undefined,
        analyzedMoodTags: undefined,
        tags: undefined,
      };
    }

    const fallbackDecomp = dimSourceMap.values().next().value!.decomp;
    const palSrc = dimSourceMap.get("palette");
    const compSrc = dimSourceMap.get("composition");
    const lightSrc = dimSourceMap.get("lighting");
    const matSrc = dimSourceMap.get("material");
    const typoSrc = dimSourceMap.get("typography");
    const moodSrc = dimSourceMap.get("mood");

    // Pre-migration cards stored inherited and local overrides together.
    const overrides = n.dnaOverrides ?? (n.dnaActiveDims ? n.decomposition?.dnaTraits : undefined) ?? {};
    const preservedTraits: Partial<Record<DnaDimension, DnaTraitOverride>> = {};
    for (const dim of activeDims) {
      const existingTrait = overrides[dim];
      const upstreamTrait = dimSourceMap.get(dim)?.decomp.dnaTraits?.[dim];
      if (existingTrait || upstreamTrait) preservedTraits[dim] = { ...upstreamTrait, ...existingTrait };
    }

    const mergedDecomp: DesignDecomposition = {
      palette: palSrc
        ? palSrc.decomp.palette
        : { name: "", colors: [], lockColor: undefined, mood: undefined },
      layout: compSrc?.decomp.layout ?? { skeleton: "", ratio: "", focalPoint: "", whitespace: "", summary: "" },
      subject: fallbackDecomp.subject,
      typography: typoSrc?.decomp.typography ?? { style: "", hierarchy: "", tone: "" },
      texture: {
        lighting: lightSrc?.decomp.texture.lighting ?? "",
        material: matSrc?.decomp.texture.material ?? "",
        moodTags: moodSrc ? [...moodSrc.decomp.texture.moodTags] : [],
      },
      dnaTraits: Object.keys(preservedTraits).length ? preservedTraits : undefined,
      source: [...dimSourceMap.values()].some((v) => v.decomp.source === "vlm") ? "vlm" : "local",
      updatedAt: n.decomposition?.updatedAt ?? Date.now(),
    };

    const nextColors = palSrc?.decomp.palette.colors?.length
      ? [...palSrc.decomp.palette.colors]
      : undefined;
    const nextLock = palSrc?.decomp.palette.lockColor || palSrc?.src.analyzedLock;
    const moodOverride = preservedTraits.mood?.summary?.trim();
    const nextMoodTags = moodOverride ? [moodOverride] : moodSrc?.decomp.texture.moodTags?.length
      ? [...moodSrc.decomp.texture.moodTags]
      : undefined;

    const unchanged =
      n.status === "ready" &&
      n.dnaOverrides !== undefined &&
      retained === cache &&
      sameStringArray(n.dnaActiveDims, activeDims) &&
      sameStringArray(n.colors, nextColors) &&
      n.lockColor === nextLock &&
      sameStringArray(n.analyzedMoodTags, nextMoodTags) &&
      n.decomposition?.palette.name === mergedDecomp.palette.name &&
      n.decomposition?.layout.skeleton === mergedDecomp.layout.skeleton &&
      n.decomposition?.layout.focalPoint === mergedDecomp.layout.focalPoint &&
      n.decomposition?.texture.lighting === mergedDecomp.texture.lighting &&
      n.decomposition?.texture.material === mergedDecomp.texture.material &&
      n.decomposition?.typography.style === mergedDecomp.typography.style &&
      n.decomposition?.source === mergedDecomp.source &&
      JSON.stringify(n.decomposition) === JSON.stringify(mergedDecomp);

    if (unchanged) return n;

    changed = true;
    return {
      ...n,
      status: "ready" as const,
      projectDnaSnapshot: undefined,
      dnaActiveDims: activeDims,
      dnaOverrides: overrides,
      dnaAnalysis: retained,
      colors: nextColors,
      lockColor: nextLock,
      analyzedColors: nextColors,
      analyzedLock: nextLock,
      analyzedPaletteName: palSrc?.decomp.palette.name,
      analyzedRatio: compSrc?.decomp.layout.ratio,
      analyzedLayouts: compSrc?.decomp.layout.skeleton ? [compSrc.decomp.layout.skeleton] : undefined,
      analyzedMoodTags: nextMoodTags,
      tags: nextMoodTags,
      decomposition: mergedDecomp,
    };
  });

  return changed ? next : nodes;
}

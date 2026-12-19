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

function inferTypographyFromTags(tags: string[], paletteName: string): {
  style: string;
  hierarchy: string;
  tone: string;
} {
  const joined = `${tags.join(" ")} ${paletteName}`;
  if (/复古|纸感|暖|自然|优雅|编辑|杂志/.test(joined)) {
    return {
      style: "杂志衬线体",
      hierarchy: "衬线主标题 + 克制细体注脚",
      tone: "编辑感与人文温度",
    };
  }
  if (/科技|未来|霓虹|金属|玻璃|冷/.test(joined)) {
    return {
      style: "几何无衬线 / 等宽数字",
      hierarchy: "大字号紧凑标题 + 标签徽章",
      tone: "先锋科技与锋利秩序",
    };
  }
  if (/高对比|活力|炽热|暗调/.test(joined)) {
    return {
      style: "粗黑冲击标题体",
      hierarchy: "强字重反差 + 醒目视觉锚点",
      tone: "高张力海报表达",
    };
  }
  return {
    style: "现代中性无衬线",
    hierarchy: "清晰三层信息结构",
    tone: "克制留白与当代感",
  };
}

function inferLightingAndMaterial(tags: string[]): {
  lighting: string;
  material: string;
} {
  const joined = tags.join(" ");
  const lighting = /高对比/.test(joined)
    ? "高对比戏剧侧光"
    : /暗调/.test(joined)
      ? "低照度氛围轮廓光"
      : /明亮|清新/.test(joined)
        ? "通透自然漫射光"
        : "柔和棚拍均匀布光";

  const material = /金属/.test(joined)
    ? "微光泽金属拉丝"
    : /玻璃/.test(joined)
      ? "通透折射玻璃质感"
      : /纸感|复古/.test(joined)
        ? "细腻纸张纤维肌理"
        : /颗粒/.test(joined)
          ? "轻胶片颗粒质感"
          : /织物/.test(joined)
            ? "柔和哑光织物纹理"
            : "细腻哑光微颗粒";

  return { lighting, material };
}

function inferLayoutDetails(layouts: string[], ratio: string): {
  skeleton: string;
  focalPoint: string;
  whitespace: string;
  summary: string;
} {
  const skeleton = layouts[0] || "大图沉浸";
  if (skeleton === "杂志分栏") {
    return {
      skeleton,
      focalPoint: "左右黄金分栏",
      whitespace: "均衡编辑留白",
      summary: `${ratio} 左右分栏排版，图文分区清晰`,
    };
  }
  if (skeleton === "票面分区") {
    return {
      skeleton,
      focalPoint: "上下模块化分区",
      whitespace: "秩序化边界留白",
      summary: `${ratio} 票面结构分区，信息层级明确`,
    };
  }
  if (skeleton === "模块网格") {
    return {
      skeleton,
      focalPoint: "多格节奏网格",
      whitespace: "均分网格呼吸感",
      summary: `${ratio} 模块化网格排版，节奏工整`,
    };
  }
  return {
    skeleton,
    focalPoint: "居中视觉主体",
    whitespace: "大片氛围留白",
    summary: `${ratio} 大图沉浸构图，视觉重心突出`,
  };
}

/**
 * Builds a complete 5-dimension design decomposition from local image analysis
 * so every uploaded reference image can be inspected and remixed instantaneously
 * without requiring cloud AI.
 */
export function buildLocalDecomposition(
  node: Pick<
    CanvasNode,
    | "name"
    | "analyzedColors"
    | "analyzedLock"
    | "analyzedPaletteName"
    | "analyzedRatio"
    | "analyzedLayouts"
    | "analyzedMoodTags"
    | "decomposition"
  >,
): DesignDecomposition {
  const colors = node.analyzedColors?.length
    ? [...node.analyzedColors]
    : ["#161822", "#2D3248", "#6B728E", "#B6BCCF", "#ECEEF5"];
  const lockColor = node.analyzedLock || colors[Math.min(2, colors.length - 1)] || colors[0];
  const paletteName = node.analyzedPaletteName || "自然谐调色系";
  const ratio = node.analyzedRatio || "3:4";
  const layouts = node.analyzedLayouts?.length ? node.analyzedLayouts : ["大图沉浸"];
  const moodTags = node.analyzedMoodTags?.length
    ? [...node.analyzedMoodTags]
    : ["柔和过渡", "克制留白"];

  const layoutInfo = inferLayoutDetails(layouts, ratio);
  const typoInfo = inferTypographyFromTags(moodTags, paletteName);
  const textureInfo = inferLightingAndMaterial(moodTags);
  const cleanName = (node.name || "参考图").replace(/\.[^.]+$/, "");

  return {
    source: "local",
    updatedAt: Date.now(),
    palette: {
      name: paletteName,
      colors,
      lockColor,
      mood: moodTags[0] || "谐调配色",
    },
    layout: {
      skeleton: layoutInfo.skeleton,
      ratio,
      focalPoint: layoutInfo.focalPoint,
      whitespace: layoutInfo.whitespace,
      summary: layoutInfo.summary,
    },
    subject: {
      label: `${cleanName}核心主体`,
      background: moodTags.some((t) => /暗调/.test(t)) ? "深色氛围背景" : "简洁层次背景",
      replaceable: true,
      cutoutImage: node.decomposition?.subject.cutoutImage,
    },
    typography: typoInfo,
    texture: {
      lighting: textureInfo.lighting,
      material: textureInfo.material,
      moodTags,
    },
  };
}

/**
 * Merges VLM semantic decomposition on top of local analysis while keeping
 * OKLab-extracted Hex colors strictly anchored (never trusting model-invented Hex).
 */
export function mergeVlmDecomposition(
  base: DesignDecomposition,
  vlm: VlmDeconstructFields,
): DesignDecomposition {
  const nextMoodTags = vlm.moodTags?.length ? vlm.moodTags.slice(0, 4) : base.texture.moodTags;
  const nextSkeleton = vlm.layouts?.[0] || base.layout.skeleton;
  return {
    source: "vlm",
    updatedAt: Date.now(),
    palette: {
      ...base.palette,
      name: vlm.paletteName?.trim() || base.palette.name,
      mood: nextMoodTags[0] || base.palette.mood,
    },
    layout: {
      ...base.layout,
      skeleton: nextSkeleton,
      focalPoint: vlm.focalPoint?.trim() || base.layout.focalPoint,
      whitespace: vlm.whitespace?.trim() || base.layout.whitespace,
      summary:
        vlm.layoutSummary?.trim() ||
        `${base.layout.ratio} ${nextSkeleton} · ${vlm.focalPoint?.trim() || base.layout.focalPoint}`,
    },
    subject: {
      ...base.subject,
      label: vlm.subjectLabel?.trim() || base.subject.label,
      background: vlm.backgroundDesc?.trim() || base.subject.background,
    },
    typography: {
      ...base.typography,
      style: vlm.typographyStyle?.trim() || base.typography.style,
      hierarchy: vlm.typographyHierarchy?.trim() || base.typography.hierarchy,
    },
    texture: {
      lighting: vlm.lighting?.trim() || base.texture.lighting,
      material: vlm.material?.trim() || base.texture.material,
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

  if (dims.has("composition")) {
    directives.push(
      `Composition blueprint: ${decomp.layout.skeleton} (${decomp.layout.ratio}), focal point ${decomp.layout.focalPoint}, whitespace ${decomp.layout.whitespace}. ${decomp.layout.summary}.`,
    );
  }
  if (dims.has("texture") || dims.has("mood")) {
    const moodList = (decomp.texture.moodTags ?? []).join(", ");
    directives.push(
      `Lighting & surface texture: ${decomp.texture.lighting}, ${decomp.texture.material}${moodList ? ` (${moodList})` : ""}.`,
    );
  }
  if (!options?.isVisual && dims.has("composition")) {
    directives.push(
      `Typography direction: ${decomp.typography.style}, hierarchy ${decomp.typography.hierarchy} (${decomp.typography.tone}).`,
    );
  }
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
    `Palette: ${decomp.palette.name}`,
    `Layout: ${decomp.layout.skeleton} (${decomp.layout.focalPoint}, ${decomp.layout.whitespace})`,
    `Typography: ${decomp.typography.style} · ${decomp.typography.hierarchy}`,
    `Lighting & Texture: ${decomp.texture.lighting} · ${decomp.texture.material}`,
  ].join(" | ");

  return {
    id: `decomp-${Date.now()}-${node.id}`,
    name: `${cleanName} · 视觉语言`,
    description: `${decomp.palette.name} · ${decomp.layout.skeleton} · ${decomp.texture.lighting}`,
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
    ].slice(0, 6),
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

/**
 * Extracts the 6 first-class Design DNA rows (配色 / 构图 / 光影 / 材质 / 字体 / 氛围)
 * from a reference asset node, merging local analysis, VLM decomposition, and user overrides.
 */
export function extractSixDimensionDna(
  node: Pick<
    CanvasNode,
    | "name"
    | "analyzedColors"
    | "analyzedLock"
    | "analyzedPaletteName"
    | "analyzedRatio"
    | "analyzedLayouts"
    | "analyzedMoodTags"
    | "decomposition"
  >,
): DnaDimensionEntry[] {
  const decomp = node.decomposition ?? buildLocalDecomposition(node);
  const traits = decomp.dnaTraits ?? {};

  const rawMap: Record<DnaDimension, { summary: string; detail: string; swatches?: string[] }> = {
    palette: {
      summary: decomp.palette.name || "自然谐调色系",
      detail: decomp.palette.colors.slice(0, 5).join(" · "),
      swatches: decomp.palette.colors.slice(0, 4),
    },
    composition: {
      summary: `${decomp.layout.focalPoint} / ${decomp.layout.skeleton}`,
      detail: `${decomp.layout.ratio} · ${decomp.layout.whitespace}`,
    },
    lighting: {
      summary: decomp.texture.lighting,
      detail: "仅提取布光方向、明暗层次与色温，隔离原图物体",
    },
    material: {
      summary: decomp.texture.material,
      detail: "仅提取表面肌理、反光与触感介质",
    },
    typography: {
      summary: decomp.typography.style,
      detail: decomp.typography.hierarchy,
    },
    mood: {
      summary: decomp.texture.moodTags.slice(0, 2).join(" / ") || decomp.palette.mood || "克制氛围",
      detail: decomp.texture.moodTags.join(" · ") || decomp.typography.tone,
    },
  };

  return DNA_DIMENSION_ORDER.map((id) => {
    const meta = DNA_DIMENSION_META[id];
    const base = rawMap[id];
    const override = traits[id];
    const customSummary = override?.summary?.trim();
    return {
      id,
      label: meta.label,
      color: meta.color,
      summary: customSummary || base.summary,
      detail: base.detail,
      locked: Boolean(override?.locked),
      swatches: base.swatches,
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
  const custom = trait?.summary?.trim();

  switch (dim) {
    case "palette": {
      const name = custom || decomp.palette.name;
      const hexList = decomp.palette.colors.slice(0, 5).join(", ");
      return `${lockPrefix}Palette DNA${fromTag}: ${name} (${hexList}). Transfer ONLY these exact color relationships and accents; discard all original objects and scene geometry from the palette reference.`;
    }
    case "composition": {
      const comp = custom || `${decomp.layout.skeleton}, focal point ${decomp.layout.focalPoint}, whitespace ${decomp.layout.whitespace}`;
      return `${lockPrefix}Composition DNA${fromTag}: ${comp} (${decomp.layout.ratio}). Transfer ONLY framing, symmetry, and negative space rhythm; do not copy original subject or colors.`;
    }
    case "lighting": {
      const lighting = custom || decomp.texture.lighting;
      return `${lockPrefix}Lighting DNA${fromTag}: ${lighting}. Transfer ONLY light direction, key/rim contrast, shadow softness, and color temperature onto the target subject/scene; strictly discard original objects and architecture.`;
    }
    case "material": {
      const material = custom || decomp.texture.material;
      return `${lockPrefix}Material DNA${fromTag}: ${material}. Transfer ONLY surface finish, micro-texture, specular reflectance, and tactile medium; strictly preserve the target subject silhouette.`;
    }
    case "typography": {
      const typo = custom || `${decomp.typography.style} (${decomp.typography.hierarchy})`;
      return `${lockPrefix}Typography DNA${fromTag}: ${typo}, tone ${decomp.typography.tone}. Follow this typographic personality and hierarchy without copying original words.`;
    }
    case "mood": {
      const mood = custom || decomp.texture.moodTags.join(", ") || decomp.palette.mood || "cohesive editorial mood";
      return `${lockPrefix}Atmosphere & Mood DNA${fromTag}: ${mood}. Transfer ONLY emotional tone and visual tension without importing unrelated subjects.`;
    }
  }
}

/**
 * Builds the natural-language direction note for a deconstruct intent.
 */
export function buildIntentNote(intent: DeconstructIntent, decomp: DesignDecomposition): string {
  switch (intent) {
    case "borrow_layout":
      return `严格沿用参考海报的排版结构：${decomp.layout.skeleton}（${decomp.layout.focalPoint}，${decomp.layout.whitespace}），字体采用${decomp.typography.style}（${decomp.typography.hierarchy}），不要照搬原图主体或文案。`;
    case "swap_subject":
      return `保留参考图的构图骨架（${decomp.layout.skeleton}）、${decomp.texture.lighting}与${decomp.subject.background}，将画面中的「${decomp.subject.label}」无缝替换为用户上传的新产品主体；严格保护原产品颜色、包装与无标/原标外观，严禁虚构品牌标签，仅重绘背景与接触阴影。`;
    case "keep_lighting_swap_bg":
      return `完整保留当前前景主体「${decomp.subject.label}」以及原图的${decomp.texture.lighting}与${decomp.texture.material}质感，替换原有「${decomp.subject.background}」为全新干净高级的场景背景。`;
    case "apply_to_brand":
      return `将整套视觉语言（${decomp.palette.name}、${decomp.layout.skeleton}、${decomp.typography.style}、${decomp.texture.lighting}与${decomp.texture.material}）完整应用到当前品牌内容中。`;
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
    if (!src.tags?.length && !src.images?.length && !src.analyzedColors?.length) return null;
    return buildLocalDecomposition({
      name: src.name,
      analyzedColors: src.analyzedColors,
      analyzedMoodTags: src.tags,
    });
  }
  return null;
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
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let changed = false;

  const next = nodes.map((n) => {
    if (n.kind !== "dna") return n;
    const incoming = edges
      .filter((e) => e.to === n.id)
      .map((e) => ({ edge: e, src: byId.get(e.from) }))
      .filter((item): item is { edge: CanvasEdge; src: CanvasNode } =>
        Boolean(item.src && !item.src.disabled && !(item.src.kind === "edit" && item.src.stale)),
      );

    if (incoming.length === 0) {
      // Preserve explicitly detached snapshots (with sourceRef), otherwise keep completely empty
      if (n.sourceRef) return n;
      if (
        !n.decomposition &&
        !n.dnaActiveDims?.length &&
        !n.colors?.length &&
        !n.analyzedColors?.length &&
        n.status === "idle"
      ) {
        return n;
      }
      changed = true;
      return {
        ...n,
        status: "idle" as const,
        decomposition: undefined,
        dnaActiveDims: undefined,
        colors: undefined,
        lockColor: undefined,
        analyzedColors: undefined,
        analyzedLock: undefined,
        analyzedPaletteName: undefined,
        analyzedMoodTags: undefined,
        tags: undefined,
      };
    }

    const wholeSource = incoming.find((item) => !item.edge.dimension);
    const activeDimsSet = new Set<DnaDimension>();
    const dimSourceMap = new Map<DnaDimension, { src: CanvasNode; decomp: DesignDecomposition }>();

    if (wholeSource) {
      const decomp = decompositionForSource(wholeSource.src);
      if (decomp) {
        for (const dim of DNA_DIMENSION_ORDER) {
          activeDimsSet.add(dim);
          dimSourceMap.set(dim, { src: wholeSource.src, decomp });
        }
      }
    }

    // Specific single-dimension wires take precedence for their exact dimension
    for (const item of incoming) {
      if (!item.edge.dimension) continue;
      const decomp = decompositionForSource(item.src);
      if (!decomp) continue;
      activeDimsSet.add(item.edge.dimension);
      dimSourceMap.set(item.edge.dimension, { src: item.src, decomp });
    }

    const activeDims = DNA_DIMENSION_ORDER.filter((d) => activeDimsSet.has(d));
    if (activeDims.length === 0) {
      if (!n.decomposition && !n.dnaActiveDims?.length && n.status === "idle") return n;
      changed = true;
      return {
        ...n,
        status: "idle" as const,
        decomposition: undefined,
        dnaActiveDims: undefined,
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

    const preservedTraits: Partial<Record<DnaDimension, DnaTraitOverride>> = {};
    for (const dim of activeDims) {
      const existingTrait = n.decomposition?.dnaTraits?.[dim];
      const upstreamTrait = dimSourceMap.get(dim)?.decomp.dnaTraits?.[dim];
      if (existingTrait) preservedTraits[dim] = existingTrait;
      else if (upstreamTrait) preservedTraits[dim] = upstreamTrait;
    }

    const mergedDecomp: DesignDecomposition = {
      palette: palSrc
        ? palSrc.decomp.palette
        : { name: "", colors: [], lockColor: undefined, mood: undefined },
      layout: compSrc ? compSrc.decomp.layout : fallbackDecomp.layout,
      subject: fallbackDecomp.subject,
      typography: typoSrc ? typoSrc.decomp.typography : fallbackDecomp.typography,
      texture: {
        lighting: lightSrc ? lightSrc.decomp.texture.lighting : fallbackDecomp.texture.lighting,
        material: matSrc ? matSrc.decomp.texture.material : fallbackDecomp.texture.material,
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
    const nextMoodTags = moodSrc?.decomp.texture.moodTags?.length
      ? [...moodSrc.decomp.texture.moodTags]
      : undefined;

    const unchanged =
      n.status === "ready" &&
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
      dnaActiveDims: activeDims,
      colors: nextColors,
      lockColor: nextLock,
      analyzedColors: nextColors,
      analyzedLock: nextLock,
      analyzedPaletteName: palSrc?.decomp.palette.name,
      analyzedRatio: compSrc?.decomp.layout.ratio,
      analyzedLayouts: compSrc ? [compSrc.decomp.layout.skeleton] : undefined,
      analyzedMoodTags: nextMoodTags,
      tags: nextMoodTags,
      decomposition: mergedDecomp,
    };
  });

  return changed ? next : nodes;
}

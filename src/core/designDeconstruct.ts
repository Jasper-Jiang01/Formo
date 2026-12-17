import type { BorrowDimension, CanvasNode, DesignDecomposition, TechniqueItem } from "./types.ts";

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
    directives.push(
      `Lighting & surface texture: ${decomp.texture.lighting}, ${decomp.texture.material} (${decomp.texture.moodTags.join(", ")}).`,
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

/**
 * Builds the natural-language direction note for a deconstruct intent.
 */
export function buildIntentNote(intent: DeconstructIntent, decomp: DesignDecomposition): string {
  switch (intent) {
    case "borrow_layout":
      return `严格沿用参考海报的排版结构：${decomp.layout.skeleton}（${decomp.layout.focalPoint}，${decomp.layout.whitespace}），字体采用${decomp.typography.style}（${decomp.typography.hierarchy}），不要照搬原图主体或文案。`;
    case "swap_subject":
      return `保留参考图的构图骨架（${decomp.layout.skeleton}）、${decomp.texture.lighting}与${decomp.subject.background}，将画面中的「${decomp.subject.label}」无缝替换为用户上传的新产品主体，保持自然投影与光影融洽。`;
    case "keep_lighting_swap_bg":
      return `完整保留当前前景主体「${decomp.subject.label}」以及原图的${decomp.texture.lighting}与${decomp.texture.material}质感，替换原有「${decomp.subject.background}」为全新干净高级的场景背景。`;
    case "apply_to_brand":
      return `将整套视觉语言（${decomp.palette.name}、${decomp.layout.skeleton}、${decomp.typography.style}、${decomp.texture.lighting}与${decomp.texture.material}）完整应用到当前品牌内容中。`;
  }
}

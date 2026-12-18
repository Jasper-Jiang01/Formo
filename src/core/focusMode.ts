import { EXPLORATION_CARD_WIDTH } from "./canvasGroups.ts";
import type { ArtworkSpec, CanvasEdge, CanvasNode, CrossMixSlot, DirectionItem } from "./types.ts";
import type { SeriesItem } from "./seriesEngine.ts";
import { planArtworkMix } from "./directions.ts";
import {
  inferSemanticLayoutOrder,
  inferSemanticMotifSequence,
  inferSemanticPalette,
  inferSemanticTexture,
} from "./localSemantics.ts";
import { buildHeroRemixGraph, type HeroRemixPreset } from "./projects.ts";
import { ensureContrast } from "../features/exploration/colorUtils.ts";

export interface FocusStylePreset {
  id: string;
  label: string;
  paletteName: string;
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
  texture?: ArtworkSpec["texture"];
}

export const FOCUS_STYLE_PRESETS: readonly FocusStylePreset[] = [
  {
    id: "auto",
    label: "智能匹配需求氛围",
    paletteName: "语义智能配色",
    bg: "#161B26",
    fg: "#F5F7FF",
    accent: "#FF7749",
    colors: ["#161B26", "#26324A", "#FF7749", "#FFD166", "#F5F7FF"],
  },
  {
    id: "sunset",
    label: "落日橘海",
    paletteName: "落日橘海",
    bg: "#261421",
    fg: "#FFF4E8",
    accent: "#FF6B4A",
    colors: ["#261421", "#5B213A", "#FF6B4A", "#FFBE5C", "#FFF4E8"],
    texture: "dots",
  },
  {
    id: "fresh",
    label: "清爽果昔",
    paletteName: "清爽果昔",
    bg: "#FFF9E6",
    fg: "#1D2B22",
    accent: "#1FA67A",
    colors: ["#FFF9E6", "#FFE46B", "#1FA67A", "#FF7A45", "#1D2B22"],
    texture: "linen",
  },
  {
    id: "lunar",
    label: "深夜月蓝",
    paletteName: "深夜月蓝",
    bg: "#10162B",
    fg: "#F3F6FF",
    accent: "#6247EF",
    colors: ["#10162B", "#1F2B54", "#6247EF", "#38BDF8", "#F3F6FF"],
    texture: "mesh",
  },
  {
    id: "paper",
    label: "复古纸感",
    paletteName: "复古纸感",
    bg: "#F6EBDC",
    fg: "#211B19",
    accent: "#D95D39",
    colors: ["#F6EBDC", "#E4D1B9", "#D95D39", "#3B6E5C", "#211B19"],
    texture: "linen",
  },
  {
    id: "editorial",
    label: "极简黑金",
    paletteName: "极简黑金",
    bg: "#111110",
    fg: "#F6F3EC",
    accent: "#D4A853",
    colors: ["#111110", "#242320", "#D4A853", "#8E877B", "#F6F3EC"],
    texture: "lines",
  },
] as const;

export interface FocusBriefInput {
  /** 主标题（必填） */
  title: string;
  /** 次要信息（时间 / 卖点 / 副标题） */
  sub: string;
  /** 辅助信息（角标或行动词） */
  aux: string;
  /** 风格预设 ID */
  stylePresetId: string;
  /** 可选自由补充说明 */
  extraNote?: string;
  /** 可选参考图 Data URL */
  referenceImage?: string;
  /** 若从参考图提取了色板，可透传 */
  referenceColors?: string[];
}

export interface FocusGeneLabels {
  paletteName: string;
  layoutName: string;
  typographyMood: string;
}

export type FocusSlotId = "A" | "B" | "C";

export interface FocusDirectionCard {
  id: FocusSlotId;
  label: FocusSlotId;
  concept: string;
  rationale: string;
  genes: FocusGeneLabels;
  artwork: ArtworkSpec;
}

export interface FocusInheritanceSummary {
  kept: string[];
  changed: string[];
  uncertain: string[];
}

export interface FocusMixResult {
  artwork: ArtworkSpec;
  colorSource: FocusDirectionCard;
  layoutSource: FocusDirectionCard;
  inheritance: FocusInheritanceSummary;
  contrastNote?: string;
}

export interface FocusDemoSession {
  isDemo: true;
  title: string;
  input: FocusBriefInput;
  directions: FocusDirectionCard[];
  defaultColorId: FocusSlotId;
  defaultLayoutId: FocusSlotId;
}

const LAYOUT_HUMAN_NAME: Record<ArtworkSpec["layout"], string> = {
  hero: "大图沉浸",
  ticket: "票面分栏",
  split: "杂志对切",
  grid: "编辑网格",
};

const TYPOGRAPHY_MOOD_BY_LAYOUT: Record<ArtworkSpec["layout"], string> = {
  hero: "高张力展示黑体",
  ticket: "紧凑功能无衬线",
  split: "克制编辑衬线",
  grid: "理性几何网格体",
};

function deriveContrastTriplet(colors: string[], fallbackBg: string, fallbackAccent: string) {
  const bg = colors[0] || fallbackBg;
  const accent = colors[2] || colors[1] || fallbackAccent;
  const rawFg = colors[colors.length - 1] || "#F5F7FF";
  const fg = ensureContrast(rawFg, bg, 4.5).hex;
  return { bg, fg, accent };
}

/**
 * Generates 3 genuinely differentiated poster directions (A / B / C) from structured user brief.
 * Pure TypeScript, zero network dependency, deterministic & < 20ms.
 */
export function generateFocusDirections(input: FocusBriefInput): FocusDirectionCard[] {
  const title = input.title.trim();
  const sub = input.sub.trim();
  const auxRaw = input.aux.trim();
  // Never fabricate promotional copy when the user leaves secondary/aux fields blank.
  const badge = auxRaw && auxRaw.length <= 14 ? auxRaw : "";
  const cta = auxRaw && auxRaw.length <= 10 ? auxRaw : "";
  const combinedBrief = [title, sub, auxRaw, input.extraNote || ""].filter(Boolean).join(" · ");

  const preset =
    FOCUS_STYLE_PRESETS.find((p) => p.id === input.stylePresetId) ?? FOCUS_STYLE_PRESETS[0]!;
  const semanticPal = inferSemanticPalette(combinedBrief);
  const layoutOrder = inferSemanticLayoutOrder(combinedBrief);
  const motifs = inferSemanticMotifSequence(combinedBrief);
  const semanticTexture = motifs[0] ? inferSemanticTexture(motifs[0]) : undefined;

  // Build 3 distinct palette recipes for A, B, C
  const usePreset = preset.id !== "auto";
  const customRefColors =
    input.referenceColors && input.referenceColors.length >= 3 ? input.referenceColors : null;

  const paletteA = customRefColors
    ? {
        name: "参考图提取色",
        ...deriveContrastTriplet(customRefColors, preset.bg, preset.accent),
        colors: customRefColors.slice(0, 5),
        texture: semanticTexture,
      }
    : usePreset
      ? {
          name: preset.paletteName,
          bg: preset.bg,
          fg: ensureContrast(preset.fg, preset.bg, 4.5).hex,
          accent: preset.accent,
          colors: [...preset.colors],
          texture: preset.texture ?? semanticTexture,
        }
      : semanticPal
        ? {
            name: semanticPal.name,
            ...deriveContrastTriplet(semanticPal.colors, preset.bg, preset.accent),
            colors: semanticPal.colors.slice(0, 5),
            texture: semanticTexture,
          }
        : {
            name: "落日橘海",
            bg: "#261421",
            fg: "#FFF4E8",
            accent: "#FF6B4A",
            colors: ["#261421", "#5B213A", "#FF6B4A", "#FFBE5C", "#FFF4E8"],
            texture: "dots" as const,
          };

  const altPresets = FOCUS_STYLE_PRESETS.filter(
    (p) => p.id !== "auto" && p.paletteName !== paletteA.name,
  );
  const altB = altPresets[0] ?? FOCUS_STYLE_PRESETS[2]!;
  const altC = altPresets[1] ?? FOCUS_STYLE_PRESETS[4]!;

  const paletteB = {
    name: altB.paletteName,
    bg: altB.bg,
    fg: ensureContrast(altB.fg, altB.bg, 4.5).hex,
    accent: altB.accent,
    colors: [...altB.colors],
    texture: altB.texture ?? ("linen" as const),
  };

  const paletteC = {
    name: altC.paletteName,
    bg: altC.bg,
    fg: ensureContrast(altC.fg, altC.bg, 4.5).hex,
    accent: altC.accent,
    colors: [...altC.colors],
    texture: altC.texture ?? ("lines" as const),
  };

  const layouts: ArtworkSpec["layout"][] = [
    layoutOrder[0] ?? "hero",
    layoutOrder[1] ?? "ticket",
    layoutOrder[2] ?? "split",
  ];

  const specs = [
    { id: "A" as const, pal: paletteA, layout: layouts[0]!, motif: motifs[0] },
    { id: "B" as const, pal: paletteB, layout: layouts[1]!, motif: motifs[1] },
    { id: "C" as const, pal: paletteC, layout: layouts[2]!, motif: motifs[2] },
  ];

  return specs.map(({ id, pal, layout, motif }) => {
    const layoutName = LAYOUT_HUMAN_NAME[layout];
    const typographyMood = TYPOGRAPHY_MOOD_BY_LAYOUT[layout];
    const artwork: ArtworkSpec = {
      mode: "poster",
      layout,
      ratio: "3:4",
      bg: pal.bg,
      fg: pal.fg,
      accent: pal.accent,
      colors: pal.colors,
      visualMotif: motif,
      texture: pal.texture,
      title,
      sub,
      badge,
      cta,
      idea: `${pal.name} · ${layoutName}`,
      ...(input.referenceImage ? { image: input.referenceImage } : {}),
    };
    return {
      id,
      label: id,
      concept: `${pal.name} · ${layoutName}`,
      rationale: `采用「${pal.name}」色系与「${layoutName}」骨架，呈现${typographyMood}气质`,
      genes: {
        paletteName: pal.name,
        layoutName,
        typographyMood,
      },
      artwork,
    };
  });
}

function toCrossMixSlot(card: FocusDirectionCard, nodeId = 2): CrossMixSlot {
  return {
    nodeId,
    directionId: `focus-${card.id.toLowerCase()}`,
    version: 1,
    label: card.label,
    concept: card.concept,
    artwork: card.artwork,
  };
}

/**
 * Composes the D deliverable from selected color & layout sources using the core planArtworkMix engine,
 * plus an honest inheritance breakdown (kept / changed / uncertain).
 */
export function composeFocusResult(
  directions: FocusDirectionCard[],
  colorId: FocusSlotId,
  layoutId: FocusSlotId,
): FocusMixResult {
  const colorSource = directions.find((d) => d.id === colorId) ?? directions[0]!;
  const layoutSource = directions.find((d) => d.id === layoutId) ?? directions[1] ?? directions[0]!;

  const plan = planArtworkMix(toCrossMixSlot(layoutSource), toCrossMixSlot(colorSource));
  const sameSource = colorSource.id === layoutSource.id;

  const kept: string[] = [
    `保留了 ${layoutSource.label} 稿的「${layoutSource.genes.layoutName}」版式骨架与「${layoutSource.genes.typographyMood}」层级`,
    `完整保留主标题「${layoutSource.artwork.title}」与全部设定文案`,
  ];

  const changed: string[] = sameSource
    ? [`当前配色与版式均来自 ${colorSource.label} 稿，保留完整原始气质`]
    : [
        `借用了 ${colorSource.label} 稿的「${colorSource.genes.paletteName}」背景、主色与强调色`,
        "已自动检查并校准文字与背景对比度（满足 WCAG 4.5:1 可读标准）",
      ];

  const uncertain: string[] = [];
  if (sameSource) {
    uncertain.push("你选择了同一张稿的配色和版式，可以点「换个组合」试试跨稿混搭（例如借 A 配色 + 留 B 版式）");
  }
  if (plan.note) {
    uncertain.push(`配色融合提醒：${plan.note}`);
  }
  uncertain.push("导出 SVG 在 Figma / Illustrator 打开时，如本机缺少中文字体将回退为系统默认黑体，可直接在图层中替换");

  return {
    artwork: plan.artwork,
    colorSource,
    layoutSource,
    inheritance: { kept, changed, uncertain },
    contrastNote: plan.note,
  };
}

/**
 * Materializes a Focus Mode session into a standard non-overlapping canvas graph:
 * Brief (1) -> Generate (2, A/B/C) -> Mix (3, D), ready for "继续编辑".
 */
export function materializeFocusGraph(
  input: FocusBriefInput,
  directions: FocusDirectionCard[],
  result: FocusMixResult,
  seriesItems?: SeriesItem[],
): { nodes: CanvasNode[]; edges: CanvasEdge[]; mixNodeId: number; seriesNodeId?: number } {
  const briefText = [input.title, input.sub, input.aux, input.extraNote || ""]
    .filter(Boolean)
    .join(" · ");

  const briefNode: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 40,
    y: 48,
    width: 360,
    title: input.title.trim() || "聚焦混搭需求",
    text: briefText,
    lockedCount: 4,
    lockedFacts: {
      title: result.artwork.title,
      sub: result.artwork.sub,
      badge: result.artwork.badge,
      cta: result.artwork.cta,
    },
    lockedSnippets: [],
    savedAt: Date.now(),
  };

  const genDirections: DirectionItem[] = directions.map((d) => ({
    id: `focus-${d.id.toLowerCase()}`,
    label: d.label,
    concept: d.concept,
    rationale: d.rationale,
    artwork: d.artwork,
  }));

  const borrowIdx = Math.max(0, directions.findIndex((d) => d.id === result.colorSource.id));
  const keepIdx = Math.max(0, directions.findIndex((d) => d.id === result.layoutSource.id));

  const genNode: CanvasNode = {
    id: 2,
    kind: "generate",
    x: 472,
    y: 48,
    width: EXPLORATION_CARD_WIDTH,
    mode: "poster",
    ratio: "3:4",
    directionCount: 3,
    status: "ready",
    source: `聚焦模式生成：${result.colorSource.genes.paletteName} + ${result.layoutSource.genes.layoutName}`,
    borrowIdx,
    keepIdx,
    directions: genDirections,
  };

  const mixNode: CanvasNode = {
    id: 3,
    kind: "mix",
    x: 472 + EXPLORATION_CARD_WIDTH + 72,
    y: 48,
    width: 360,
    status: "ready",
    reason: `借 ${result.colorSource.label} 的「${result.colorSource.genes.paletteName}」配色 + 留 ${result.layoutSource.label} 的「${result.layoutSource.genes.layoutName}」版式`,
    mixPicks: {
      palette: `gen:2:focus-${result.colorSource.id.toLowerCase()}`,
      layout: `gen:2:focus-${result.layoutSource.id.toLowerCase()}`,
      copy: `gen:2:focus-${result.layoutSource.id.toLowerCase()}`,
    },
    artwork: result.artwork,
  };

  const nodes: CanvasNode[] = [briefNode, genNode, mixNode];
  const edges: CanvasEdge[] = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
  ];

  if (seriesItems?.length) {
    nodes.push({
      id: 4,
      kind: "series",
      x: mixNode.x + mixNode.width + 72,
      y: 48,
      width: 540,
      status: "ready",
      reason: `从 D 稿延展 ${seriesItems.length} 种联动尺寸`,
      seriesItems,
    });
    edges.push({ from: 3, to: 4 });
    return { nodes, edges, mixNodeId: 3, seriesNodeId: 4 };
  }

  return {
    nodes,
    edges,
    mixNodeId: 3,
  };
}

/**
 * Builds an isolated demo Focus Mode session (1.1) from the hero preset.
 * Never reads from or writes to the original "default" (月球漫游) project.
 */
export function buildIsolatedDemoFocusState(preset?: HeroRemixPreset): FocusDemoSession {
  const effectivePreset: HeroRemixPreset = preset ?? {
    colorId: "sunset",
    layoutId: "ticket",
  };
  const hero = buildHeroRemixGraph(effectivePreset);
  const gen = hero.nodes.find((n) => n.kind === "generate");
  const brief = hero.nodes.find((n) => n.kind === "brief");
  const rawDirs = gen?.directions ?? [];

  const slots: FocusSlotId[] = ["A", "B", "C"];
  const demoPaletteNames: Record<FocusSlotId, string> = {
    A: effectivePreset.colorId === "paper" ? "森林剪纸" : "落日橘海",
    B: effectivePreset.colorId === "paper" ? "落日橘海" : "森林剪纸",
    C: "深灰编辑",
  };
  const directions: FocusDirectionCard[] = rawDirs.slice(0, 3).map((d, idx) => {
    const id = slots[idx] ?? "A";
    const layoutName = LAYOUT_HUMAN_NAME[d.artwork.layout] ?? "编辑网格";
    const typographyMood = TYPOGRAPHY_MOOD_BY_LAYOUT[d.artwork.layout] ?? "现代无衬线";
    const paletteName = demoPaletteNames[id];
    return {
      id,
      label: id,
      concept: `${paletteName} · ${layoutName}`,
      rationale: `采用「${paletteName}」色系与「${layoutName}」骨架，呈现${typographyMood}气质`,
      genes: {
        paletteName,
        layoutName,
        typographyMood,
      },
      artwork: d.artwork,
    };
  });

  const firstArt = directions[0]?.artwork;
  return {
    isDemo: true,
    title: "我的第一次混搭（演示副本）",
    input: {
      title: brief?.title || firstArt?.title || "月球漫游",
      sub: firstArt?.sub || "12.19 19:30 / 佘山天文台",
      aux: firstArt?.cta || "立即报名",
      stylePresetId: effectivePreset.colorId === "paper" ? "paper" : "sunset",
    },
    directions,
    defaultColorId: "A",
    defaultLayoutId: "B",
  };
}

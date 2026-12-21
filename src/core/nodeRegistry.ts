import { inputs, type Kind } from "../features/exploration/graph.ts";
import type { CanvasNode } from "./types.ts";

export interface NodePromptContext {
  briefText?: string;
  paletteName?: string;
  paletteColors?: string[];
  lockColor?: string;
  moodTags?: string[];
  ratio?: string;
  layouts?: string[];
  hasMedia?: boolean;
}

export interface NodePluginDefinition {
  kind: Kind;
  label: string;
  color: string;
  tip: string;
  group: "core" | "aux" | "legacy";
  inputs: Kind[];
  isGene?: boolean;
  /** Whether this node provides meaningful material for an exploration run. */
  hasExploreContent(node: CanvasNode): boolean;
  /** Short human-readable summary tag for upstream borrow display. */
  describeUpstream?(node: CanvasNode): string | null;
  /** Structured contribution extracted for prompt/planning context. */
  toPromptContext?(node: CanvasNode): NodePromptContext;
}

export function assetRoleLabel(role?: string) {
  if (role === "Logo") return "Logo";
  return role === "只作参考" ? "风格参考" : "主图";
}

export const NODE_REGISTRY: Record<Kind, NodePluginDefinition> = {
  asset: {
    kind: "asset",
    label: "主图",
    color: "#14b8a6",
    tip: "放入要修改或保留的主体，支持裁剪、调色和主体保护",
    group: "core",
    inputs: inputs.asset,
    hasExploreContent: (n) => Boolean(n.image),
    describeUpstream: (n) => {
      const label = assetRoleLabel(n.role);
      return n.image ? `${label}:${n.name || label}` : null;
    },
    toPromptContext: (n) => ({
      hasMedia: Boolean(n.image),
      paletteName: n.analyzedPaletteName,
      paletteColors: n.analyzedColors,
      lockColor: n.analyzedLock,
      moodTags: n.analyzedMoodTags,
      ratio: n.analyzedRatio,
      layouts: n.analyzedLayouts,
    }),
  },
  mutation: {
    kind: "mutation",
    label: "灵感突变",
    color: "var(--al-accent)",
    tip: "从一份原稿试出三个方向，固定喜欢的效果，继续尝试新配色、构图和纹理",
    group: "aux",
    inputs: inputs.mutation,
    hasExploreContent: (n) => Boolean(n.mutationResult && !n.stale),
    describeUpstream: (n) => n.mutationResult && !n.stale ? "灵感突变" : null,
    toPromptContext: (n) => ({ hasMedia: Boolean(n.image && !n.stale) }),
  },
  material: {
    kind: "material",
    label: "材质转换",
    color: "var(--al-accent)",
    tip: "为主图试换金属、玻璃、陶瓷、绒毛或木纹，保留原图",
    group: "aux",
    inputs: inputs.material,
    hasExploreContent: (n) => Boolean(n.image && !n.stale),
    describeUpstream: (n) => n.image && !n.stale ? "材质转换" : null,
    toPromptContext: (n) => ({ hasMedia: Boolean(n.image && !n.stale) }),
  },
  model3d: {
    kind: "model3d",
    label: "3D 模型",
    color: "#38bdf8",
    tip: "导入 .glb/.obj 或选用内置 3D 白模，旋转锁定机位与布光连入探索渲染",
    group: "aux",
    inputs: inputs.model3d,
    hasExploreContent: (n) => Boolean(n.image),
    describeUpstream: (n) =>
      n.image ? `3D:${n.model3d?.fileName || n.name || "白模视角"}` : null,
    toPromptContext: (n) => ({
      hasMedia: Boolean(n.image),
    }),
  },
  brief: {
    kind: "brief",
    label: "关键词",
    color: "#4d8eff",
    tip: "输入关键词或画面描述，锁定必留信息并展开探索",
    group: "core",
    inputs: inputs.brief,
    hasExploreContent: (n) =>
      Boolean(
        n.text?.trim() ||
          n.title?.trim() ||
          Object.values(n.lockedFacts ?? {}).some((v) => v?.trim()),
      ),
    describeUpstream: (n) =>
      n.title?.trim() || n.text?.trim() ? `关键词:${(n.title || n.text || "").slice(0, 12)}` : null,
    toPromptContext: (n) => ({
      briefText: [n.title, n.text].filter(Boolean).join(" · ") || undefined,
    }),
  },
  style: {
    kind: "style",
    label: "参考",
    color: "#22d3ee",
    tip: "借用图片的配色、构图或质感，可将多张参考分别连入探索",
    group: "core",
    inputs: inputs.style,
    isGene: true,
    hasExploreContent: (n) => Boolean(n.images?.length || n.tags?.length),
    describeUpstream: (n) => `参考:${n.name || "风格"}`,
    toPromptContext: (n) => ({
      hasMedia: Boolean(n.images?.length),
      moodTags: n.tags,
    }),
  },
  generate: {
    kind: "generate",
    label: "探索",
    color: "#8b74ff",
    tip: "结合主图、参考和关键词，生成多个设计方向",
    group: "core",
    inputs: inputs.generate,
    hasExploreContent: (n) => Boolean(n.note?.trim() || n.directions?.length),
  },
  mix: {
    kind: "mix",
    label: "混搭",
    color: "#eeeeec",
    tip: "选一张底图，借用其他来源的配色、构图或光影，合成一张新图",
    group: "core",
    inputs: inputs.mix,
    hasExploreContent: (n) => Boolean(n.artwork),
    describeUpstream: (n) => (n.artwork ? `混搭:${n.reason || "跨稿合成"}` : null),
    toPromptContext: (n) => ({
      hasMedia: Boolean(n.artwork?.image),
      paletteColors: n.artwork?.colors,
      ratio: n.artwork?.ratio,
    }),
  },
  palette: {
    kind: "palette",
    label: "配色",
    color: "#f472b6",
    tip: "可跨分支复用的色板资产块，支持主色锁定",
    group: "aux",
    inputs: inputs.palette,
    isGene: true,
    hasExploreContent: (n) => Boolean(n.colors?.length),
    describeUpstream: (n) => `配色:${n.name || "自定"}`,
    toPromptContext: (n) => ({
      paletteName: n.name,
      paletteColors: n.colors,
      lockColor: n.lockColor,
    }),
  },
  dna: {
    kind: "dna",
    label: "风格拆解",
    color: "#a78bfa",
    tip: "把图片拆成可编辑、可复用的风格特征，单独拖线借用",
    group: "aux",
    inputs: inputs.dna,
    isGene: true,
    hasExploreContent: (n) => Boolean(n.decomposition || n.analyzedColors?.length || n.colors?.length),
    describeUpstream: (n) => `风格拆解 · ${n.name || n.decomposition?.palette.name || "参考图"}`,
    toPromptContext: (n) => ({
      paletteName: n.decomposition?.palette.name || n.name,
      paletteColors: n.colors?.length ? n.colors : n.analyzedColors,
      lockColor: n.lockColor || n.analyzedLock,
      moodTags: n.tags?.length ? n.tags : n.analyzedMoodTags,
    }),
  },
  layout: {
    kind: "layout",
    label: "排版",
    color: "#f59e0b",
    tip: "兼容旧画布的独立排版节点（新版已内置于探索）",
    group: "legacy",
    inputs: inputs.layout,
    hasExploreContent: (n) => Boolean(n.layouts?.length || n.ratio),
    toPromptContext: (n) => ({
      ratio: n.ratio,
      layouts: n.layouts,
    }),
  },
  edit: {
    kind: "edit",
    label: "编辑",
    color: "#c084fc",
    tip: "调整亮度/对比度/饱和度/色相、裁剪旋转与一键抠图",
    group: "aux",
    inputs: inputs.edit,
    hasExploreContent: (n) => Boolean(n.artwork?.image || n.image),
    toPromptContext: (n) => ({
      hasMedia: Boolean(n.artwork?.image || n.image),
    }),
  },
  mockup: {
    kind: "mockup",
    label: "样机",
    color: "#10b981",
    tip: "实景样机可将定稿一键贴合地铁灯箱、海报墙、手提袋、杂志、手机、咖啡杯等商业样机，支持 AI 实景精修与批量提案导出",
    group: "aux",
    inputs: inputs.mockup,
    hasExploreContent: (n) => Boolean(n.mockup),
    describeUpstream: (n) => (n.mockup ? `样机:${n.mockup.sceneId}` : null),
  },
  export: {
    kind: "export",
    label: "导出",
    color: "#fb923c",
    tip: "兼容旧画布的导出节点",
    group: "legacy",
    inputs: inputs.export,
    hasExploreContent: () => false,
  },
};

export function getNodePlugin(kind: Kind): NodePluginDefinition {
  return NODE_REGISTRY[kind];
}

export function listNodePlugins(group?: NodePluginDefinition["group"]): NodePluginDefinition[] {
  const all = Object.values(NODE_REGISTRY);
  return group ? all.filter((plugin) => plugin.group === group) : all;
}

export function hasUpstreamContent(upstream: CanvasNode[]): boolean {
  return upstream.some((node) => {
    const plugin = NODE_REGISTRY[node.kind];
    return plugin ? plugin.hasExploreContent(node) : false;
  });
}

export function summarizeUpstreamContext(upstream: CanvasNode[]): {
  descriptions: string[];
  moodTags: string[];
  paletteName?: string;
  paletteColors?: string[];
  lockColor?: string;
  ratio?: string;
  hasMedia: boolean;
} {
  const descriptions: string[] = [];
  const moodSet = new Set<string>();
  let paletteName: string | undefined;
  let paletteColors: string[] | undefined;
  let lockColor: string | undefined;
  let ratio: string | undefined;
  let hasMedia = false;

  for (const node of upstream) {
    const plugin = NODE_REGISTRY[node.kind];
    if (!plugin) continue;
    const desc = plugin.describeUpstream?.(node);
    if (desc) descriptions.push(desc);
    const ctx = plugin.toPromptContext?.(node);
    if (!ctx) continue;
    if (ctx.hasMedia) hasMedia = true;
    if (ctx.moodTags?.length) {
      for (const tag of ctx.moodTags) moodSet.add(tag);
    }
    if (ctx.paletteColors?.length && !paletteColors) {
      paletteColors = ctx.paletteColors;
      paletteName = ctx.paletteName;
      lockColor = ctx.lockColor;
    }
    if (ctx.ratio && !ratio) ratio = ctx.ratio;
  }

  return {
    descriptions,
    moodTags: [...moodSet],
    paletteName,
    paletteColors,
    lockColor,
    ratio,
    hasMedia,
  };
}

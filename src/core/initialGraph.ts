import type { ArtworkSpec, IconColorMode, VisualTreatment } from "@core/posterSvg.ts";
import { syncEditInputs } from "@core/editInputs.ts";
import type { CanvasEdge, CanvasNode, TechniqueItem } from "@core/types.ts";

export interface Snapshot {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export const LAYOUT_MAP: Record<string, ArtworkSpec["layout"]> = {
  大图沉浸: "hero",
  票面分区: "ticket",
  杂志分栏: "split",
  模块网格: "grid",
};

export const CONCEPT_INFO: Record<ArtworkSpec["layout"], { name: string; rationale: string }> = {
  hero: { name: "氛围沉浸", rationale: "满版视觉放大情绪张力，标题聚焦中心" },
  ticket: { name: "票面秩序", rationale: "高对比分区强化时间地点，扫描高效" },
  split: { name: "杂志分栏", rationale: "左右图文平衡留白，克制且具阅读节奏" },
  grid: { name: "模块网格", rationale: "卡片块清晰拆解多要点，节奏明快" },
};

export const DEFAULT_TECHNIQUES: TechniqueItem[] = [
  {
    id: "tech-metaphor",
    name: "换个比喻 · 三方向探索",
    description: "同一需求强制拉开氛围沉浸、票面秩序与杂志分栏 3 种构思",
    badge: "提案必用",
    layouts: ["大图沉浸", "票面分区", "杂志分栏"],
    ratio: "3:4",
    tags: ["暗调氛围", "高对比光影", "克制留白"],
    colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
    lockColor: "#6247EF",
  },
  {
    id: "tech-typography",
    name: "排印主导 · 票面秩序",
    description: "大标题 + 高对比信息分区，适合活动票根、市集海报与播客封面",
    badge: "系列复用",
    layouts: ["票面分区", "模块网格", "杂志分栏"],
    ratio: "3:4",
    tags: ["复古纸感", "高对比排印", "编号秩序"],
    colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"],
    lockColor: "#FF7749",
  },
];

export const VISUAL_TREATMENT_INFO: Record<VisualTreatment, { name: string; rationale: string }> = {
  clean: { name: "纯净修复", rationale: "保留图标主体轮廓，清理杂边并增强居中呼吸感" },
  glass: { name: "通透玻璃", rationale: "叠加柔和径向光晕与玻璃外框，提升现代通透质感" },
  matte: { name: "哑光浮雕", rationale: "低饱和卡面与细腻双层描边，强化层次与触感" },
  duotone: { name: "色板重塑", rationale: "以锁定主色构建高光环与氛围底色，统一视觉识别" },
};

export const ICON_COLOR_INFO: Record<IconColorMode, { name: string; rationale: string }> = {
  vivid: {
    name: "色彩还原增强",
    rationale: "提升图标本体饱和度与明暗对比，去除发灰发闷，背景保持纯净中性",
  },
  recolor: {
    name: "主色精准重塑",
    rationale: "将图标本体色相向目标主色校准，保留原透明通道与质感层次",
  },
  warm: { name: "暖调通透校色", rationale: "微调图标本体暖色增益与高光平衡，背景保持中性不抢戏" },
  cool: { name: "冷调清透校色", rationale: "微调图标本体冷色清晰度与通透感，背景保持中性不抢戏" },
};

// Only recognize the exact, unchanged demo shipped before edits had a direction link.
export function migrateExample(nodes: CanvasNode[], edges: CanvasEdge[], initial: Snapshot) {
  const card = nodes.find((n) => n.id === 7 && n.kind === "edit");
  if (
    !card ||
    card.editLink ||
    card.origins ||
    card.versions?.length ||
    card.currentVersion ||
    card.note ||
    card.reason !== "借用 A 的夜色，保留 B 的行程分区" ||
    card.verifiedCount !== 5 ||
    !edges.some((e) => e.from === 6 && e.to === 7) ||
    edges.filter((e) => e.to === 7).length !== 1 ||
    !nodes.some((n) => n.id === 6 && n.kind === "generate" && n.directions?.length)
  )
    return nodes;
  const [a, b] = initial.nodes.find((n) => n.id === 6)!.directions!;
  const { bg, fg, accent, colors } = a!.artwork;
  const old = { ...b!.artwork, bg, fg, accent, colors, layerColors: {} };
  if (JSON.stringify(card.artwork) !== JSON.stringify(old)) return nodes;
  return nodes.map((n) =>
    n === card ? { ...n, artwork: undefined, reason: undefined, verifiedCount: undefined } : n,
  );
}

export function createInitialGraph(): Snapshot {
  const dirA: ArtworkSpec = {
    layout: "hero",
    ratio: "3:4",
    bg: "#12162E",
    fg: "#F5F7FF",
    accent: "#8B74FF",
    colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "登月仪式感",
  };
  const dirB: ArtworkSpec = {
    layout: "ticket",
    ratio: "3:4",
    bg: "#FFF1DA",
    fg: "#211B19",
    accent: "#FF7749",
    colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "复古船票",
  };
  const dirC: ArtworkSpec = {
    layout: "split",
    ratio: "3:4",
    bg: "#102320",
    fg: "#E6FAF6",
    accent: "#14B8A6",
    colors: ["#0D1F1C", "#1B433B", "#14B8A6", "#6EE7D8", "#E6FAF6"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "夜空逃离",
  };

  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "brief",
      x: 40,
      y: 36,
      width: 380,
      title: "月球漫游",
      text: "12 月 19 日 19:30 · 佘山天文台集合，给第一次参加观星的人设计报名卡，按钮写立即报名。",
      lockedCount: 4,
      lockedFacts: {
        title: "月球漫游",
        sub: "12 月 19 日 19:30 · 佘山天文台",
        badge: "NO. 07",
        cta: "立即报名",
      },
      lockedSnippets: ["品牌名「月球漫游」", "按钮写立即报名"],
      savedAt: 1734180000000,
      idea: "登月仪式感",
      ideas: ["夜空逃离", "登月仪式感", "复古船票", "城市观星"],
    },
    {
      id: 2,
      kind: "asset",
      x: 40,
      y: 384,
      width: 320,
      name: "月夜摄影.jpg",
      image: "/moon.png",
      role: "作为主图",
      dimensions: ["palette", "composition", "mood"],
      analyzedColors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
      analyzedLock: "#6247EF",
      analyzedPaletteName: "月夜紫",
    },
    {
      id: 3,
      kind: "style",
      x: 40,
      y: 820,
      width: 260,
      name: "星夜票集",
      images: ["/moon.png"],
      tags: ["暗调氛围", "高对比光影", "冷调情绪"],
      strength: "适中融合",
    },
    {
      id: 4,
      kind: "palette",
      x: 468,
      y: 268,
      width: 428,
      name: "月夜紫",
      colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
      lockColor: "#6247EF",
      lockedColors: [],
    },
    {
      id: 6,
      kind: "generate",
      x: 988,
      y: 52,
      width: 668,
      mode: "poster",
      ratio: "3:4",
      layouts: ["大图沉浸", "票面分区", "杂志分栏"],
      status: "ready",
      source: "3 个差异方向",
      note: "三版拉开氛围、信息秩序与杂志分栏差距",
      borrowIdx: 0,
      keepIdx: 1,
      directions: [
        {
          id: "d-a",
          label: "A",
          concept: "氛围沉浸",
          rationale: "满版月夜摄影放大情绪张力，标题聚焦视觉中心",
          artwork: dirA,
        },
        {
          id: "d-b",
          label: "B",
          concept: "票面秩序",
          rationale: "高对比票根分区强化时间地点，信息扫描高效",
          artwork: dirB,
        },
        {
          id: "d-c",
          label: "C",
          concept: "杂志分栏",
          rationale: "左右图文分栏配松林冷绿，克制且具杂志感",
          artwork: dirC,
        },
      ],
    },
    {
      id: 7,
      kind: "edit",
      x: 1724,
      y: 52,
      width: 280,
      status: "idle",
    },
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 6 },
    { from: 2, to: 3 },
    { from: 2, to: 4 },
    { from: 2, to: 6 },
    { from: 3, to: 6 },
    { from: 4, to: 6 },
    { from: 6, to: 7 },
  ];
  return { nodes: syncEditInputs(nodes, edges), edges };
}

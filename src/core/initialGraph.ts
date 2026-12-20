import { EXPLORATION_CARD_WIDTH } from "./canvasGroups.ts";
import type { ArtworkSpec, IconColorMode, VisualTreatment } from "./posterSvg.ts";
import { syncEditInputs } from "./editInputs.ts";
import type { CanvasEdge, CanvasGroup, CanvasNode, TechniqueItem } from "./types.ts";

export interface Snapshot {
  creativeTask?: import("./creativeTask.ts").CreativeTask;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups?: CanvasGroup[];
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
    id: "tech-3d-clay",
    name: "3D 软萌黏土 · 系列视觉",
    description: "纯视觉配方 · 换主图即可稳定产出同系列 3D 黏土质感与柔和棚拍光影",
    badge: "视觉配方",
    mode: "visual",
    exploreDimension: "texture",
    divergence: "balanced",
    directionCount: 3,
    styleStrength: "适中融合",
    styleDnaSummary:
      "Soft matte 3D clay and vinyl toy rendering, rounded sculpted proportions, gentle studio rim lighting, clean soft-shadow backdrop, playful candy palette harmony.",
    layouts: [],
    ratio: "1:1",
    tags: ["3D黏土质感", "柔和棚拍光", "潮玩材质"],
    colors: ["#1E1B2E", "#7C6AF6", "#FF8A65", "#4DD0E1", "#FFF4E6"],
    lockColor: "#7C6AF6",
  },
  {
    id: "tech-editorial-anime",
    name: "通透手绘插画 · 光影氛围",
    description: "纯视觉配方 · 保留主体造型，探索自然逆光、通透笔触与空气感氛围",
    badge: "视觉配方",
    mode: "visual",
    exploreDimension: "style",
    divergence: "balanced",
    directionCount: 3,
    styleStrength: "适中融合",
    styleDnaSummary:
      "Luminous editorial illustration with delicate crisp linework, soft translucent watercolor shading, warm dappled sunlight, and airy atmospheric depth.",
    layouts: [],
    ratio: "3:4",
    tags: ["细腻手绘感", "通透空气光", "柔和氛围"],
    colors: ["#263829", "#74B878", "#F6D365", "#94B8F0", "#FFF9ED"],
    lockColor: "#74B878",
  },
  {
    id: "tech-metaphor",
    name: "换个比喻 · 三方向探索",
    description: "同一需求强制拉开氛围沉浸、票面秩序与杂志分栏 3 种构思",
    badge: "海报配方",
    mode: "poster",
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
    badge: "海报配方",
    mode: "poster",
    layouts: ["票面分区", "模块网格", "杂志分栏"],
    ratio: "3:4",
    tags: ["复古纸感", "高对比排印", "编号秩序"],
    colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"],
    lockColor: "#FF7749",
  },
];

export const VISUAL_TREATMENT_INFO: Record<VisualTreatment, { name: string; rationale: string }> = {
  clean: { name: "忠实精炼", rationale: "保留主体形态与辨识度，统一自然光影与细节精致度" },
  glass: { name: "光影跃迁", rationale: "强化方向性光影、通透高光与空间景深层次" },
  matte: { name: "材质重塑", rationale: "突出柔和哑光触感与丰富中间调，拉大主体与背景层次" },
  duotone: { name: "氛围实验", rationale: "放大主辅色彩对比与戏剧化情绪光影，探索更具记忆点的画面" },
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
    accent: "#6247EF",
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
    bg: "#F3F1FF",
    fg: "#16132B",
    accent: "#6247EF",
    colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#F3F1FF"],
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
    bg: "#1B2142",
    fg: "#EEF0FF",
    accent: "#6247EF",
    colors: ["#0D1229", "#1B2142", "#6247EF", "#C3B8FF", "#EEF0FF"],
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
      width: 340,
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
      y: 802,
      width: 320,
      name: "星夜票集",
      images: ["/moon.png"],
      tags: ["暗调氛围", "高对比光影", "冷调情绪"],
      strength: "适中融合",
    },
    {
      id: 4,
      kind: "palette",
      x: 976,
      y: 32,
      width: 320,
      name: "月夜紫",
      colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
      lockColor: "#6247EF",
      lockedColors: [],
    },
    {
      id: 6,
      kind: "generate",
      x: 544,
      y: 284,
      width: EXPLORATION_CARD_WIDTH,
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
          locks: { lockColor: "#6247EF" },
          artwork: dirA,
        },
        {
          id: "d-b",
          label: "B",
          concept: "票面秩序",
          rationale: "浅紫纸感票根分区强化时间地点，守住锁定主色且扫描高效",
          locks: { lockColor: "#6247EF" },
          artwork: dirB,
        },
        {
          id: "d-c",
          label: "C",
          concept: "杂志分栏",
          rationale: "左右图文分栏配月夜深靛，严守锁定主色且具杂志感",
          locks: { lockColor: "#6247EF" },
          artwork: dirC,
        },
      ],
    },
    {
      id: 7,
      kind: "edit",
      x: 544 + EXPLORATION_CARD_WIDTH + 128,
      y: 310,
      width: 320,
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

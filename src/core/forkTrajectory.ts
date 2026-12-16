import type { CanvasEdge, CanvasNode } from "./types.ts";
import type { ShareRecipe, TrajectoryStep } from "./shareContract.ts";

const LAYOUT_DISPLAY: Record<ShareRecipe["directions"][number]["layout"], string> = {
  hero: "大图沉浸",
  ticket: "票面分区",
  split: "杂志分栏",
  grid: "模块网格",
};

/**
 * Derive a fallback thinking trajectory from legacy ShareRecipes that don't have explicit `steps`.
 */
export function resolveTrajectorySteps(recipe: ShareRecipe): TrajectoryStep[] {
  if (recipe.steps && recipe.steps.length > 0) return recipe.steps;
  const steps: TrajectoryStep[] = [];
  if (recipe.references.length > 0) {
    const dims = [...new Set(recipe.references.flatMap((r) => r.dimensions))].slice(0, 4);
    const moods = [...new Set(recipe.references.flatMap((r) => r.moods))].slice(0, 4);
    steps.push({
      stage: "reference",
      dimensions: dims,
      ...(moods.length ? { moods } : {}),
    });
  }
  const primaryDir = recipe.directions[0];
  if (primaryDir?.colors.length) {
    steps.push({ stage: "palette", colors: primaryDir.colors });
  }
  steps.push({
    stage: "diverge",
    directionCount: recipe.directions.length,
    ratio: primaryDir?.ratio,
    layouts: [...new Set(recipe.directions.map((d) => d.layout))],
  });
  return steps;
}

/**
 * Unpack an anonymized ShareRecipe (thinking trajectory) into a ready-to-run Altera canvas workspace.
 * The user only needs to drop in their own reference image or replace the brief text to re-run
 * the original author's divergence workflow.
 */
export function buildWorkspaceFromShare(recipe: ShareRecipe): {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
} {
  const steps = resolveTrajectorySteps(recipe);
  const firstDir = recipe.directions[0];
  const paletteStep = steps.find((s) => s.stage === "palette");
  const moodStep = steps.find((s) => s.stage === "mood") ?? steps.find((s) => s.moods?.length);
  const divergeStep = steps.find((s) => s.stage === "diverge");

  const colors =
    (paletteStep?.colors?.length ? paletteStep.colors : firstDir?.colors)?.slice(0, 5) ?? [
      "#161615",
      "#7658F4",
      "#E3D1FF",
    ];
  const lockColor = firstDir?.accent || colors[1] || colors[0] || "#7658F4";
  const moodTags = [
    ...new Set([
      ...(moodStep?.moods ?? []),
      ...recipe.references.flatMap((r) => r.moods),
    ]),
  ].slice(0, 4);

  const uniqueLayouts = [
    ...new Set(recipe.directions.map((d) => LAYOUT_DISPLAY[d.layout])),
  ];
  const exploreDimension: CanvasNode["exploreDimension"] = divergeStep?.exploreDimension ?? "smart";

  const isVisual = recipe.mode === "visual";
  const nodes: CanvasNode[] = [
    ...(isVisual
      ? [
          {
            id: 5,
            kind: "asset" as const,
            x: 40,
            y: 40,
            width: 270,
            name: "拖入你的主图或图标",
            role: "作为主图" as const,
            dimensions: ["palette", "mood"] as ("palette" | "composition" | "texture" | "mood")[],
          },
        ]
      : []),
    {
      id: 1,
      kind: "brief",
      x: 40,
      y: isVisual ? 220 : 40,
      width: 270,
      title: isVisual ? "写下你的视觉修改方向" : "替换为你的设计主题",
      text: isVisual
        ? "已沿用原作者的视觉发散思路与色板骨架。拖入你的参考图并写下修改方向，再点右侧「开始探索」。"
        : "已沿用原作者的发散思路与配色骨架。在这里写下你的产品主题、活动时间或修改诉求，再点右侧「开始探索」。",
      lockedCount: 0,
      idea: "沿用灵感轨迹",
      ideas: ["沿用灵感轨迹", "克制留白", "强化主色", "反差对比"],
    },
    {
      id: 2,
      kind: "palette",
      x: 40,
      y: isVisual ? 440 : 280,
      width: 270,
      name: "复用的灵感色板",
      colors,
      lockColor,
      lockedColors: [lockColor],
      ratio: "主色 60% · 辅色 30% · 点缀 10%",
    },
  ];

  const edges: CanvasEdge[] = [
    ...(isVisual ? [{ from: 5, to: 4 }] : []),
    { from: 1, to: 4 },
    { from: 2, to: 4 },
  ];

  if (moodTags.length > 0) {
    nodes.push({
      id: 3,
      kind: "style",
      x: 40,
      y: isVisual ? 620 : 470,
      width: 270,
      name: "复用的情绪氛围",
      tags: moodTags,
      strength: "中",
      images: [],
    });
    edges.push({ from: 3, to: 4 });
  }

  nodes.push({
    id: 4,
    kind: "generate",
    x: 400,
    y: 40,
    width: 680,
    mode: isVisual ? "visual" : "poster",
    ratio: firstDir?.ratio ?? (isVisual ? "1:1" : "3:4"),
    directionCount: Math.max(2, Math.min(100, recipe.directions.length)),
    exploreDimension,
    layouts: uniqueLayouts.length ? uniqueLayouts : ["大图沉浸", "票面分区", "杂志分栏"],
    status: "idle",
    source: "已 Fork 灵感思路 · 替换左侧内容即可探索",
    borrowIdx: 0,
    keepIdx: recipe.directions.length > 1 ? 1 : 0,
    directions: [],
  });

  return { nodes, edges };
}

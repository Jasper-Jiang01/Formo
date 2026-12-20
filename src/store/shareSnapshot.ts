import { collectUpstreamNodes } from "./graphHelpers.ts";
import { layoutVocabulary, moodVocabulary } from "../core/ai/contracts.ts";
import { referencePlan, defaultDimensions, dimensionKeys } from "../core/references.ts";
import { normalizeHex } from "../features/exploration/colorUtils.ts";
import { directionLabel } from "../core/explorationSettings.ts";
import { shareRecipe, type ShareRecipe, type TrajectoryStep } from "../core/shareContract.ts";
import type { CanvasNode, CanvasEdge } from "../core/types.ts";

function swatches(colors?: string[]) {
  return (colors ?? []).map(normalizeHex).filter((c): c is string => !!c).slice(0, 8);
}
const ALLOWED_RATIOS = new Set(["1:1", "3:4", "4:5", "16:9", "9:16"]);
const ALLOWED_LAYOUTS = new Set(["hero", "ticket", "split", "grid"]);

function safeHex(val: string | undefined, fallback: string) {
  return normalizeHex(val ?? "") || fallback;
}

export function buildShareSnapshot(
  nodes: CanvasNode[], edges: CanvasEdge[], selectedIds: number[],
): ShareRecipe {
  const node = nodes.find((n) => n.id === selectedIds[0]);
  if (selectedIds.length !== 1 || !node || (node.kind !== "generate" && node.kind !== "edit"))
    throw new Error("请先选中一张有结果的探索卡或编辑卡");
  if (node.stale || node.status === "running")
    throw new Error("请在探索完成并更新结果后再分享");
  const arts = node.kind === "generate" ? node.directions?.map((d) => d.artwork)
    : node.artwork && [node.artwork];
  if (!arts?.length)
    throw new Error("当前节点还没有可分享的探索结果，请先运行探索");
  const isVisual =
    node.mode === "visual" ||
    arts.some((a) => a.mode === "visual" || Boolean(a.nativeSize) || Boolean(a.isAiGeneratedImage));
  const inputs = node.kind === "generate" ? collectUpstreamNodes(nodes, edges, node.id) : [];
  const references = referencePlan(inputs).refs.flatMap((ref) => {
    const dimensions = dimensionKeys.filter((d) => (ref.dimensions ?? defaultDimensions).includes(d));
    if (!dimensions.length) return [];
    return [{
      dimensions,
      colors: dimensions.includes("palette") ? swatches(ref.analyzedColors) : [],
      layouts: dimensions.includes("composition")
        ? layoutVocabulary.filter((l) => ref.analyzedLayouts?.includes(l)) : [],
      moods: dimensions.includes("mood")
        ? moodVocabulary.filter((m) => ref.analyzedMoodTags?.includes(m)).slice(0, 4) : [],
    }];
  });
  const directions = arts.slice(0, 4).map((a) => ({
    layout: (ALLOWED_LAYOUTS.has(a.layout) ? a.layout : "hero") as "hero" | "ticket" | "split" | "grid",
    layoutVariant: a.layoutVariant ?? "classic",
    ratio: (ALLOWED_RATIOS.has(a.ratio) ? a.ratio : isVisual ? "1:1" : "3:4") as "1:1" | "3:4" | "4:5" | "16:9" | "9:16",
    typography: a.typography ?? "balanced",
    texture: a.texture,
    bg: safeHex(a.bg, "#161615"),
    fg: safeHex(a.fg, "#F8FAFC"),
    accent: safeHex(a.accent, "#7658F4"),
    colors: swatches(a.colors),
    layerColors: Object.fromEntries((["bg", "title", "sub", "badge", "cta"] as const)
      .flatMap((key) => {
        const value = a.layerColors?.[key];
        const clean = value ? normalizeHex(value) : "";
        return clean ? [[key, clean]] : [];
      })),
  }));
  const steps: TrajectoryStep[] = [];
  if (references.length > 0) {
    const dims = [...new Set(references.flatMap((r) => r.dimensions))].slice(0, 4);
    steps.push({ stage: "reference", dimensions: dims });
  }
  const paletteNode = inputs.find((n) => n.kind === "palette" && !n.disabled);
  const paletteColors = swatches(paletteNode?.colors ?? arts[0]?.colors);
  if (paletteColors.length > 0) {
    steps.push({ stage: "palette", colors: paletteColors });
  }
  const styles = inputs.filter((n) => n.kind === "style" && !n.disabled);
  const allowedMoods = [
    ...new Set([
      ...moodVocabulary.filter((m) => styles.some((s) => s.tags?.includes(m))),
      ...references.flatMap((r) => r.moods),
    ]),
  ].slice(0, 4);
  if (allowedMoods.length > 0) {
    steps.push({ stage: "mood", moods: allowedMoods });
  }
  steps.push({
    stage: "diverge",
    directionCount: directions.length,
    ratio: directions[0]?.ratio as TrajectoryStep["ratio"],
    layouts: [...new Set(directions.map((d) => d.layout))],
    ...(node.exploreDimension ? { exploreDimension: node.exploreDimension } : {}),
  });
  if (
    node.kind === "generate" &&
    directions.length > 1 &&
    typeof node.borrowIdx === "number" &&
    typeof node.keepIdx === "number" &&
    node.borrowIdx !== node.keepIdx &&
    node.borrowIdx >= 0 &&
    node.keepIdx >= 0
  ) {
    steps.push({
      stage: "converge",
      borrowedFrom: directionLabel(node.borrowIdx),
      keptFrom: directionLabel(node.keepIdx),
    });
  } else if (node.kind === "edit") {
    steps.push({ stage: "converge", layouts: [directions[0]!.layout] });
  }
  const result = shareRecipe.safeParse({
    schema: "altera.share.v1",
    ...(isVisual ? { mode: "visual" as const } : {}),
    directions,
    references,
    steps,
  });
  if (!result.success) throw new Error("当前画幅、颜色或参考数量不支持分享，请检查所选结果");
  return result.data;
}

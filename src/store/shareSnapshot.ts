import { collectUpstreamNodes } from "./graphHelpers.ts";
import { layoutVocabulary, moodVocabulary } from "../core/ai/contracts.ts";
import { referencePlan, defaultDimensions, dimensionKeys } from "../core/references.ts";
import { normalizeHex } from "../features/exploration/colorUtils.ts";
import { shareRecipe, type ShareRecipe } from "../core/shareContract.ts";
import type { CanvasNode, CanvasEdge } from "../core/types.ts";

function swatches(colors?: string[]) {
  return (colors ?? []).map(normalizeHex).filter((c): c is string => !!c).slice(0, 8);
}
export function buildShareSnapshot(
  nodes: CanvasNode[], edges: CanvasEdge[], selectedIds: number[],
): ShareRecipe {
  const node = nodes.find((n) => n.id === selectedIds[0]);
  if (selectedIds.length !== 1 || !node || (node.kind !== "generate" && node.kind !== "edit"))
    throw new Error("请先选中一张有海报结果的探索卡或编辑卡");
  if (node.stale || node.status === "running")
    throw new Error("请在探索完成并更新结果后再分享");
  const arts = node.kind === "generate" ? node.directions?.map((d) => d.artwork)
    : node.artwork && [node.artwork];
  if (!arts?.length || arts.some((a) => a.mode === "visual" || a.nativeSize || a.isAiGeneratedImage))
    throw new Error("仅支持可编辑的版式海报，纯图和整张位图不会公开");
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
  const directions = arts.map((a) => ({
    layout: a.layout, layoutVariant: a.layoutVariant ?? "classic", ratio: a.ratio,
    typography: a.typography ?? "balanced", texture: a.texture,
    bg: normalizeHex(a.bg), fg: normalizeHex(a.fg), accent: normalizeHex(a.accent),
    colors: swatches(a.colors),
    layerColors: Object.fromEntries((["bg", "title", "sub", "badge", "cta"] as const)
      .flatMap((key) => {
        const value = a.layerColors?.[key];
        return value ? [[key, normalizeHex(value)]] : [];
      })),
  }));
  const result = shareRecipe.safeParse({ schema: "altera.share.v1", directions, references });
  if (!result.success) throw new Error("当前画幅、颜色或参考数量不支持分享，请检查所选结果");
  return result.data;
}

import { directionResult, type DirectionTask } from "../core/ai/contracts.ts";
import { capabilities, dispatchPlatform, needsCloudAuth, platformQuality, quote, type PlatformConfig } from "../core/platform.ts";
import type { ShareRecipe } from "../core/shareContract.ts";
import { renderExample, type PosterCopy } from "./renderExample.ts";

export async function guestQuote() {
  const service = await capabilities();
  if (needsCloudAuth(service)) throw new Error("请先登录后使用智能排版，仍可免费在本机换字");
  const quality = platformQuality(service, "balanced", "plan");
  if (!quality) throw new Error("平台排版暂不可用，仍可免费在本机换字");
  const config: PlatformConfig = {
    quality, routes: service.catalog[quality], maxTask: service.maxTask,
  };
  const { cost, label } = quote(config, "plan");
  return { config, label, cost, available: service.usage.available };
}

export async function planGuestPosters(
  recipe: ShareRecipe, copy: PosterCopy, config: PlatformConfig, signal: AbortSignal,
) {
  const layouts = [...new Set(recipe.directions.map((d) => d.layout))];
  const input: DirectionTask = {
    operation: "directions", mode: "poster", directionCount: recipe.directions.length,
    allowedLayouts: layouts, references: [], briefTitle: copy.title, briefText: copy.sub,
    idea: "", note: "根据新文案安排版式和信息层级，保留用户文字。", moodTags: [],
    paletteName: "", lockedFacts: { ...copy },
  };
  const response = await dispatchPlatform(config, "plan", input, signal);
  const choices = response.items[0]?.choices as { message?: { content?: string } }[] | undefined;
  const parsed = directionResult(input).parse(JSON.parse(choices?.[0]?.message?.content || "{}"));
  const remaining = recipe.directions.map((d) => d.layout);
  const artworks = renderExample(recipe, copy).map((art, i) => {
    const proposal = parsed.directions[i]!;
    if (!("layout" in proposal)) throw new Error("未返回海报版式");
    const index = remaining.indexOf(proposal.layout);
    const layout = remaining.splice(index < 0 ? 0 : index, 1)[0]!;
    return { ...art, layout };
  });
  return { artworks, model: response.model, notes: parsed.directions.map((d, i) =>
    "layout" in d && d.layout === artworks[i]?.layout ? d.rationale : "沿用示例的可用版式") };
}

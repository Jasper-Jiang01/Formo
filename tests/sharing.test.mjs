import assert from "node:assert/strict";
import { test } from "node:test";
import { source } from "./source.mjs";
const { createInitialGraph } = await import(source("store/initialGraph.ts"));
import { shareRecipe } from "../src/core/shareContract.ts";
import { renderExample, sampleCopy } from "../src/share/renderExample.ts";
import { planGuestPosters } from "../src/share/guestPlan.ts";
import { createLocalAssetRepository } from "../src/core/assetRepository.ts";
import { makeBlob, packWorkspace, unpackWorkspace } from "../src/core/assetStorage.ts";
import { editableSvg } from "../src/core/exportImage.ts";
import { buildWorkspaceFromShare, resolveTrajectorySteps } from "../src/core/forkTrajectory.ts";
const { buildShareSnapshot } = await import(source("store/shareSnapshot.ts"));

test("分享快照只保留白名单结构与已启用的直接参考，不泄露原文、图片、标识或凭据", () => {
  const { nodes, edges } = createInitialGraph();
  const asset = nodes.find((n) => n.id === 2);
  const gen = nodes.find((n) => n.id === 6);
  const dir = gen.directions[0];
  asset.dimensions = ["mood"];
  asset.analyzedMoodTags = ["清新", "private-mood"];
  asset.analyzedLayouts = ["模块网格"];
  dir.artwork.layerColors = { title: "#aabbcc", private: "private-hex" };
  Object.assign(dir.artwork, { title: "private-title", apiKey: "private-key", idea: "private-idea" });
  Object.assign(dir, { concept: "private-concept", label: "private-label", locks: { lockColor: "private" } });
  nodes.push({ ...asset, id: 81, image: "/unrelated.jpg" }, { ...asset, id: 82, image: "/disabled.jpg", disabled: true });
  edges.push({ from: 82, to: 6 });
  const before = structuredClone(nodes);
  const result = buildShareSnapshot(nodes, edges, [6]);
  assert.deepEqual(result.references, [{ dimensions: ["mood"], colors: [], layouts: [], moods: ["清新"] }]);
  assert.equal(result.directions.length, 3);
  assert.equal(result.directions[0].layerColors.title, "#AABBCC");
  assert.doesNotMatch(JSON.stringify(result), /private|moon|示例|月球|天文台|立即报名|apiKey|image|nodeId|d-a|\.jpg/);
  assert.deepEqual(nodes, before);
  assert.deepEqual(buildShareSnapshot(nodes, edges, [7]).references, []);
  assert.throws(() => buildShareSnapshot(nodes, edges, []));
  assert.throws(() => buildShareSnapshot(nodes, edges, [6, 7]));
  gen.stale = true;
  assert.throws(() => buildShareSnapshot(nodes, edges, [6]), /更新/);
  gen.stale = false;
  dir.artwork.mode = "visual";
  const visualRecipe = buildShareSnapshot(nodes, edges, [6]);
  assert.equal(visualRecipe.mode, "visual");
  assert.doesNotMatch(JSON.stringify(visualRecipe), /private|moon|示例|月球|天文台|立即报名|apiKey|image|nodeId|\.jpg/);
});

test("换字不修改分享快照，导出保留可编辑图层并转义用户输入", async () => {
  const { nodes, edges } = createInitialGraph();
  const recipe = buildShareSnapshot(nodes, edges, [6]);
  const before = structuredClone(recipe);
  const copy = { ...sampleCopy, title: "<script>我的海报</script>", cta: "立即体验" };
  const results = renderExample(recipe, copy);
  assert.ok(results.every((a) => a.title === copy.title && a.cta === copy.cta));
  const markup = await editableSvg(results[0]);
  assert.match(markup, /id="altera-title"/);
  assert.match(markup, /&lt;script&gt;/);
  assert.doesNotMatch(markup, /<script>|moon.png|月球/);
  results[0].colors[0] = "#AABBCC";
  assert.deepEqual(recipe, before);
  assert.throws(() => renderExample(recipe, { ...copy, title: " " }), /标题/);
  for (const key of ["image", "title", "rationale", "sourceRef", "apiKey"]) {
    const invalid = structuredClone(recipe);
    invalid.directions[0][key] = "not-public";
    assert.equal(shareRecipe.safeParse(invalid).success, false);
  }
});

test("访客智能排版仅经平台试用接口提交新文案和骨架，模型不能改写文案", async (t) => {
  const { nodes, edges } = createInitialGraph();
  const recipe = buildShareSnapshot(nodes, edges, [6]);
  const config = { quality: "balanced", maxTask: 8, routes: { plan: { units: 2, version: "test" } } };
  const copy = { ...sampleCopy, title: "我的新文案" };
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "/api/v1/explorations");
    const { body, task } = JSON.parse(options.body);
    assert.equal(task, "plan");
    assert.deepEqual(body.lockedFacts, copy);
    assert.deepEqual(body.references, []);
    assert.doesNotMatch(options.body, /moon|月球漫游|apiKey|data:image|访客私密/);
    const directions = recipe.directions.map((d) => ({
      ...copy, title: "错误", layout: d.layout, idea: "海报", concept: "创意", rationale: "说明",
    }));
    const message = { content: JSON.stringify({ directions }) };
    return Response.json({ items: [{ choices: [{ message }] }], model: "mock" });
  };
  const result = await planGuestPosters(recipe, copy, config, new AbortController().signal);
  assert.equal(calls, 1);
  assert.ok(result.artworks.every((a) => a.title === copy.title));
  await assert.rejects(planGuestPosters(recipe, copy, { ...config, maxTask: 1 }, new AbortController().signal));
  assert.equal(calls, 1);
});

test("本机资产库支持旧收藏、标签备注检索和独立副本，缩略图与原图共同去重", async () => {
  const image = "data:image/png;base64,QUJD";
  const thumbnail = "data:image/webp;base64,QUJE";
  const old = { id: "old", name: "旧图", board: false, items: [{ image }] };
  let items = [old];
  const repo = createLocalAssetRepository(() => items, (next) => { items = next; });
  assert.equal(repo.resolveImageUrl("old", 0, true), image);
  const saved = repo.saveAsset({ name: "配图", board: false, items: [{ image }], thumbnail });
  const copy = repo.getAsset(saved.id);
  copy.items[0].image = "changed";
  assert.equal(repo.resolveImageUrl(saved.id), image);
  assert.equal(repo.resolveImageUrl(saved.id, 0, true), thumbnail);
  assert.equal(repo.updateAssetMeta(saved.id, { name: " " }), false);
  assert.equal(repo.updateAssetMeta(saved.id, { name: "封面", tags: ["蓝色", "蓝色"], borrowNote: "Layout" }), true);
  assert.equal(repo.listAssets({ tag: "蓝色", keyword: "layout" })[0].name, "封面");
  const { packed, urls } = await packWorkspace({ nodes: [], collections: items });
  assert.equal(urls.size, 2);
  assert.ok(packed.workspace.collections[0].thumbnail.startsWith("asset:"));
  const restored = await unpackWorkspace(packed, new Map([...urls].map(([k, v]) => [k, makeBlob(v)])));
  assert.deepEqual(restored.collections, items);
  repo.deleteAsset(saved.id);
  assert.deepEqual(repo.listAssets(), [old]);
  assert.equal(repo.updateAssetMeta(saved.id, { name: "失效" }), false);
});

test("思维轨迹自动提取发散与取舍步骤，并支持一键 Fork 还原为可运行画布骨架", () => {
  const { nodes, edges } = createInitialGraph();
  const recipe = buildShareSnapshot(nodes, edges, [6]);
  const steps = resolveTrajectorySteps(recipe);
  assert.ok(steps.some((s) => s.stage === "palette"));
  assert.ok(steps.some((s) => s.stage === "diverge" && s.directionCount === 3));
  assert.ok(steps.some((s) => s.stage === "converge" && s.borrowedFrom === "A" && s.keptFrom === "B"));

  const forked = buildWorkspaceFromShare(recipe);
  const brief = forked.nodes.find((n) => n.kind === "brief");
  const palette = forked.nodes.find((n) => n.kind === "palette");
  const gen = forked.nodes.find((n) => n.kind === "generate");
  assert.ok(brief && palette && gen);
  assert.equal(gen.directionCount, 3);
  assert.ok(forked.edges.some((e) => e.from === brief.id && e.to === gen.id));
  assert.ok(forked.edges.some((e) => e.from === palette.id && e.to === gen.id));
  // 脱敏保证：Fork 后的工作区不含原作者私密文案
  assert.doesNotMatch(JSON.stringify(forked), /月球|天文台|立即报名/);
});

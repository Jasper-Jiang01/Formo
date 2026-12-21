import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import type { CanvasNode } from "../src/core/types.ts";
import { sceneDirection } from "../src/core/sceneDirections.ts";
import { defaultDimensions } from "../src/core/references.ts";
const { collectExploreInputs, explorationImagePrompt, styleTransferJob } = await import("../src/store/explorationPipeline.ts");

const base = { x: 0, y: 0, width: 320 };
const gen: CanvasNode = { ...base, id: 4, kind: "generate", directionCount: 3, imageTask: "visual", mode: "visual" };
function sheep() {
  const nodes: CanvasNode[] = [
    { ...base, id: 1, kind: "brief", text: "保留第一张图中紫色和黄色的两只羊毛毡小羊，参考第二张图的蓝天和装饰，生成三个方形设计方向" },
    { ...base, id: 2, kind: "asset", image: "sheep", role: "作为主图", dimensions: defaultDimensions },
    { ...base, id: 3, kind: "asset", image: "sky", role: "只作参考", referenceOnly: true, dimensions: defaultDimensions },
    gen,
  ];
  const result = collectExploreInputs(nodes, [{ from: 1, to: 4 }, { from: 2, to: 4, imageRole: "main" },
    { from: 3, to: 4, imageRole: "reference" }], gen, new Set());
  assert.ok(result.ok);
  return result.data;
}

test("视觉探索不注入写死的构图/布景模板，保留用户需求与主体身份", () => {
  const input = sheep();
  const job = styleTransferJob({ ...input, gen, moodTags: [], multiImageSupported: true });
  assert.equal(input.img, "sheep");
  assert.deepEqual(job.styleRefs.map((r) => r.image), ["sky"]);
  for (let i = 0; i < 3; i++) {
    assert.equal(sceneDirection(input, gen, i), undefined);
    for (const version of [1, 2]) {
      const prompt = explorationImagePrompt(input, gen, job, i, version === 1 ? "clean" : "matte", version);
      assert.doesNotMatch(prompt, /S-curve|floorless|miniature world|horizon-free backdrop/);
      assert.match(prompt, /Keep the same subjects/);
      assert.match(prompt, /紫色和黄色的两只羊毛毡小羊/);
      assert.match(prompt, /Do not add any text/);
    }
  }
});

test("单稿、白模、局部、背景等任务均不注入写死镜头模板", () => {
  const input = sheep();
  for (const patch of [{ count: 1 }, { isModel3dSource: true }, { scope: "region" as const },
    { scope: "background" as const }, { instruction: "保留构图，只改色" },
    { planRefs: [{ image: "sky", dimensions: ["composition" as const] }] }]) {
    assert.equal(sceneDirection({ ...input, ...patch }, gen, 1), undefined);
  }
  for (const patch of [{ divergence: "faithful" }, { exploreDimension: "texture" }, { exploreDimension: "breed" }] as const)
    assert.equal(sceneDirection(input, { ...gen, ...patch }, 1), undefined);
});

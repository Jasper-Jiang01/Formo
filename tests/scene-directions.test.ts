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

test("智能发散按槽位分开取景，重试保留方向和主图身份，参考图不替换主体", () => {
  const input = sheep();
  const job = styleTransferJob({ ...input, gen, moodTags: [], multiImageSupported: true });
  const cues = ["frontal close view", "Wide establishing shot", "S-curve"];
  assert.equal(input.img, "sheep");
  assert.deepEqual(job.styleRefs.map((r) => r.image), ["sky"]);
  for (const [i, cue] of cues.entries()) {
    for (const version of [1, 2]) {
      const prompt = explorationImagePrompt(input, gen, job, i, version === 1 ? "clean" : "matte", version);
      assert.ok(prompt.includes(cue), prompt);
      assert.equal(cues.filter((c) => prompt.includes(c)).length, 1);
      assert.match(prompt, /Preserve exact count/);
      assert.match(prompt, /Image 2 is a style reference only/);
      assert.match(prompt, /紫色和黄色的两只羊毛毡小羊/);
      assert.doesNotMatch(prompt, /Preserve framing|Re-stage Image 1|material and color-harmony|Remap Image 1/);
      assert.match(prompt, /Do not add any text/);
    }
  }
});

test("固定构图、单稿、单维度、局部和白模任务不改变镜头，背景任务只变场景", () => {
  const input = sheep();
  for (const patch of [{ count: 1 }, { isModel3dSource: true }, { scope: "region" as const },
    { instruction: "保留构图，只改色" }, { planRefs: [{ image: "sky", dimensions: ["composition" as const] }] }]) {
    assert.equal(sceneDirection({ ...input, ...patch }, gen, 1), undefined);
  }
  for (const patch of [{ divergence: "faithful" }, { exploreDimension: "texture" }, { exploreDimension: "breed" }] as const)
    assert.equal(sceneDirection(input, { ...gen, ...patch }, 1), undefined);
  const bg = sceneDirection({ ...input, scope: "background" }, gen, 1);
  assert.match(bg!.prompt, /Lock the foreground/);
  assert.doesNotMatch(bg!.prompt, /lower-right third/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";
const task = await import(source("core/imageTask.ts"));
const pixel = await import(source("core/pixelEdit.ts"));
const { editScope, resolveTask, requestedColor, visualPlan, visualRequest } = task;
const { suggestedAdjustments: adjust } = pixel;
test("背景保护指令绝不能选中背景", () => {
  for (const phrase of [
    "别碰背景",
    "背景照旧",
    "背景保持原样",
    "背景和原来一样",
    "背景不要变",
    "背景不做任何修改",
    "保持蓝色背景",
    "背景不要改变",
    "别改背景颜色",
    "不要动背景",
  ])
    assert.equal(editScope("把杯子改成红色，" + phrase), "subject", phrase);
  assert.equal(editScope("别碰人物，只修改背景"), "background");
  assert.equal(editScope("把这张图变成水彩风格"), "both");
  assert.equal(resolveTask("生成一张天空插画", "auto", true), "visual");
});
test("取目标颜色并忽略原物描述、引号和被保护色", () => {
  for (const text of [
    "把蓝色杯子改成红色",
    "把蓝色按钮改成红色",
    "保留蓝色背景，把杯子换成红色",
    "将蓝色改为红色",
    "从蓝色换到红色",
    "把#111111改为红色",
  ])
    assert.equal(requestedColor(text), "#EF4444", text);
  assert.equal(requestedColor("把红色背景换成白色"), "#FFFFFF");
  assert.equal(requestedColor("把红色杯子变蓝，背景不要改动"), "#3B82F6");
  assert.equal(requestedColor("把红色的杯子调亮，不要改颜色"), undefined);
  assert.equal(requestedColor("把蓝色杯子改成#C00FF1"), "#C00FF1");
});
test("调整项目独立，保护项不改动", () => {
  assert.equal(adjust("提高对比度，降低饱和度").contrast, 15);
  assert.equal(adjust("降低饱和度并提高对比度").saturation, -20);
  assert.equal(adjust("增加一些饱和度，不要改变亮度").brightness, 0);
  const a = adjust("只提亮，饱和度和对比度保持不变");
  assert.deepEqual([a.brightness, a.contrast, a.saturation], [15, 0, 0]);
});
test("从海报取无字画面时保留主体、光线与风格，丢弃旧活动信息", () => {
  for (const [note, expected] of [
    ["做一张蓝色背景的耳机宣传海报，不加文字", /蓝色背景.*耳机/],
    ["生成一张没有文字的森林海报", /森林/],
    ["画一张不带文案的可爱猫咪插画", /可爱猫咪/],
    ["画一片星空，不要文字", /星空/],
  ]) {
    const p = visualPlan(
      { note },
      {
        title: "月球漫游",
        text: "12 月 19 日 19:30 · 佘山天文台集合，给第一次参加观星的人设计报名卡，按钮写立即报名。",
        lockedFacts: { title: "月球漫游", sub: "12 月 19 日 19:30 · 佘山天文台" },
      },
      [],
    );
    assert.match(p.instruction, expected);
    assert.doesNotMatch(p.instruction, /立即报名|月球漫游|天文台|12 月|19:30|保持原图主体|报名卡/);
  }
});
test("显式风格探索、视觉生成与主图用途相互独立", () => {
  const main = { kind: "asset", id: 1, image: "photo", role: "作为主图" };
  for (const imageTask of ["style", "visual"])
    assert.equal(
      visualPlan({ note: "把这张图变成水彩风格", imageTask }, undefined, [main]).edit,
      false,
    );
  assert.equal(
    visualPlan({ note: "画一张天空插画" }, undefined, [
      { ...main, role: "只作参考", dimensions: ["palette"] },
    ]).requiresSource,
    false,
  );
  assert.equal(visualPlan({ note: "改成红色" }, undefined, []).requiresSource, true);
  assert.equal(
    visualPlan({ note: "画一只猫", imageTask: "style" }, undefined, []).requiresSource,
    true,
  );
});

const { borderMask, addedText, changeMetrics, computeStructureSimilarity } = await import(
  source("core/imageQuality.ts")
);
const { imageRoute } = await import(source("core/aiClient.ts"));
const { frameSize } = await import(source("core/imageFrame.ts"));
test("抠图只改选区透明度，本机和模型强度共用合成规则", () => {
  const p = Uint8ClampedArray.from([10, 20, 40, 255, 5, 10, 15, 128]);
  const mask = Uint8ClampedArray.from([0, 0, 0, 255, 0, 0, 0, 0]);
  const other = new Uint8ClampedArray(8).fill(110);
  const cut = pixel.composePixels(p, mask, adjust(""), undefined, { cutout: true });
  assert.deepEqual([...cut], [10, 20, 40, 0, 5, 10, 15, 128]);
  assert.throws(
    () => pixel.composePixels(p, undefined, adjust(""), undefined, { cutout: true }),
    /背景/,
  );
  const mixed = pixel.composePixels(p, mask, adjust(""), other, { strength: 50 });
  assert.deepEqual([...mixed], [60, 65, 75, 255, 5, 10, 15, 128]);
  const liveSame = pixel.composePixels(p, undefined, adjust(""), undefined, { allowNoChange: true });
  assert.deepEqual([...liveSame], [...p]);
  assert.equal(editScope("把人物抠出来"), "background");
});
test("独立背景、透明边界、低置信度场景和前后变化", () => {
  const src = new Uint8ClampedArray(400).fill(255);
  const blank = src.slice();
  for (let y = 2; y < 8; y++)
    for (let x = 2; x < 8; x++) src.set([100, 20, 30, 255], 4 * (y * 10 + x));
  src.set([255, 255, 255, 255], 4 * 55);
  const mask = borderMask(src, 10, 10);
  assert.equal(mask[55], 255);
  assert.equal(mask[0], 0);
  assert.throws(() => borderMask(blank, 10, 10), /手涂/);
  const diff = changeMetrics(src, blank, mask);
  assert.equal(diff.backgroundChange, 0);
  assert.ok(diff.subjectChange > 90);
  for (let i = 0; i < 100; i++) if (!mask[i]) src[4 * i + 3] = 0;
  assert.deepEqual(borderMask(src, 10, 10), mask);
  assert.deepEqual(addedText(["Altera", "限时 优惠"], ["ALTERA", "限时优惠", "SALE!"]), ["sale"]);
});

test("SSIM 结构相似度能区分“保结构换色”与“结构崩坏”", () => {
  const w = 16, h = 16;
  const orig = new Uint8ClampedArray(w * h * 4);
  const recolored = new Uint8ClampedArray(w * h * 4);
  const inverted = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isHeader = y < 5;
      const isCard = y >= 7 && x >= 2 && x < 14;
      // Original: red header + white card on light gray
      orig.set(isHeader ? [230, 50, 80, 255] : isCard ? [255, 255, 255, 255] : [235, 235, 235, 255], i);
      // Recolored: mint header + white card (same structure, different hue!)
      recolored.set(isHeader ? [60, 190, 165, 255] : isCard ? [255, 255, 255, 255] : [235, 245, 242, 255], i);
      // Inverted / broken structure: checkerboard noise
      const checker = (x + y) % 2 === 0 ? 20 : 240;
      inverted.set([checker, checker, checker, 255], i);
    }
  }
  assert.ok(computeStructureSimilarity(orig, orig, w, h) > 0.99);
  const recolorSsim = computeStructureSimilarity(orig, recolored, w, h);
  const brokenSsim = computeStructureSimilarity(orig, inverted, w, h);
  assert.ok(recolorSsim > 0.75, `expected high SSIM for recolor, got ${recolorSsim}`);
  assert.ok(brokenSsim < 0.35, `expected low SSIM for broken structure, got ${brokenSsim}`);
});
test("原比例、裁切与扩图尺寸计算，无拉伸或无声截断", () => {
  assert.deepEqual(frameSize(1000, 1000, "16:9", "original"), [1000, 1000]);
  assert.deepEqual(frameSize(1024, 1024, "16:9"), [1024, 576]);
  assert.deepEqual(frameSize(1024, 1024, "9:16", "extend"), [1026, 1824]);
  assert.throws(() => frameSize(4096, 4096, "9:16", "extend"), /4096/);
});
test("按任务挑选模型，能力不兼容时发送前拒绝", () => {
  const config = {
    imageModel: "Qwen/Qwen-Image-Edit-2509",
    textImageModel: "poster-art",
    maskModel: "repaint",
  };
  assert.equal(imageRoute(config, false).model, "poster-art");
  assert.equal(imageRoute(config, true).model, config.imageModel);
  assert.equal(imageRoute(config, true, true).model, "repaint");
  assert.equal(imageRoute(config, true, false, true).multipart, true);
  assert.throws(() => imageRoute({ imageModel: config.imageModel }, false), /需要主图/);
  assert.throws(() => imageRoute({ imageModel: "Qwen/Qwen-Image" }, true), /只支持文生图/);
  assert.throws(() => imageRoute({ imageModel: "A" }, true, false, true), /遮罩/);
});
test("空透明图、纯色图和有效画面分别处理", () => {
  const { flatness } = qualityHelpers;
  const sample = new Uint8ClampedArray(24);
  assert.equal(flatness(sample), "empty");
  sample.fill(255);
  assert.equal(flatness(sample), "flat");
  sample[1] = 10;
  assert.equal(flatness(sample), "detail");
});
test("纯视觉多方向请求按探索维度与发散程度区分 A/B/C/D", () => {
  const a = visualRequest("将角色转为 3D 风格", 0, "clean", 1, { dimension: "texture", divergence: "bold" });
  const b = visualRequest("将角色转为 3D 风格", 1, "glass", 1, { dimension: "texture", divergence: "bold" });
  const c = visualRequest("将角色转为 3D 风格", 2, "matte", 1, { dimension: "texture", divergence: "bold" });
  assert.notEqual(a, b);
  assert.notEqual(b, c);
  assert.match(a, /Direction A/);
  assert.match(b, /Direction B/);
  assert.match(c, /clay|matte/i);
  assert.match(a, /boldly/i);
});
const qualityHelpers = await import(source("core/imageQuality.ts"));

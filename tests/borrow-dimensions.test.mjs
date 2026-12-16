import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";

const { referencePlan } = await import(source("core/references.ts"));
const { canvasRequest, styleTransferJob } = await import(source("store/explorationPipeline.ts"));
const { imageInstruction, inferScope } = await import(source("core/imageTask.ts"));
const { sourceImage } = await import(source("store/graphHelpers.ts"));

const PRIMARY_IMG = "data:image/jpeg;base64,/9j/PRIMARY_ANIME_GIRL";
const REF_IMG_A = "data:image/png;base64,iVBORw0KGgo_REF_3D_RUNNER";
const REF_IMG_B = "data:image/png;base64,iVBORw0KGgo_REF_CLAY_TEXTURE";
const REF_IMG_C = "data:image/png;base64,iVBORw0KGgo_REF_SUNSET_MOOD";
const REF_IMG_D = "data:image/png;base64,iVBORw0KGgo_REF_PALETTE_ONLY";

const MOCK_PLATFORM_CFG = {
  enabled: true,
  baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
  apiKey: "",
  model: "doubao-seed-2-0-lite-260428",
  imageModel: "doubao-seedream-4-0-20260415",
  platform: {
    quality: "balanced",
    maxTask: 20,
    routes: {
      edit: { provider: "火山方舟", model: "doubao-seedream-4-0-20260415", units: 5, version: "v1" },
      generate: { provider: "火山方舟", model: "doubao-seedream-4-0-20260415", units: 5, version: "v1" },
    },
  },
};

function makeMainEditNode() {
  return {
    id: 10,
    kind: "edit",
    name: "编辑·A",
    image: PRIMARY_IMG,
    artwork: { image: PRIMARY_IMG },
    x: 0,
    y: 0,
    width: 300,
  };
}

function makeRefAsset(id, image, dimensions, extra = {}) {
  return {
    id,
    kind: "asset",
    name: `参考图-${id}`,
    role: "只作参考",
    image,
    dimensions,
    analyzedColors: ["#8B5CF6", "#38BDF8", "#F97316"],
    analyzedPaletteName: "紫蓝撞色",
    analyzedMoodTags: ["霓虹赛博", "柔和逆光"],
    analyzedLayouts: ["hero"],
    x: 0,
    y: 300,
    width: 300,
    ...extra,
  };
}

function makeGenerateNode() {
  return {
    id: 99,
    kind: "generate",
    mode: "visual",
    note: "",
    x: 500,
    y: 100,
    width: 420,
  };
}

function runPipeline(upstream, instruction = "把主体人物换成这种风格") {
  const gen = makeGenerateNode();
  const img = sourceImage(upstream);
  const plan = referencePlan(upstream);
  const req = canvasRequest(MOCK_PLATFORM_CFG, plan.photos, true, img, false, 3);
  const scope = inferScope(instruction);
  const job = styleTransferJob({
    photos: req.photos,
    img,
    instruction,
    scope,
    gen,
    colorRef: plan.color,
    moodTags: plan.moods,
    multiImageSupported: true,
  });
  const prompt = imageInstruction(instruction, scope, Boolean(img), 0, job.styleContext);
  return { img, plan, req, job, prompt };
}

test("1. 单独测试「配色」：不发送参考原图，仅注入 OKLab Hex 色板与换色隔离指令", () => {
  const upstream = [makeMainEditNode(), makeRefAsset(20, REF_IMG_A, ["palette"])];
  const { req, job, prompt } = runPipeline(upstream, "把主体人物换成这种配色");

  // Only primary image is sent (no reference image pixels leaked)
  assert.equal(req.photos.length, 1);
  assert.equal(req.photos[0].image, PRIMARY_IMG);
  assert.equal(job.styleRefs.length, 0);
  assert.deepEqual(job.styleContext.paletteColors, ["#8B5CF6", "#38BDF8", "#F97316"]);
  assert.equal(job.styleContext.moodTags.length, 0);

  // Prompt instructs recoloring only while preserving composition/pose/style
  assert.match(prompt, /Recolor Image 1 using the target color palette/);
  assert.match(prompt, /\[COLOR PALETTE INPUT\] \(紫蓝撞色\): #8B5CF6, #38BDF8, #F97316/);
  assert.match(prompt, /Preserve framing, aspect ratio, geometry/);
  assert.doesNotMatch(prompt, /\[COMPOSITION from Image 2\]/);
  assert.doesNotMatch(prompt, /\[TEXTURE & MATERIAL from Image 2\]/);
  assert.doesNotMatch(prompt, /\[MOOD & LIGHTING from Image 2\]/);
});

test("2. 单独测试「构图」：发送参考图作为 Image 2，解锁原图构图/背景并隔离配色/质感/情绪", () => {
  const upstream = [makeMainEditNode(), makeRefAsset(21, REF_IMG_A, ["composition"])];
  const { req, job, prompt } = runPipeline(upstream, "把主体人物换成这种风格");

  // Primary + 1 composition reference image sent
  assert.equal(req.photos.length, 2);
  assert.equal(job.styleRefs.length, 1);
  assert.equal(job.styleRefs[0].image, REF_IMG_A);
  assert.equal(job.styleContext.paletteColors, undefined);
  assert.equal(job.styleContext.moodTags.length, 0);

  // Prompt actively recomposes Image 1 into Image 2's camera/pose/framing
  assert.match(prompt, /Recompose Image 1's subject into the composition/);
  assert.match(prompt, /\[COMPOSITION from Image 2\]/);
  assert.match(prompt, /Strict isolation:.*rendering medium and surface texture, lighting mood, original color palette/);
  assert.doesNotMatch(prompt, /Keep the entire background unchanged/);
  assert.doesNotMatch(prompt, /Preserve framing, aspect ratio, geometry/);
  assert.doesNotMatch(prompt, /\[TEXTURE & MATERIAL from Image 2\]/);
  assert.doesNotMatch(prompt, /\[MOOD & LIGHTING from Image 2\]/);
});

test("3. 单独测试「质感」：发送参考图作为 Image 2，仅迁移材质笔触并锁定原构图/配色/情绪", () => {
  const upstream = [makeMainEditNode(), makeRefAsset(22, REF_IMG_B, ["texture"])];
  const { req, job, prompt } = runPipeline(upstream, "把主体人物换成这种质感");

  assert.equal(req.photos.length, 2);
  assert.equal(job.styleRefs.length, 1);
  assert.equal(job.styleRefs[0].image, REF_IMG_B);
  assert.equal(job.styleContext.paletteColors, undefined);
  assert.equal(job.styleContext.moodTags.length, 0);

  assert.match(prompt, /\[TEXTURE & MATERIAL from Image 2\]/);
  assert.match(prompt, /Strict isolation:.*composition and pose, lighting mood, original color palette/);
  assert.match(prompt, /Preserve framing, aspect ratio, geometry/);
  assert.doesNotMatch(prompt, /\[COMPOSITION from Image 2\]/);
  assert.doesNotMatch(prompt, /\[MOOD & LIGHTING from Image 2\]/);
});

test("4. 单独测试「情绪」：发送参考图作为 Image 2 并注入氛围关键词，仅迁移光影情绪", () => {
  const upstream = [makeMainEditNode(), makeRefAsset(23, REF_IMG_C, ["mood"])];
  const { req, job, prompt } = runPipeline(upstream, "把画面换成这种氛围");

  assert.equal(req.photos.length, 2);
  assert.equal(job.styleRefs.length, 1);
  assert.equal(job.styleRefs[0].image, REF_IMG_C);
  assert.equal(job.styleContext.paletteColors, undefined);
  assert.deepEqual(job.styleContext.moodTags, ["霓虹赛博", "柔和逆光"]);

  assert.match(prompt, /\[MOOD & LIGHTING from Image 2\]/);
  assert.match(prompt, /\[MOOD KEYWORDS\]: 霓虹赛博, 柔和逆光/);
  assert.match(prompt, /Strict isolation:.*composition and pose, rendering medium and surface texture, original color palette/);
  assert.match(prompt, /Preserve framing, aspect ratio, geometry/);
  assert.doesNotMatch(prompt, /\[COMPOSITION from Image 2\]/);
  assert.doesNotMatch(prompt, /\[TEXTURE & MATERIAL from Image 2\]/);
});

test("5. 组合测试：4 张参考图各司其职（配色/构图/质感/情绪），逐图精准分工互不串扰", () => {
  const upstream = [
    makeMainEditNode(),
    makeRefAsset(30, REF_IMG_D, ["palette"], {
      analyzedColors: ["#111827", "#F59E0B", "#FEF3C7"],
      analyzedPaletteName: "黑金",
    }),
    makeRefAsset(31, REF_IMG_A, ["composition"]),
    makeRefAsset(32, REF_IMG_B, ["texture"]),
    makeRefAsset(33, REF_IMG_C, ["mood"], { analyzedMoodTags: ["落日暖光"] }),
  ];
  const { req, job, prompt } = runPipeline(upstream, "融合这些参考特征");

  // Primary + 3 visual refs (palette-only ref does NOT consume an image slot)
  assert.equal(req.photos.length, 4);
  assert.equal(job.styleRefs.length, 3);
  assert.equal(job.styleRefs[0].image, REF_IMG_A);
  assert.equal(job.styleRefs[1].image, REF_IMG_B);
  assert.equal(job.styleRefs[2].image, REF_IMG_C);

  // Exact per-image role assignment
  assert.match(prompt, /\[COMPOSITION from Image 2\]/);
  assert.match(prompt, /\[TEXTURE & MATERIAL from Image 3\]/);
  assert.match(prompt, /\[MOOD & LIGHTING from Image 4\]/);
  assert.match(prompt, /\[COLOR PALETTE INPUT\] \(黑金\): #111827, #F59E0B, #FEF3C7/);
  assert.match(prompt, /\[MOOD KEYWORDS\]: 落日暖光/);
});

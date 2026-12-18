import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import {
  buildModel3dRenderDirective,
  createDefaultModel3dState,
  matchModel3dPreset,
  MODEL3D_PRESETS,
} from "../src/core/model3d.ts";
import { connection } from "../src/features/exploration/graph.ts";
import type { CanvasNode } from "../src/core/types.ts";

test("model3d exposes 12 curated built-in white models and supports upload directive", () => {
  assert.equal(MODEL3D_PRESETS.length, 12);
  assert.equal(matchModel3dPreset("精华液瓶子"), "bottle");
  assert.equal(matchModel3dPreset("中秋月饼礼盒包装"), "box");
  assert.equal(matchModel3dPreset("极简咖啡随行杯"), "cup");
  assert.equal(matchModel3dPreset("蓝牙无线耳机"), "earbuds");
  assert.equal(matchModel3dPreset("智能手机壳"), "phone");
  assert.equal(matchModel3dPreset("潮玩盲盒手办"), "figurine");
  assert.equal(matchModel3dPreset("我想要一棵树"), "tree");
  assert.equal(matchModel3dPreset("极简餐椅"), "chair");
  assert.equal(matchModel3dPreset("蘑菇台灯"), "lamp");
  assert.equal(matchModel3dPreset("复古胶片相机"), "camera");
  assert.equal(matchModel3dPreset("太空火箭"), "rocket");
  assert.equal(matchModel3dPreset("北欧小屋"), "house");
  assert.equal(matchModel3dPreset("三层生日蛋糕"), null);

  const uploadState = {
    ...createDefaultModel3dState("bottle"),
    source: "upload" as const,
    fileName: "custom-shoe.glb",
  };
  assert.match(buildModel3dRenderDirective(uploadState), /custom-shoe\.glb/);
});

test("model3d directive locks 3D geometry & lighting and graph allows model3d -> generate/mix/edit", async () => {
  const state = createDefaultModel3dState("bottle");
  const directive = buildModel3dRenderDirective({ ...state, lighting: "rim" });
  assert.match(directive, /护肤滴管瓶/);
  assert.match(directive, /轮廓逆光/);
  assert.match(directive, /严格锁定/);

  for (const target of ["generate", "mix", "edit"] as const) {
    const res = connection(
      [
        { id: 1, kind: "model3d" },
        { id: 2, kind: target },
      ],
      [],
      1,
      2,
    );
    assert.equal(res.error, undefined, `model3d should connect to ${target}`);
  }

  const bad = connection(
    [
      { id: 1, kind: "brief" },
      { id: 2, kind: "model3d" },
    ],
    [],
    1,
    2,
  );
  assert.ok(bad.error, "model3d should not accept incoming edges");

  const { sourceImage } = await import("../src/store/graphHelpers.ts");
  const m3dNode: CanvasNode = {
    id: 1,
    kind: "model3d",
    x: 0,
    y: 0,
    width: 340,
    image: "data:image/png;base64,AAA=",
    model3d: state,
  };
  assert.equal(sourceImage([m3dNode]), "data:image/png;base64,AAA=");

  const { imageInstruction, visualRequest } = await import("../src/core/imageTask.ts");
  const req = visualRequest(directive, 0, "clean", 1, { isModel3dSource: true });
  const prompt = imageInstruction(req, "both", true, 0, {
    isModel3dSource: true,
    styleRefCount: 1,
    styleRefScopes: ["配色、质感、情绪"],
    multiImageSupported: true,
  });
  assert.match(prompt, /3D CLAY-TO-RENDER MATERIALIZATION/);
  assert.match(prompt, /NEVER paste the raw white clay object as a cutout/);
  assert.doesNotMatch(prompt, /keep blank surfaces completely clean/);
  assert.doesNotMatch(prompt, /UI VIEW LOCK/);
});

test("systemic anti-false-positive regexes, 3D+brief/palette/mix pipelines, and moodTags schema normalization", async () => {
  const { isPageRedesignRequest, inferScope, imageInstruction } = await import(
    "../src/core/imageTask.ts"
  );
  // Word-boundary guards prevent English substring false positives
  assert.equal(isPageRedesignRequest("Make this direction clearly distinguishable"), false);
  assert.equal(isPageRedesignRequest("fluid liquid fruit building"), false);
  assert.equal(isPageRedesignRequest("Redesign this SaaS UI dashboard"), true);
  assert.equal(inferScope("silicon chip macro photo"), "both");
  assert.equal(inferScope("icon recolor"), "subject");
  const composePrompt = imageInstruction("Refine lighting", "both", true, 0, {
    styleRefCount: 1,
    styleRefScopes: ["purpose & exposure"],
    multiImageSupported: true,
  });
  assert.doesNotMatch(composePrompt, /\[COMPOSITION from Image 2\]/);

  // 3D + visual brief stays visual mode; 3D + explicit poster brief enters poster mode
  const { collectExploreInputs, styleTransferJob } = await import(
    "../src/store/explorationPipeline.ts"
  );
  const m3d: CanvasNode = {
    id: 1,
    kind: "model3d",
    x: 0,
    y: 0,
    width: 340,
    name: "极简座椅",
    image: "data:image/jpeg;base64,AAA=",
    model3d: createDefaultModel3dState("chair"),
  };
  const visualBrief: CanvasNode = {
    id: 2,
    kind: "brief",
    x: 0,
    y: 400,
    width: 320,
    title: "",
    text: "磨砂玻璃材质，暖光棚拍质感",
  };
  const gen: CanvasNode = { id: 3, kind: "generate", x: 500, y: 0, width: 640 };
  const resVisual = collectExploreInputs(
    [m3d, visualBrief, gen],
    [
      { from: 1, to: 3 },
      { from: 2, to: 3 },
    ],
    gen,
    new Set(),
  );
  assert.equal(resVisual.ok, true);
  if (resVisual.ok) {
    assert.equal(resVisual.data.resolvedMode, "visual");
    assert.equal(resVisual.data.isModel3dSource, true);
    const job = styleTransferJob({
      photos: resVisual.data.photos,
      img: resVisual.data.img,
      instruction: resVisual.data.instruction,
      scope: resVisual.data.scope,
      brief: resVisual.data.brief,
      gen,
      moodTags: [],
      multiImageSupported: true,
      isModel3dSource: resVisual.data.isModel3dSource,
    });
    assert.equal(job.qualityOptions.isModel3dSource, true);
    assert.equal(job.qualityOptions.isPage, false);
  }

  // 3D -> mix collects model3d candidate and generates 3D Clay-to-Render prompt (never product_swap)
  const { collectMixCandidates, buildMixGenerationSpec } = await import("../src/core/mixEngine.ts");
  const styleNode: CanvasNode = {
    id: 4,
    kind: "style",
    x: 0,
    y: 500,
    width: 300,
    name: "星夜情绪板",
    images: ["data:image/jpeg;base64,BBB="],
    tags: ["暗调氛围", "冷调情绪"],
  };
  const mixNode: CanvasNode = { id: 5, kind: "mix", x: 500, y: 300, width: 420 };
  const candidates = collectMixCandidates(
    [m3d, styleNode, mixNode],
    [
      { from: 1, to: 5 },
      { from: 4, to: 5 },
    ],
    5,
  );
  assert.ok(candidates.some((c) => c.kind === "model3d"));
  const mixSpec = buildMixGenerationSpec(candidates, undefined, undefined, {
    multiImageSupported: true,
  });
  assert.equal(mixSpec.strategy, "visual_remix");
  assert.match(mixSpec.prompt, /3D CLAY-TO-RENDER MATERIALIZATION/);
  assert.match(mixSpec.prompt, /NEVER paste the raw clay model as a cutout/);

  // Server validatedContent sanitizes dirty VLM analyze outputs (string layouts, array material, extra moodTags)
  const { validatedContent } = await import("../server/prompts/v1.ts");
  const { analysisResult } = await import("../src/core/ai/contracts.ts");
  const normalized = validatedContent(
    {
      payload: { messages: [], temperature: 0.2, max_tokens: 600 },
      schema: analysisResult,
    },
    JSON.stringify({
      paletteName: "琥珀暖石色系",
      layouts: "hero, 未知版式",
      moodTags: "暗调、不存在的词、极简、柔光",
      material: ["琥珀玻璃", "天然洞石"],
      lighting: null,
      focalPoint: { x: 0.5 },
    }),
  );
  assert.ok(normalized, "validatedContent should sanitize realistic VLM JSON quirks");
  const parsed = JSON.parse(normalized);
  assert.deepEqual(parsed.layouts, ["大图沉浸"]);
  assert.deepEqual(parsed.moodTags, ["暗调", "极简", "柔光"]);
  assert.equal(parsed.material, "琥珀玻璃 · 天然洞石");
  assert.equal(parsed.lighting, undefined);
  assert.equal(parsed.focalPoint, undefined);
});

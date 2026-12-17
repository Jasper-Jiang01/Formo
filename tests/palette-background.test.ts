import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import { imageInstruction, visualRequest } from "../src/core/imageTask.ts";
import type { CanvasNode } from "../src/core/types.ts";

const AURORA_COLORS = ["#0B1720", "#133E52", "#00A2C7", "#7CE2FE", "#EDF9FF"];

test("visualRequest avoids conflicting warm/outdoor background templates when paletteLocked is true", () => {
  for (let variant = 0; variant < 4; variant += 1) {
    const prompt = visualRequest("仅换背景，保留主体", variant, undefined, 1, {
      scope: "background",
      paletteLocked: true,
    });
    assert.doesNotMatch(prompt, /\bwarm\b/i, `variant ${variant} must not inject warm tint`);
    assert.doesNotMatch(prompt, /\boutdoor\b/i, `variant ${variant} must not inject outdoor scene`);
    assert.match(prompt, /target palette/i, `variant ${variant} should reference target palette`);
  }
});

test("imageInstruction enforces mandatory palette lock and accent in background mode", () => {
  const prompt = imageInstruction("严格保留精华液瓶身结构，仅换背景", "background", true, 1, {
    paletteName: "极光冰青",
    paletteColors: AURORA_COLORS,
    paletteAccent: "#00A2C7",
    paletteOverride: true,
    multiImageSupported: false,
  });

  assert.match(prompt, /REPLACE THE BACKGROUND ONLY USING THE TARGET PALETTE/);
  assert.match(prompt, /Primary accent: #00A2C7 \(vibrant cyan aqua\)/);
  assert.match(prompt, /MANDATORY COLOR LOCK/);
  assert.match(prompt, /极光冰青/);
});

test("styleTransferJob forwards explicit paletteOverride and paletteAccent from palette node", async () => {
  const { styleTransferJob } = await import("../src/store/explorationPipeline.ts");
  const pal: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 0,
    y: 0,
    width: 280,
    name: "极光冰青",
    colors: AURORA_COLORS,
    lockColor: "#00A2C7",
  };
  const gen: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 300,
    y: 0,
    width: 360,
    mode: "visual",
  };
  const job = styleTransferJob({
    photos: [],
    img: "data:image/png;base64,iVBORw0KGgo=",
    instruction: "仅换背景",
    scope: "background",
    gen,
    pal,
    moodTags: [],
    multiImageSupported: false,
  });

  assert.equal(job.styleContext.paletteOverride, true);
  assert.equal(job.styleContext.paletteAccent, "#00A2C7");
  assert.deepEqual(job.styleContext.paletteColors, AURORA_COLORS);
});

test("appendToBoard enables texture dimension by default for moodboard items", async () => {
  const { appendToBoard, defaultDimensions } = await import("../src/core/references.ts");
  const board: CanvasNode = {
    id: 10,
    kind: "style",
    x: 0,
    y: 0,
    width: 320,
    images: [],
    imageSettings: [],
  };
  const { patch } = appendToBoard(board, [
    { image: "data:image/png;base64,MOOD1", dimensions: [...defaultDimensions] },
  ]);
  assert.ok(patch.imageSettings[0]?.dimensions?.includes("texture"));
});

test("imageInstruction unlocks texture & material re-rendering when user asks for moodboard texture/style match", () => {
  const prompt = imageInstruction("改变主题物的质感，风格保持和情绪版一致", "both", true, 0, {
    styleRefCount: 1,
    styleRefScopes: ["配色、构图、情绪"],
    multiImageSupported: true,
  });

  assert.match(prompt, /\[TEXTURE & MATERIAL from Image 2\]/);
  assert.match(prompt, /Do NOT keep Image 1's original photographic material/);
  assert.doesNotMatch(prompt, /keep Image 1's own.*rendering medium and surface texture/);
});

test("computeAutoAdjustmentsFromPixels dehazes flat images and locks temperature when palette is locked", async () => {
  const { computeAutoAdjustmentsFromPixels, applyPhotographicToneToPixels } = await import(
    "../src/core/assetTransforms.ts"
  );
  // Build a flat, slightly cool hazy 16x16 image (luminance clustered around 95..140)
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i += 1) {
    rgba[i * 4] = 98 + (i % 18);
    rgba[i * 4 + 1] = 112 + (i % 20);
    rgba[i * 4 + 2] = 132 + (i % 22);
    rgba[i * 4 + 3] = 255;
  }

  const unlocked = computeAutoAdjustmentsFromPixels(rgba, { lockTemperature: false });
  assert.ok(unlocked.adjustments.contrast >= 8, "hazy low-span image should boost contrast");
  assert.ok(unlocked.adjustments.temperature > 0, "cool cast should warm up gently when unlocked");

  const locked = computeAutoAdjustmentsFromPixels(rgba, { lockTemperature: true });
  assert.equal(locked.adjustments.temperature, 0, "locked palette must keep temperature at 0");
  assert.match(locked.summary, /已保护色板色温/);

  // Verify photographic tone lifts midtones while keeping highlights smoothly bounded
  const sample = new Uint8ClampedArray([100, 100, 100, 255, 248, 248, 248, 255]);
  applyPhotographicToneToPixels(sample, {
    brightness: 20,
    contrast: 15,
    saturation: 12,
    hue: 0,
    temperature: 0,
  });
  assert.ok(sample[0]! > 100, "midtone should be lifted");
  assert.ok(sample[4]! <= 255 && sample[4]! >= 248, "highlight should roll off smoothly");
});

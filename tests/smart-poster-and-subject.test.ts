import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import { analyzeImageCompositionFromRgba } from "../src/core/smartLayout.ts";
import {
  buildPosterHeroPrompt,
  imageInstruction,
  isProductSubjectProtectionActive,
} from "../src/core/imageTask.ts";
import { renderArtworkSvg, type ArtworkSpec } from "../src/core/posterSvg.ts";

function makeSyntheticRgba(
  width: number,
  height: number,
  busyBox: { x0: number; y0: number; x1: number; y1: number },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inBusy =
        x >= busyBox.x0 && x < busyBox.x1 && y >= busyBox.y0 && y < busyBox.y1;
      // Checkerboard high-contrast texture inside busyBox; flat dark calm everywhere else
      const val = inBusy ? ((x + y) % 2 === 0 ? 240 : 20) : 24;
      buf[o] = val;
      buf[o + 1] = val;
      buf[o + 2] = val;
      buf[o + 3] = 255;
    }
  }
  return buf;
}

test("smartLayout detects focal point, quiet zone, smart crop, and top-zone hero typography", () => {
  // Subject clustered in bottom third -> quiet zone must be top, crop must favor bottom
  const bottomHeavy = makeSyntheticRgba(30, 30, { x0: 6, y0: 20, x1: 24, y1: 30 });
  const resTopQuiet = analyzeImageCompositionFromRgba(bottomHeavy, 30, 30);
  assert.equal(resTopQuiet.quietZone, "top");
  assert.equal(resTopQuiet.recommendedCrop, "bottom");

  // Subject clustered in right third -> quiet zone must be left, layout must be split classic
  const rightHeavy = makeSyntheticRgba(30, 30, { x0: 20, y0: 4, x1: 30, y1: 26 });
  const resLeftQuiet = analyzeImageCompositionFromRgba(rightHeavy, 30, 30);
  assert.equal(resLeftQuiet.quietZone, "left");
  assert.equal(resLeftQuiet.recommendedLayout, "split");
  assert.equal(resLeftQuiet.recommendedVariant, "classic");

  // Verify posterSvg honors textZone="top" by flipping hero gradient and placing title near top
  const spec: ArtworkSpec = {
    mode: "poster",
    layout: "hero",
    ratio: "3:4",
    bg: "#143125",
    fg: "#F4F1E8",
    accent: "#E09F3E",
    colors: ["#143125", "#2D6A4F", "#E09F3E"],
    image: "data:image/png;base64,AAA",
    imageCrop: resTopQuiet.recommendedCrop,
    textZone: resTopQuiet.quietZone,
    title: "山海摄影展",
    sub: "10 月 1 日 · 上海",
    badge: "EXHIBITION",
    cta: "免费预约",
  };
  const svg = renderArtworkSvg(spec);
  assert.match(svg, /data-text-zone="top"/);
  assert.match(svg, /data-crop="bottom"/);
  assert.match(svg, /preserveAspectRatio="xMidYMax slice"/);
});

test("product subject protection auto-activates for real products & background replacement and injects PRODUCT SUBJECT LOCK", () => {
  assert.equal(
    isProductSubjectProtectionActive("把背景换成清晨木桌", { scope: "background" }),
    true,
  );
  assert.equal(
    isProductSubjectProtectionActive("优化光影", { assetName: "精华液主图" }),
    true,
  );
  assert.equal(
    isProductSubjectProtectionActive("优化光影", { subjectProtection: false, scope: "background" }),
    false,
  );
  assert.equal(
    isProductSubjectProtectionActive("材质渲染", { isModel3dSource: true }),
    false,
  );

  const prompt = imageInstruction("更换背景为清晨阳光石台", "background", true, 0, {
    protectProductSubject: true,
  });
  assert.match(prompt, /\[PRODUCT SUBJECT LOCK\]/);
  assert.match(prompt, /immutable physical object/);
});

test("buildPosterHeroPrompt generates clean text-free AI hero key visual prompt for poster bridge", () => {
  const prompt = buildPosterHeroPrompt({
    title: "纸上春天",
    idea: "独立出版市集",
    concept: "森林剪纸",
    paletteColors: ["#143125", "#2D6A4F", "#E09F3E"],
    moodTags: ["自然光", "纸感"],
    layout: "hero",
    variantIndex: 0,
  });
  assert.match(prompt, /纸上春天/);
  assert.match(prompt, /lower third/);
  assert.match(prompt, /Do NOT include any text/);
});

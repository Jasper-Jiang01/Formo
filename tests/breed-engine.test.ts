import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBreedSlotDirective,
  buildInterpolatedTheme,
  buildMixWeightDirective,
  collectBreedParents,
  computeBreedSpectrumRatios,
  divergenceToMutationRate,
  effectiveDimensionRatioB,
  formatBreedRatio,
  interpolateHexOklab,
  interpolatePaletteOklab,
} from "../src/core/breedEngine.ts";
import { contrastRatio, oklabDistance } from "../src/features/exploration/colorUtils.ts";
import {
  buildMixGenerationSpec,
  collectMixCandidates,
  composeMixedArtwork,
  computeMixInputSignature,
  resolveMixPicks,
} from "../src/core/mixEngine.ts";
import { visualRequest } from "../src/core/imageTask.ts";
import { withExplorationSettings } from "../src/core/explorationSettings.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

test("computeBreedSpectrumRatios generates canonical 5-step spectrum 90:10..10:90", () => {
  const ratios5 = computeBreedSpectrumRatios(5);
  assert.deepEqual(
    ratios5.map((r) => formatBreedRatio(r)),
    ["90:10", "70:30", "50:50", "30:70", "10:90"],
  );
  const ratios3 = computeBreedSpectrumRatios(3);
  assert.deepEqual(
    ratios3.map((r) => formatBreedRatio(r)),
    ["70:30", "50:50", "30:70"],
  );
  assert.deepEqual(computeBreedSpectrumRatios(1), [0.5]);
});

test("interpolateHexOklab and interpolatePaletteOklab interpolate smoothly and monotonically", () => {
  const hexA = "#1A2B5C";
  const hexB = "#E86F3A";
  assert.equal(interpolateHexOklab(hexA, hexB, 0), hexA);
  assert.equal(interpolateHexOklab(hexA, hexB, 1), hexB);

  const mid = interpolateHexOklab(hexA, hexB, 0.5);
  assert.notEqual(mid, hexA);
  assert.notEqual(mid, hexB);
  assert.ok(oklabDistance(hexA, mid) < oklabDistance(hexA, hexB));
  assert.ok(oklabDistance(hexB, mid) < oklabDistance(hexA, hexB));

  const palMid = interpolatePaletteOklab(["#111111", "#2244AA"], ["#EEEEEE", "#DD5522"], 0.5, 2);
  assert.equal(palMid.length, 2);
  assert.notEqual(palMid[0], "#111111");
  assert.notEqual(palMid[0], "#EEEEEE");
});

test("buildInterpolatedTheme enforces WCAG 4.5:1 foreground contrast", () => {
  const theme = buildInterpolatedTheme(
    { colors: ["#1A1A1A", "#333333", "#D9A86C"], accent: "#D9A86C" },
    { colors: ["#F4EFE6", "#DDD4C6", "#2B5B84"], accent: "#2B5B84" },
    0.5,
  );
  assert.ok(contrastRatio(theme.fg, theme.bg) >= 4.5);
  assert.ok(contrastRatio(theme.accent, theme.bg) >= 3.0);
});

test("collectBreedParents strictly uses connected upstream nodes and honors parentAId/parentBId", () => {
  const assetA: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 240,
    name: "极简主义",
    image: "data:image/png;base64,AAA",
    analyzedColors: ["#111111", "#F5F5F5", "#D4AF37"],
    analyzedLayouts: ["大图沉浸"],
  };
  const assetB: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 0,
    y: 300,
    width: 240,
    name: "超现实主义",
    image: "data:image/png;base64,BBB",
    analyzedColors: ["#24103B", "#F25C78", "#5CE1E6"],
    analyzedLayouts: ["杂志分栏"],
  };
  const pair = collectBreedParents([assetA, assetB]);
  assert.equal(pair.ready, true);
  assert.equal(pair.parentA?.nodeId, 1);
  assert.equal(pair.parentB?.nodeId, 2);
  assert.equal(pair.parentA?.layout, "hero");
  assert.equal(pair.parentB?.layout, "split");

  const swapped = collectBreedParents([assetA, assetB], { parentAId: 2, parentBId: 1 });
  assert.equal(swapped.parentA?.nodeId, 2);
  assert.equal(swapped.parentB?.nodeId, 1);

  const single = collectBreedParents([assetA]);
  assert.equal(single.ready, false);
});

test("divergenceToMutationRate and buildBreedSlotDirective frame weights honestly", () => {
  assert.equal(divergenceToMutationRate("faithful").percent, 5);
  assert.equal(divergenceToMutationRate("balanced").percent, 15);
  assert.equal(divergenceToMutationRate("bold").percent, 35);

  const directive = buildBreedSlotDirective({
    parentA: {
      nodeId: 1,
      kind: "asset",
      label: "极简主义",
      colors: ["#111111", "#EAEAEA"],
      moodTags: ["克制"],
    },
    parentB: {
      nodeId: 2,
      kind: "asset",
      label: "超现实主义",
      colors: ["#331155", "#FF6688"],
      moodTags: ["梦境"],
    },
    slotRatioB: 0.3,
    weights: { palette: 4 },
    divergence: "balanced",
  });
  assert.match(directive, /70:30/);
  assert.match(directive, /not literal pixel percentages/i);
  assert.match(directive, /Mutation rate ~15%/);
  // Palette bias step 4 (0.9) nudges palette ratio above slotRatioB (0.3)
  assert.ok(effectiveDimensionRatioB(0.3, { palette: 4 }, "palette") > 0.5);
});

test("visualRequest and withExplorationSettings integrate breed directive cleanly", () => {
  const directive = buildBreedSlotDirective({
    parentA: { nodeId: 1, kind: "asset", label: "方案A", colors: ["#121212", "#EAEAEA"], moodTags: [] },
    parentB: { nodeId: 2, kind: "asset", label: "方案B", colors: ["#211138", "#FF6B81"], moodTags: [] },
    slotRatioB: 0.7,
    divergence: "bold",
  });
  const req = visualRequest("融合生成", 2, "clean", 1, {
    dimension: "breed",
    divergence: "bold",
    breedDirective: directive,
  });
  assert.match(req, /30:70/);
  assert.match(req, /Mutation rate ~35%/);

  const settingsText = withExplorationSettings("双源探索", {
    id: 3,
    kind: "generate",
    x: 0,
    y: 0,
    width: 320,
    exploreDimension: "breed",
    divergence: "balanced",
  });
  assert.match(settingsText, /双源视觉繁衍/);
});

test("mixEngine applies OKLab palette weight and invalidates signature on weight changes", () => {
  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "asset",
      x: 0,
      y: 0,
      width: 240,
      name: "底稿A",
      role: "作为主图",
      image: "data:image/png;base64,AAA",
      analyzedColors: ["#111111", "#222222", "#D9A86C", "#F5F2EB"],
    },
    {
      id: 2,
      kind: "asset",
      x: 0,
      y: 260,
      width: 240,
      name: "参考B",
      role: "只作参考",
      image: "data:image/png;base64,BBB",
      analyzedColors: ["#1E3A8A", "#3B82F6", "#F97316", "#EFF6FF"],
    },
    {
      id: 3,
      kind: "mix",
      x: 400,
      y: 120,
      width: 320,
    },
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
  ];
  const candidates = collectMixCandidates(nodes, edges, 3);
  const resolved = resolveMixPicks(candidates);

  const neutral = composeMixedArtwork(candidates);
  const biasedB = composeMixedArtwork(candidates, undefined, { weights: { palette: 4 } });
  assert.ok(neutral.artwork && biasedB.artwork);
  assert.notEqual(neutral.artwork.bg, biasedB.artwork.bg);

  const sigNeutral = computeMixInputSignature(candidates, resolved, "");
  const sigBiased = computeMixInputSignature(candidates, resolved, "", {
    breedConfig: { weights: { palette: 4, lighting: 1 } },
  });
  assert.notEqual(sigNeutral, sigBiased);

  const spec = buildMixGenerationSpec(candidates, undefined, "", {
    breedConfig: { weights: { palette: 3, mood: 1 } },
  });
  assert.match(spec.prompt, /\[DESIGN CONTROL WEIGHTS\]/);
  assert.ok(
    buildMixWeightDirective(
      { nodeId: 1, kind: "asset", label: "A", colors: ["#111111"], moodTags: [] },
      { nodeId: 2, kind: "asset", label: "B", colors: ["#EEEEEE"], moodTags: [] },
      { palette: 3 },
    )?.includes("30:70"),
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";
import {
  buildMixGenerationSpec,
  collectMixCandidates,
  composeMixedArtwork,
  computeMixInputSignature,
  syncMixNodes,
} from "../src/core/mixEngine.ts";
import {
  migrateLegacyProductProtection,
  resolveProductPolicy,
} from "../src/core/productProtection.ts";

const { styleTransferJob } = await import("../src/store/explorationPipeline.ts");

const AMBER_BOTTLE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const GREEN_BOTTLE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const SUNSET_SCENE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==";

function makeAmberBottleFixture(overrides: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 240,
    name: "无字琥珀精华瓶",
    role: "作为主图",
    image: AMBER_BOTTLE_IMG,
    analyzedColors: ["#281411", "#924622", "#F3AE64"],
    analyzedRatio: "1:1",
    ...overrides,
  };
}

function makeSunsetSceneFixture(overrides: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id: 2,
    kind: "asset",
    x: 0,
    y: 300,
    width: 240,
    name: "日落香水场景参考",
    role: "只作参考",
    image: SUNSET_SCENE_IMG,
    analyzedColors: ["#261421", "#FF6B4A", "#FFBE5C"],
    analyzedRatio: "1:1",
    ...overrides,
  };
}

test("P0.1 #1: 未设置保护时，主图徽章、探索初跑、单版重试与混搭读取同一策略决定", () => {
  const bottle = makeAmberBottleFixture();
  const sunset = makeSunsetSceneFixture();
  const genNode: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 320,
    y: 0,
    width: 320,
    mode: "visual",
    imageTask: "visual",
  };

  // 1. AssetNode badge policy
  const assetPolicy = resolveProductPolicy({
    mainAsset: bottle,
    task: "asset_badge",
  });
  assert.equal(assetPolicy.requestedMode, "auto");
  assert.equal(assetPolicy.isAuto, true);
  assert.equal(assetPolicy.effectiveMode, "ai_preserve");
  assert.equal(assetPolicy.protectProductSubject, true);
  assert.ok(
    !assetPolicy.badgeLabel.includes("原图保护") && !assetPolicy.badgeLabel.includes("主体保护已开"),
    `unset asset must not claim confirmed lock or original-pixel protection, got: ${assetPolicy.badgeLabel}`,
  );
  assert.match(assetPolicy.badgeLabel, /自动/);

  // 2. Explore first run & single-slot retry share identical styleTransferJob policy
  const sharedJobInput = {
    photos: [
      { image: bottle.image!, scope: "原图主视觉", required: true },
      { image: sunset.image!, scope: "场景光影参考", required: false },
    ],
    img: bottle.image,
    instruction: "把精华瓶放到日落光影台面中",
    scope: "background",
    gen: genNode,
    moodTags: ["日落", "暖光"],
    multiImageSupported: true,
    mainAssetNode: bottle,
  };
  const firstRunJob = styleTransferJob(sharedJobInput);
  const retryJob = styleTransferJob(sharedJobInput);

  assert.equal(firstRunJob.styleContext.protectProductSubject, assetPolicy.protectProductSubject);
  assert.equal(retryJob.styleContext.protectProductSubject, firstRunJob.styleContext.protectProductSubject);
  assert.equal(firstRunJob.productPolicy.effectiveMode, assetPolicy.effectiveMode);
  assert.equal(retryJob.productPolicy.effectiveMode, firstRunJob.productPolicy.effectiveMode);

  // 3. Mix reads the same policy
  const mixNode: CanvasNode = {
    id: 4,
    kind: "mix",
    x: 320,
    y: 300,
    width: 340,
    note: "替换到日落场景",
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 4 },
    { from: 2, to: 4 },
  ];
  const candidates = collectMixCandidates([bottle, sunset, mixNode], edges, 4);
  const mixSpec = buildMixGenerationSpec(candidates, mixNode.mixPicks, mixNode.note);
  assert.equal(mixSpec.productPolicy.effectiveMode, assetPolicy.effectiveMode);
  assert.equal(mixSpec.strategy, "product_swap");
});

test("P0.1 #2: 显式关闭保护后，混搭即使连入场景参考并带商品替换备注也不得自动重启保护", () => {
  const bottleOff = makeAmberBottleFixture({ subjectProtection: false });
  const sunset = makeSunsetSceneFixture();
  const mixNode: CanvasNode = {
    id: 4,
    kind: "mix",
    x: 320,
    y: 300,
    width: 340,
    note: "替换产品背景到日落场景，给瓶身换金色质感",
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 4 },
    { from: 2, to: 4 },
  ];

  const candidates = collectMixCandidates([bottleOff, sunset, mixNode], edges, 4);
  const spec = buildMixGenerationSpec(candidates, mixNode.mixPicks, mixNode.note);

  assert.equal(spec.productPolicy.requestedMode, "creative_redesign");
  assert.equal(spec.productPolicy.effectiveMode, "creative_redesign");
  assert.equal(spec.productPolicy.protectProductSubject, false);
  assert.equal(
    spec.strategy,
    "visual_remix",
    "turning off subjectProtection must prevent mixEngine from silently reverting to product_swap",
  );
  assert.ok(
    !spec.prompt.includes("STRICT PRODUCT PRESERVATION"),
    "creative_redesign mix must not emit STRICT PRODUCT PRESERVATION lock prompt",
  );
});

test("P0.1 #3: 切换商品主图或保护模式后，混搭实际输入与签名同步更新并标记旧结果", () => {
  const amberBottle = makeAmberBottleFixture({ id: 1, role: "作为主图", subjectProtection: true });
  const greenBottle = makeAmberBottleFixture({
    id: 5,
    name: "绿茶精华瓶",
    role: "只作参考",
    image: GREEN_BOTTLE_IMG,
    analyzedColors: ["#143C36", "#8EAA81", "#F1EFC2"],
  });
  const sunset = makeSunsetSceneFixture({ id: 2 });
  const edges: CanvasEdge[] = [
    { from: 1, to: 4 },
    { from: 5, to: 4 },
    { from: 2, to: 4 },
  ];
  const baseMix: CanvasNode = {
    id: 4,
    kind: "mix",
    x: 320,
    y: 300,
    width: 340,
    note: "换日落背景",
    status: "ready",
  };

  const initialNodes = [amberBottle, greenBottle, sunset, baseMix];
  const c1 = collectMixCandidates(initialNodes, edges, 4);
  const spec1 = buildMixGenerationSpec(c1, baseMix.mixPicks, baseMix.note);
  assert.equal(spec1.sourceImage, AMBER_BOTTLE_IMG);

  // Pretend mixNode already ran AI fusion with spec1
  const fusedMix: CanvasNode = {
    ...baseMix,
    artwork: {
      mode: "visual",
      layout: "hero",
      ratio: "1:1",
      bg: "#261421",
      fg: "#FFF4E8",
      accent: "#FF6B4A",
      colors: ["#261421", "#FF6B4A"],
      image: AMBER_BOTTLE_IMG,
      isAiGeneratedImage: true,
      title: "",
      sub: "",
      badge: "",
      cta: "",
    },
    lastRunInputSignature: spec1.inputSignature,
    stale: false,
  };

  // Switch primary product asset from amberBottle (#1) -> greenBottle (#5)
  const switchedNodes: CanvasNode[] = [
    { ...amberBottle, role: "只作参考" },
    { ...greenBottle, role: "作为主图", subjectProtection: true },
    sunset,
    fusedMix,
  ];
  const c2 = collectMixCandidates(switchedNodes, edges, 4);
  const spec2 = buildMixGenerationSpec(c2, fusedMix.mixPicks, fusedMix.note);

  assert.equal(spec2.sourceImage, GREEN_BOTTLE_IMG, "sourceImage must follow newly designated primary product asset");
  assert.notEqual(spec2.inputSignature, spec1.inputSignature, "switching primary product asset must change inputSignature");

  const syncedAfterSwitch = syncMixNodes(switchedNodes, edges);
  const updatedMix = syncedAfterSwitch.find((n) => n.id === 4)!;
  assert.equal(updatedMix.stale, true, "syncMixNodes must mark AI-fused mix stale when primary product asset changes");

  // Also verify toggling protection mode changes signature
  const toggledNodes: CanvasNode[] = [
    { ...amberBottle, subjectProtection: false },
    greenBottle,
    sunset,
    fusedMix,
  ];
  const c3 = collectMixCandidates(toggledNodes, edges, 4);
  const { resolved: r3 } = composeMixedArtwork(c3, fusedMix.mixPicks);
  const sig3 = computeMixInputSignature(c3, r3, fusedMix.note);
  assert.notEqual(sig3, spec1.inputSignature, "toggling subjectProtection must change inputSignature");
});

test("P0.1 #4: 旧项目迁移、未确认遮罩不宣称原图保护、3D 白模默认走创意改款", () => {
  // Legacy project migration
  assert.equal(migrateLegacyProductProtection(true), "ai_preserve");
  assert.equal(migrateLegacyProductProtection(false), "creative_redesign");
  assert.equal(migrateLegacyProductProtection(undefined), "auto");

  // Unconfirmed mask cannot claim preserve_original
  const bottleNoMask = makeAmberBottleFixture({ productProtectionMode: "preserve_original" });
  const unconfirmed = resolveProductPolicy({
    mainAsset: bottleNoMask,
    task: "explore",
  });
  assert.equal(unconfirmed.requestedMode, "preserve_original");
  assert.equal(unconfirmed.effectiveMode, "ai_preserve");
  assert.notEqual(unconfirmed.executionMethod, "local_composite");
  assert.ok(unconfirmed.blockedReason, "must explain why preserve_original cannot run without confirmed mask");

  // Confirmed mask unlocks preserve_original
  const bottleWithMask = makeAmberBottleFixture({
    productProtectionMode: "preserve_original",
    productMaskVersion: "mask-v1",
  });
  const confirmed = resolveProductPolicy({
    mainAsset: bottleWithMask,
    task: "explore",
  });
  assert.equal(confirmed.effectiveMode, "preserve_original");
  assert.equal(confirmed.executionMethod, "local_composite");
  assert.equal(confirmed.blockedReason, undefined);

  // 3D white clay defaults to creative_redesign and blocks preserve_original
  const model3dAuto = resolveProductPolicy({
    mainAsset: { name: "白模瓶", isModel3d: true },
    task: "explore",
  });
  assert.equal(model3dAuto.effectiveMode, "creative_redesign");
  assert.equal(model3dAuto.protectProductSubject, false);

  const model3dPreserve = resolveProductPolicy({
    mainAsset: { name: "白模瓶", isModel3d: true, productProtectionMode: "preserve_original" },
    task: "explore",
  });
  assert.equal(model3dPreserve.effectiveMode, "creative_redesign");
  assert.ok(model3dPreserve.blockedReason);
});

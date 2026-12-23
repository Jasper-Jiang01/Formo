import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { runWorkflowPreflight } = await import("../src/core/workflowPreflight.ts");

const basePlatform = {
  quality: "balanced",
  maxTask: 120,
  routes: {
    plan: { provider: "火山方舟", model: "doubao-seed-2-0-lite", units: 1, version: "v1" },
    vision: { provider: "火山方舟", model: "doubao-seed-2-0-lite", units: 2, version: "v1" },
    generate: {
      provider: "火山方舟",
      model: "doubao-seedream-4-0",
      units: 5,
      version: "v1",
      multiImage: { provider: "火山方舟", model: "doubao-seedream-4-0" },
    },
    edit: {
      provider: "火山方舟",
      model: "doubao-seedream-4-0",
      units: 5,
      version: "v1",
      multiImage: { provider: "火山方舟", model: "doubao-seedream-4-0" },
    },
  },
};

const cloudConfig = {
  enabled: true,
  model: "doubao-seedream-4-0",
  platform: basePlatform,
};

const okService = {
  catalog: { fast: {}, balanced: basePlatform.routes, high: {} },
  maxTask: 120,
  authRequired: true,
  authenticated: true,
  usage: { limit: 100, available: 100, held: 0, spent: 0, resetsAt: "", recent: [] },
  tier: { id: "pro", label: "Pro", allowedQualities: ["fast", "balanced", "high"], maxDirections: 12 },
};

test("P01: Optional style slots without uploaded images warn but never block text-only exploration", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "小绵羊 3D、扁平、贴纸风" },
    { id: 2, kind: "asset", x: -400, y: 0, width: 320, name: "可选主图", role: "作为主图" },
    { id: 3, kind: "asset", x: -400, y: 200, width: 320, name: "3D 参考", role: "只作参考", referenceOnly: true },
    { id: 4, kind: "generate", x: 500, y: 0, width: 600, mode: "visual", directionCount: 3, styleDirections: ["3D", "扁平", "贴纸"] },
  ];
  const edges = [
    { from: 1, to: 4 },
    { from: 2, to: 4, imageRole: "main", workflowSlot: 1, optionalInput: true },
    { from: 3, to: 4, imageRole: "reference", workflowSlot: 2, styleIndex: 0, optionalInput: true },
  ];

  const report = runWorkflowPreflight({ nodes, edges, entryNodeId: 4, aiConfig: cloudConfig, service: okService });
  assert.equal(report.canStart, true);
  assert.ok(report.issues.some((i) => i.code === "OPTIONAL_SLOTS_EMPTY" && i.severity === "warning"));
  assert.equal(report.issues.some((i) => i.severity === "blocking"), false);
  assert.equal(report.quotes.immediateCredits, 15);
});

test("P02: Missing required main asset blocks and pinpoints the empty asset node", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "香水瓶保持原貌，仅替换背景" },
    { id: 2, kind: "asset", x: -400, y: 0, width: 320, name: "图 1 · 主图", role: "作为主图" },
    { id: 3, kind: "generate", x: 500, y: 0, width: 600, mode: "visual", directionCount: 2, productProtectionMode: "ai_preserve" },
  ];
  const edges = [
    { from: 1, to: 3 },
    { from: 2, to: 3, imageRole: "main", workflowSlot: 1 },
  ];

  const report = runWorkflowPreflight({ nodes, edges, entryNodeId: 3, aiConfig: cloudConfig, service: okService });
  assert.equal(report.canStart, false);
  const block = report.issues.find((i) => i.code === "MISSING_REQUIRED_ASSET");
  assert.ok(block);
  assert.equal(block.nodeId, 2);
  assert.equal(block.action?.kind, "upload_asset");
});

test("P04: Unconnected canvas assets and palette-only sources never leak into outboundAssetIds", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "产品图换色" },
    { id: 2, kind: "asset", x: -400, y: 0, width: 320, name: "图 1 · 取色", image: "data:image/jpeg;base64,AAA" },
    { id: 3, kind: "palette", x: -100, y: 0, width: 320, colors: ["#112233", "#445566"] },
    { id: 4, kind: "asset", x: -400, y: 300, width: 320, name: "图 2 · 主图", image: "data:image/jpeg;base64,BBB", role: "作为主图" },
    { id: 5, kind: "asset", x: 900, y: 900, width: 320, name: "无关画布图", image: "data:image/jpeg;base64,CCC" },
    { id: 6, kind: "generate", x: 500, y: 0, width: 600, mode: "visual", directionCount: 1 },
  ];
  const edges = [
    { from: 1, to: 6 },
    { from: 2, to: 3, workflowSlot: 1 },
    { from: 3, to: 6 },
    { from: 4, to: 6, imageRole: "main", workflowSlot: 2 },
  ];

  const report = runWorkflowPreflight({ nodes, edges, entryNodeId: 6, aiConfig: cloudConfig, service: okService });
  assert.equal(report.canStart, true);
  assert.deepEqual(report.steps[0]?.outboundAssetIds, [4]);
  assert.equal(report.scope.allNodeIds.includes(5), false);
});

test("P06: Exceeding tier direction limit or insufficient credits blocks with exact diagnostics", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "猫头鹰标志" },
    { id: 2, kind: "generate", x: 500, y: 0, width: 600, mode: "visual", directionCount: 6 },
  ];
  const edges = [{ from: 1, to: 2 }];

  const freeService = {
    ...okService,
    usage: { ...okService.usage, available: 10 },
    tier: { id: "free", label: "免费体验", allowedQualities: ["fast"], maxDirections: 3 },
  };
  const report = runWorkflowPreflight({ nodes, edges, entryNodeId: 2, aiConfig: cloudConfig, service: freeService });
  assert.equal(report.canStart, false);
  assert.ok(report.issues.some((i) => i.code === "DIRECTION_LIMIT_EXCEEDED"));
  assert.ok(report.issues.some((i) => i.code === "INSUFFICIENT_CREDITS"));
});

test("Core owl scenario: reports immediate exploration quote, deferred edit quote, and 0-credit local mockups; dragging nodes does not change inputFingerprint", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "给山野咖啡设计一个猫头鹰标志，先出三个方向，选定一个精修，再分别放到咖啡杯和帆布袋上展示" },
    { id: 2, kind: "generate", x: 500, y: 0, width: 600, mode: "visual", imageTask: "visual", directionCount: 3, aiWorkflow: true },
    { id: 3, kind: "edit", x: 1200, y: 0, width: 380, name: "局部精修" },
    { id: 4, kind: "mockup", x: 1700, y: -200, width: 380, name: "咖啡杯样机", mockup: { sceneId: "coffee_cup" } },
    { id: 5, kind: "mockup", x: 1700, y: 200, width: 380, name: "帆布袋样机", mockup: { sceneId: "tote_bag" } },
  ];
  const edges = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
    { from: 3, to: 5 },
  ];

  const report1 = runWorkflowPreflight({ nodes, edges, entryNodeId: 2, aiConfig: cloudConfig, service: okService });
  assert.equal(report1.canStart, true);
  assert.equal(report1.quotes.immediateCredits, 15);
  assert.equal(report1.quotes.hasDeferredQuotes, true);
  assert.equal(report1.steps.length, 4);
  assert.equal(report1.steps[1]?.costNote, "选稿后报价");
  assert.equal(report1.steps[2]?.credits, 0);
  assert.equal(report1.steps[3]?.credits, 0);

  // Move node positions (pan/drag) — fingerprint must stay identical!
  const movedNodes = nodes.map((n) => ({ ...n, x: n.x + 250, y: n.y - 120 }));
  const report2 = runWorkflowPreflight({ nodes: movedNodes, edges, entryNodeId: 2, aiConfig: cloudConfig, service: okService });
  assert.equal(report2.inputFingerprint, report1.inputFingerprint);
});

test("Multi-branch brief requires explicit branch selection instead of running all historical branches", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "咖啡标志" },
    { id: 2, kind: "generate", x: 500, y: -200, width: 600, mode: "visual", directionCount: 3, directions: [{ id: "d1", label: "A" }] },
    { id: 3, kind: "generate", x: 500, y: 300, width: 600, mode: "visual", directionCount: 3 },
  ];
  const edges = [
    { from: 1, to: 2 },
    { from: 1, to: 3 },
  ];

  const report = runWorkflowPreflight({ nodes, edges, entryNodeId: 1, aiConfig: cloudConfig, service: okService });
  assert.equal(report.canStart, false);
  assert.equal(report.branchOptions?.length, 2);
  assert.ok(report.issues.some((i) => i.code === "BRANCH_SELECTION_REQUIRED"));

  const selected = runWorkflowPreflight({
    nodes,
    edges,
    entryNodeId: 1,
    branchGenerateId: 3,
    aiConfig: cloudConfig,
    service: okService,
  });
  assert.equal(selected.canStart, true);
  assert.equal(selected.generateId, 3);
});

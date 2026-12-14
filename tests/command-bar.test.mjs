import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";

const replace = (key, value) =>
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

function storage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

replace("localStorage", storage());
replace("sessionStorage", storage());
replace("indexedDB", undefined);

const {
  buildCostConfirmation,
  computeLayerFingerprint,
  detectAmbiguousScope,
  getScopePresentation,
  isLayerSelectionStale,
  parsePairMixIntent,
  resolveCommandScope,
} = await import(source("core/commandBar.ts"));
const { requestedColor } = await import(source("core/imageTask.ts"));
const { useCanvasStore: S } = await import(source("store/canvasStore.ts"));

const initial = S.getInitialState();

beforeEach(() => {
  S.setState(initial, true);
});

test("resolveCommandScope covers all 10 selection states", () => {
  const state = S.getState();
  const nodes = state.nodes;
  const brief = nodes.find((n) => n.kind === "brief");
  const asset = nodes.find((n) => n.kind === "asset");
  const palette = nodes.find((n) => n.kind === "palette");
  const gen = nodes.find((n) => n.kind === "generate");
  assert.ok(brief && asset && palette && gen && gen.directions?.length >= 2);

  // 1. 未选中
  const s1 = resolveCommandScope({
    nodes,
    selectedIds: [],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s1.kind, "none");
  assert.equal(getScopePresentation(s1).pillLabel, null);
  assert.equal(getScopePresentation(s1).placeholder, "输入你的想法，或告诉我想做什么…");

  // 2. 需求
  const s2 = resolveCommandScope({
    nodes,
    selectedIds: [brief.id],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s2.kind, "brief");
  assert.equal(getScopePresentation(s2).pillLabel, "需求");
  assert.equal(getScopePresentation(s2).placeholder, "想怎样整理这份需求？");

  // 3. 单张参考
  const s3 = resolveCommandScope({
    nodes,
    selectedIds: [asset.id],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s3.kind, "asset");
  assert.equal(getScopePresentation(s3).placeholder, "想怎么处理这张图？");

  // 4. 多张参考
  const extraAsset = { ...asset, id: 99, name: "第二张.jpg" };
  const s4 = resolveCommandScope({
    nodes: [...nodes, extraAsset],
    selectedIds: [asset.id, 99],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s4.kind, "assets");
  assert.equal(getScopePresentation(s4).pillLabel, "2 张参考图");
  assert.equal(getScopePresentation(s4).placeholder, "想如何使用这组参考？");

  // 5. 情绪板
  const styleNode = {
    id: 100,
    kind: "style",
    x: 0,
    y: 0,
    width: 300,
    name: "星夜票集",
  };
  const s5 = resolveCommandScope({
    nodes: [...nodes, styleNode],
    selectedIds: [100],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s5.kind, "style");
  assert.equal(getScopePresentation(s5).pillLabel, "星夜票集");
  assert.equal(getScopePresentation(s5).placeholder, "想如何使用这张情绪板？");

  // 6. 配色
  const s6 = resolveCommandScope({
    nodes,
    selectedIds: [palette.id],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s6.kind, "palette");
  assert.equal(getScopePresentation(s6).placeholder, "想把这组颜色调成什么感觉？");

  // 7. 创意探索
  const s7 = resolveCommandScope({
    nodes,
    selectedIds: [gen.id],
    selectedDirections: [],
    selectedLayer: null,
  });
  assert.equal(s7.kind, "generate");
  assert.equal(getScopePresentation(s7).pillLabel, "创意探索");
  assert.equal(getScopePresentation(s7).placeholder, "这轮探索想改什么？");

  // 8. 单个方向
  const dirB = gen.directions[1];
  const s8 = resolveCommandScope({
    nodes,
    selectedIds: [gen.id],
    selectedDirections: [{ nodeId: gen.id, directionId: dirB.id }],
    selectedLayer: null,
  });
  assert.equal(s8.kind, "direction");
  assert.equal(getScopePresentation(s8).pillLabel, `方向 ${dirB.label}`);
  assert.equal(getScopePresentation(s8).placeholder, "你希望保留什么，改变什么？");

  // 9. 多个方向
  const dirA = gen.directions[0];
  const s9 = resolveCommandScope({
    nodes,
    selectedIds: [gen.id],
    selectedDirections: [
      { nodeId: gen.id, directionId: dirA.id },
      { nodeId: gen.id, directionId: dirB.id },
    ],
    selectedLayer: null,
  });
  assert.equal(s9.kind, "directions");
  assert.equal(getScopePresentation(s9).pillLabel, `方向 ${dirA.label} + ${dirB.label}`);
  assert.equal(getScopePresentation(s9).placeholder, "想分别保留这两个方向的哪些部分？");

  // 10. 选中图层
  const fp = computeLayerFingerprint(nodes, gen.id, dirB.id, "cta");
  assert.ok(fp);
  const s10 = resolveCommandScope({
    nodes,
    selectedIds: [gen.id],
    selectedDirections: [{ nodeId: gen.id, directionId: dirB.id }],
    selectedLayer: { nodeId: gen.id, directionId: dirB.id, layer: "cta", fingerprint: fp },
  });
  assert.equal(s10.kind, "layer");
  assert.equal(s10.stale, false);
  assert.match(getScopePresentation(s10).pillLabel, /^仅改 · /);
  assert.equal(getScopePresentation(s10).variant, "layer");
});

test("detectAmbiguousScope triggers when direction color prompt omits layer vs whole", () => {
  const nodes = S.getState().nodes;
  const gen = nodes.find((n) => n.kind === "generate");
  const dir = gen.directions[0];
  const scope = resolveCommandScope({
    nodes,
    selectedIds: [gen.id],
    selectedDirections: [{ nodeId: gen.id, directionId: dir.id }],
    selectedLayer: null,
  });

  const ambiguous = detectAmbiguousScope("换个颜色", scope, nodes);
  assert.ok(ambiguous);
  assert.equal(ambiguous.title, "选择修改范围");
  assert.match(ambiguous.layerButtonLabel, /^仅修改/);
  assert.equal(ambiguous.wholeButtonLabel, "整张稿尝试新配色");

  // Explicit layer or explicit whole-card wording is NOT ambiguous
  assert.equal(detectAmbiguousScope("把按钮改成珊瑚红", scope, nodes), null);
  assert.equal(detectAmbiguousScope("整张稿换个颜色", scope, nodes), null);
});

test("requestedColor supports compound Chinese color terms like 珊瑚红", () => {
  assert.equal(requestedColor("把这个按钮改成珊瑚红"), "#FF6B5B");
  assert.equal(requestedColor("改成薄荷绿"), "#34D399");
});

test("applyLayerCommand blocks stale selection writes and succeeds on valid selection", () => {
  const gen = S.getState().nodes.find((n) => n.kind === "generate");
  const dir = gen.directions[0];
  S.getState().selectLayerTarget(gen.id, dir.id, "cta");

  const locked = S.getState().selectedLayer;
  assert.ok(locked);
  assert.equal(isLayerSelectionStale(S.getState().nodes, locked), false);

  // Valid edit updates ONLY cta layer color and refreshes fingerprint
  const okRes = S.getState().applyLayerCommand(
    locked.nodeId,
    locked.directionId,
    locked.layer,
    locked.fingerprint,
    "改成珊瑚红",
  );
  assert.equal(okRes.ok, true);
  const updatedDir = S.getState()
    .nodes.find((n) => n.id === gen.id)
    .directions.find((d) => d.id === dir.id);
  assert.equal(updatedDir.artwork.layerColors.cta, "#FF6B5B");
  assert.equal(updatedDir.artwork.title, dir.artwork.title);

  // Now simulate out-of-band mutation using the OLD stale fingerprint
  const staleRes = S.getState().applyLayerCommand(
    locked.nodeId,
    locked.directionId,
    locked.layer,
    locked.fingerprint,
    "改成蓝色",
  );
  assert.equal(staleRes.ok, false);
  assert.equal(staleRes.stale, true);

  // Verify stale write did NOT overwrite #FF6B5B
  const afterStaleDir = S.getState()
    .nodes.find((n) => n.id === gen.id)
    .directions.find((d) => d.id === dir.id);
  assert.equal(afterStaleDir.artwork.layerColors.cta, "#FF6B5B");
  assert.equal(isLayerSelectionStale(S.getState().nodes, locked), true);
});

test("buildCostConfirmation shows local zero cost and defers cloud quotes to the selected model", () => {
  const nodes = S.getState().nodes;
  const localCost = buildCostConfirmation(
    "设计一张月球漫游报名卡",
    { kind: "none" },
    nodes,
    { ...initial.aiConfig, enabled: false },
    "auto",
  );
  assert.ok(localCost);
  assert.equal(localCost.credits, 0);
  assert.equal(localCost.confirmLabel, "确认探索");

  const cloudCost = buildCostConfirmation(
    "设计一张月球漫游报名卡",
    { kind: "none" },
    nodes,
    { ...initial.aiConfig, enabled: true },
    "auto",
  );
  assert.ok(cloudCost);
  assert.equal(cloudCost.credits, undefined);
  assert.match(cloudCost.description, /单独确认/);
  assert.doesNotMatch(cloudCost.description, /\d+ 积分/);
});

test("parsePairMixIntent extracts borrow color and keep layout indices", () => {
  const mix = parsePairMixIntent("借 A 配色，留 B 版式", [{ label: "A" }, { label: "B" }]);
  assert.deepEqual(mix, { colorIdx: 0, layoutIdx: 1 });
  const reverse = parsePairMixIntent("用 B 颜色，保留 A 排版", [{ label: "A" }, { label: "B" }]);
  assert.deepEqual(reverse, { colorIdx: 1, layoutIdx: 0 });
});

test("selectNode clears sub-selections (directions and layer)", () => {
  const gen = S.getState().nodes.find((n) => n.kind === "generate");
  const brief = S.getState().nodes.find((n) => n.kind === "brief");
  S.getState().selectLayerTarget(gen.id, gen.directions[0].id, "cta");
  assert.ok(S.getState().selectedLayer);
  S.getState().selectNode(brief.id);
  assert.equal(S.getState().selectedLayer, null);
  assert.deepEqual(S.getState().selectedDirections, []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { source } from "./source.mjs";

Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null }, configurable: true });
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { createDefaultMatrix, compileMatrixCells } = await import(source("core/variationMatrix.ts"));
const { buildMatrixFixedBase } = await import(source("store/graphHelpers.ts"));
const { directionPlan, collectExploreInputs, exploreRequest } = await import(source("store/explorationPipeline.ts"));
const { effectiveConfig } = await import(source("core/platform.ts"));
const { SWATCH_SCOPE } = await import(source("core/paletteSwatch.ts"));
const offer = { version: "1", provider: "Test", model: "test", units: 5, multiImage: { model: "test", provider: "Test" } };
const service = { catalog: { balanced: { edit: offer, generate: offer }, fast: {}, high: {} }, maxTask: 120, usage: { available: 120 } };
const cfg = effectiveConfig("smart", "balanced", {}, service);
const asset = { id: 1, kind: "asset", role: "作为主图", image: "data:image/png;base64,AAAA" };
const gen = { id: 2, kind: "generate", mode: "visual", note: "把背景改成蓝色", directionCount: 3 };

test("方向报价和执行使用相同上限，重连或降级后不得静默多发", () => {
  for (const count of [3, 12, 13, 24, 25, 100]) {
    const node = { ...gen, directionCount: count };
    const { data } = collectExploreInputs([asset, node], [{ from: 1, to: 2 }], node, new Set());
    assert.equal(directionPlan(node).count, count);
    assert.equal(directionPlan(node).error, undefined);
    if (count > 12) assert.throws(() => exploreRequest(cfg, data, node), /最多 12/);
    else assert.equal(exploreRequest(cfg, data, node).cost, count * 5);
    assert.equal(exploreRequest(cfg, data, node, true).cost, 5);
    const free = { ...cfg, platform: { ...cfg.platform, tier: { maxDirections: 3 } } };
    assert.equal(Boolean(directionPlan(node, free).error), count > 3);
  }
});

test("目标色卡优先占位，0 到 3 张风格参考的首轮和重试附件一致", () => {
  const palette = { id: 4, kind: "palette", colors: ["#001122", "#1122FF", "#EFEFEF"], lockColor: "#1122FF" };
  const refs = [5, 6, 7].map((id) => ({ kind: "style", id, images: ["ref" + id], imageSettings: [{ dimensions: ["texture", "mood"] }] }));
  const card = "data:image/png;base64,c3dhdGNo";
  globalThis.document = { createElement: () => ({
    getContext: () => ({ createLinearGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    toDataURL: () => card,
  }) };
  try {
    for (const n of [0,1,2,3]) {
      const sources = [asset, palette, ...refs.slice(0,n)];
      const { data } = collectExploreInputs([...sources, gen], sources.map(({id}) => ({ from: id, to: 2 })), gen, new Set());
      const run = exploreRequest(cfg, data, gen);
      assert.deepEqual(run.photos, exploreRequest(cfg, data, gen, true).photos);
      assert.equal(run.photos.length, Math.min(n, 2) + 2);
      assert.equal(run.photos[0].image, asset.image);
      assert.deepEqual(run.photos.at(-1), { scope: SWATCH_SCOPE, image: card, required: true });
      if (n === 3) assert.match(run.imageNotice, /色卡/);
    }
  } finally {
    delete globalThis.document;
  }
});

test("找回矩阵时只查询原任务，保护已变化的输入、版本和项目", async (t) => {
  const base = createDefaultMatrix("product_scene", "test");
  const g = { ...gen, matrix: base, exploreView: "matrix" };
  const { fixedBase } = buildMatrixFixedBase(g, [asset]);
  const cell = compileMatrixCells(base, fixedBase)[0];
  const id = randomUUID();
  const ref = { cellId: cell.cellId, requestId: id, version: 1, status: "running", inputSignature: cell.inputSignature };
  const setup = (fields = {}) => {
    const matrix = { ...base, results: { [cell.cellId]: { ...ref, ...fields } } };
    store.setState({ projectId: "one", service, aiConfig: cfg, nodes: [asset, { ...g, matrix }], edges: [{from:1,to:2}] });
  };
  const get = () => store.getState().nodes[1].matrix.results[cell.cellId];
  const check = () => store.getState().reconcileMatrixPendingCells(2);
  const image = "data:image/png;base64,QUFBQQ==";
  let status = "partial";
  let onRead;
  const fetch = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.method, "GET");
    assert.equal(url, "/api/v1/explorations/" + id);
    onRead?.();
    return Response.json({ id, status, task: "edit", result: { requestId: id, items: [{data:[{url:image}]}] } });
  });
  setup({ status: "queued" });
  await check();
  assert.equal(get().status, "failed");
  assert.equal(fetch.mock.callCount(), 0);
  setup();
  await check();
  assert.equal(get().status, "done");
  assert.equal(get().artwork.image, image);
  await check();
  assert.equal(fetch.mock.callCount(), 1);
  for (status of ["running", "failed", "cancelled"]) {
    setup();
    await check();
    assert.equal(get().status, status === "running" ? "running" : "failed");
  }
  status = "ready";
  setup({ inputSignature: "obsolete" });
  await check();
  assert.equal(get().status, "stale");
  setup();
  onRead = () => store.setState({ projectId: "two" });
  await check();
  assert.equal(get().status, "running");
  setup();
  onRead = () => setup({ version: 2 });
  await check();
  assert.equal(get().version, 2);
  assert.equal(get().status, "running");
});

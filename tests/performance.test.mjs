import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { source } from "./source.mjs";
import { createAutosave, watchPageLifecycle } from "../src/store/autosave.ts";
import { makeBlob, packWorkspace, unpackWorkspace } from "../src/core/assetStorage.ts";
import { loadWorkspaceFromIndexedDb } from "../src/core/persistence.ts";
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { contentNodes, moveCards } = await import(source("store/positions.ts"));
const { createInputSelector } = await import(source("store/graphHelpers.ts"));

test("慢写入只保留最后一次修改，不并发、不积压中间版本", async () => {
  let version = 1;
  let release;
  const block = new Promise((resolve) => { release = resolve; });
  const writes = [];
  let active = 0;
  const errors = [];
  const save = createAutosave(async () => {
    assert.equal(++active, 1);
    writes.push(version);
    await block;
    active--;
  }, (error) => errors.push(error));
  save.changed(true);
  await tick();
  for (version = 2; version < 100; version++) save.changed(true);
  version = 100;
  save.changed();
  assert.equal(save.isDirty(), true);
  assert.deepEqual(writes, [1]);
  release();
  await save.flush();
  assert.deepEqual(writes, [1, 100]);
  assert.deepEqual(errors, [null, null]);
  assert.equal(save.isDirty(), false);
});

test("连续输入到达最长等待时间即保存，配额失败可重试且不循环写入", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let count = 0;
  let message;
  const save = createAutosave(async () => {
    if (++count === 1) throw new Error("quota");
  }, (error) => { message = error; });
  for (let i = 0; i < 15; i++) {
    save.changed();
    t.mock.timers.tick(100);
  }
  await tick();
  assert.equal(count, 1);
  assert.match(message, /保存失败/);
  assert.ok(save.isDirty());
  t.mock.timers.tick(5000);
  assert.equal(count, 1);
  await save.retry();
  assert.equal(count, 2);
  assert.equal(message, null);
  assert.equal(save.isDirty(), false);
});

test("切换后台和离页会处理待保存的修改，仅未写完时提示关闭风险", async (t) => {
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  let count = 0;
  const save = createAutosave(async () => { count++; }, () => {});
  const stop = watchPageLifecycle(save);
  t.after(() => { stop(); delete globalThis.window; delete globalThis.document; });
  save.changed();
  document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  assert.equal(count, 1);
  assert.ok(window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  save.changed();
  const event = new Event("beforeunload", { cancelable: true });
  Object.defineProperty(event, "returnValue", { writable: true, value: true });
  window.dispatchEvent(event);
  assert.ok(event.defaultPrevented);
  window.dispatchEvent(new Event("pagehide"));
  await tick();
  assert.equal(count, 2);
  stop();
  save.changed();
  window.dispatchEvent(new Event("pagehide"));
  await tick();
  assert.equal(count, 2);
  await save.flush();
});

test("移动只复用与坐标无关的输入，内容变化后重新派生，重复视口不通知", () => {
  const { nodes, edges, pan, scale, setViewportState } = store.getState();
  const input = createInputSelector(6);
  const first = input({ nodes, edges });
  let next = nodes;
  for (let i = 0; i < 100; i++) next = moveCards(next, [{ id: 2, x: i, y: 9 }]);
  assert.equal(contentNodes(next), nodes);
  assert.equal(input({ nodes: next, edges }), first);
  assert.equal(next.find(n => n.id === 2).x, 99);
  next = next.map(n => n.id === 2 ? { ...n, disabled: true } : n);
  assert.equal(contentNodes(next), next);
  assert.ok(!input({ nodes: next, edges }).some(n => n.id === 2));
  let calls = 0;
  const stop = store.subscribe(() => { calls++; });
  setViewportState([...pan], scale);
  stop();
  assert.equal(calls, 0);
});

test("首次加载模型模块时改字会取消原任务，不发送旧需求", async (t) => {
  const initial = store.getState();
  t.after(() => store.setState(initial, true));
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  store.setState({
    edges: [{ from: 1, to: 6 }],
    aiConfig: { ...initial.aiConfig, enabled: true, model: "mock", baseUrl: "https://offline.invalid" },
  });
  const task = store.getState().runExplore(6);
  assert.equal(store.getState().nodes.find(n => n.id === 6).status, "running");
  store.getState().updateBriefText(1, "不同的标题");
  await task;
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(store.getState().nodes.find(n => n.id === 6).status, "stale");
});

test("图片跨批次去重，历史共享对象保留，不转换文案，二进制逐字节还原", async () => {
  const pictures = Array.from({ length: 11 }, (_, i) =>
    "data:image/png;base64," + Buffer.from([0, 255, i, 23]).toString("base64"));
  const art = { image: pictures[0], title: pictures[0] };
  const unchanged = { text: pictures[1] };
  const doc = { nodes: [{ images: pictures, artwork: art, versions: [{ artwork: art }] }, unchanged] };
  const { packed, urls } = await packWorkspace(doc);
  assert.equal(urls.size, pictures.length);
  assert.equal(packed.workspace.nodes[1], unchanged);
  const node = packed.workspace.nodes[0];
  assert.equal(node.artwork, node.versions[0].artwork);
  assert.equal(node.artwork.title, pictures[0]);
  assert.equal(art.image, pictures[0]);
  const blobs = new Map([...urls].map(([k, url]) => [k, makeBlob(url)]));
  assert.deepEqual(await unpackWorkspace(packed, blobs), doc);
});

test("损坏的备用记录不可当作新建画布", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  for (const text of ["", "null", "false", "{"]) {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => text } });
    await assert.rejects(loadWorkspaceFromIndexedDb(), /暂停自动保存/);
  }
});

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { source } from "./source.mjs";

const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
const get = store.getState;
const node = (id) => get().nodes.find((n) => n.id === id);
const inputs = (id) => collectExploreInputs(get().nodes, get().edges, node(id), new Map());

function asset(id, image) {
  return { id, kind: "asset", width: 270, x: 120, y: 400 * id, role: "作为主图", image };
}

const flow = {
  prompt: "保留小羊，参考蓝天背景，三个方向",
  mode: "visual",
  ratio: "1:1",
  count: 3,
  sources: [2, 1],
  main: 1,
};

beforeEach(() => {
  store.setState(
    {
      ...store.getInitialState(),
      nodes: [asset(1, "sheep"), asset(2, "blue"), asset(7, "unrelated")],
      edges: [],
    },
    true,
  );
});

test("助手直接连入指定素材，角色只在本链生效，一次撤销恢复原画布", async () => {
  const { genId, createdIds } = await get().buildCreativeGraph(flow);
  assert.deepEqual(createdIds, [8, 9]);
  assert.equal(genId, 9);
  assert.equal(get().selectedIds[0], genId);
  assert.equal(node(genId).status, "idle");
  assert.equal(node(2).role, "作为主图");
  assert.equal(node(8).lockedFacts, undefined);
  assert.equal(node(genId).ratio, "1:1");
  const result = inputs(genId);
  assert.equal(result.ok, true);
  assert.equal(result.data.isVisual, true);
  assert.equal(result.data.count, 3);
  assert.equal(result.data.main.image, "sheep");
  assert.deepEqual(
    result.data.photos.map((p) => [p.image, p.required]),
    [
      ["blue", false],
      ["sheep", true],
    ],
  );
  get().undo();
  assert.deepEqual(
    get().nodes.map((n) => n.id),
    [1, 2, 7],
  );
  assert.deepEqual(get().edges, []);
  get().redo();
  assert.equal(inputs(genId).data.main.image, "sheep");
});

test("助手明确只参考时全部保留为风格图，海报锁定用户文案", async () => {
  const { genId } = await get().buildCreativeGraph({
    ...flow,
    mode: "poster",
    main: null,
    prompt: "活动海报，标题：羊羊节，按钮：立即报名",
  });
  const result = inputs(genId);
  assert.equal(result.data.main, undefined);
  assert.equal(result.data.isVisual, false);
  assert.deepEqual(result.data.brief.lockedFacts, { title: "羊羊节", cta: "立即报名" });
  assert.equal(
    result.data.photos.every((p) => !p.required),
    true,
  );
  assert.equal(result.data.photos.length, 2);
});

test("素材错误、重复、丢失或切换项目都不会留下半成品", async () => {
  const original = get().nodes;
  await assert.rejects(get().buildCreativeGraph({ ...flow, sources: [1, 99] }), /移除/);
  await assert.rejects(get().buildCreativeGraph({ ...flow, sources: [1, 1] }), /已经连接/);
  await assert.rejects(
    get().buildCreativeGraph({ ...flow, sources: [new File([], "bad.txt"), 1] }),
    /bad.txt/,
  );
  const task = get().buildCreativeGraph(flow);
  store.setState({ projectId: "other" });
  await assert.rejects(task, /切换/);
  assert.equal(get().nodes, original);
  assert.deepEqual(get().edges, []);
  assert.deepEqual(get().past, []);
});

test("直接用已有图做样机，追加和替换使用原画稿且可分别撤销", () => {
  const { outputId: tote } = get().extendCreativeGraph({ sourceId: 1, scene: "tote_bag" });
  const { outputId: cup } = get().extendCreativeGraph({ sourceId: tote, scene: "coffee_cup" });
  assert.deepEqual(get().edges, [
    { from: 1, to: tote },
    { from: 1, to: cup },
  ]);
  assert.equal(node(tote).mockup.sceneId, "tote_bag");
  assert.equal(node(cup).mockup.sceneId, "coffee_cup");
  assert.ok(node(cup).y > node(tote).y);
  assert.throws(
    () => get().extendCreativeGraph({ sourceId: 2, scene: "lightbox", replaceId: cup }),
    /来源/,
  );
  const replacement = get().extendCreativeGraph({ sourceId: 1, scene: "lightbox", replaceId: cup });
  assert.equal(replacement.outputId, cup);
  assert.deepEqual(replacement.createdIds, []);
  assert.equal(node(cup).mockup.sceneId, "lightbox");
  get().undo();
  assert.equal(node(cup).mockup.sceneId, "coffee_cup");
  get().undo();
  assert.equal(node(cup), undefined);
  assert.equal(node(tote).mockup.sceneId, "tote_bag");
});

test("选 B 后一次搭好编辑和样机，不改 A，单次撤销可回到选稿", async () => {
  const { genId } = await get().buildCreativeGraph(flow);
  await get().runExplore(genId);
  const original = node(genId);
  assert.equal(original.directions.length, 3);
  assert.throws(() => get().extendCreativeGraph({ sourceId: genId, scene: "tote_bag" }), /选择/);
  const { outputId, editId, createdIds } = get().extendCreativeGraph({
    sourceId: genId,
    direction: 1,
    scene: "tote_bag",
  });
  assert.equal(node(editId).artwork, original.directions[1].artwork);
  assert.equal(node(editId).editLink.label, "B");
  assert.equal(node(genId).keepIdx, original.keepIdx);
  assert.equal(node(outputId).mockup.sceneId, "tote_bag");
  assert.deepEqual(createdIds, [editId, outputId]);
  assert.deepEqual(get().edges.slice(-2), [
    { from: genId, to: editId },
    { from: editId, to: outputId },
  ]);
  get().undo();
  assert.ok(createdIds.every((id) => !node(id)));
  assert.equal(node(genId).directions.length, 3);
});

test("主图可直接编辑，复用已选编辑稿时不会再加一层编辑", () => {
  const { outputId, editId } = get().extendCreativeGraph({ sourceId: 1 });
  assert.equal(node(editId).artwork.image, "sheep");
  assert.equal(outputId, editId);
  const mockup = get().extendCreativeGraph({ sourceId: editId, scene: "tote_bag" });
  assert.deepEqual(mockup.createdIds, [mockup.outputId]);
  assert.equal(mockup.editId, editId);
  assert.equal(get().lastAddedNode.assistant, true);
  assert.deepEqual(get().edges.at(-1), { from: editId, to: mockup.outputId });
});

test("选择已有探索的方向用于新一轮创作，明确保留原来的主图选择", async () => {
  const { genId } = await get().buildCreativeGraph(flow);
  await get().runExplore(genId);
  const keep = node(genId).keepIdx;
  const branch = await get().buildCreativeGraph({
    ...flow,
    sources: [genId, 2],
    direction: 2,
    main: 0,
  });
  assert.equal(node(branch.genId).upstreamDirectionLabel, "C");
  assert.equal(inputs(branch.genId).data.main.artwork, node(genId).directions[2].artwork);
  assert.equal(node(genId).keepIdx, keep);
  assert.equal(node(2).role, "作为主图");
  const { outputId } = get().extendCreativeGraph({ sourceId: genId, direction: 2 });
  assert.equal(node(outputId).kind, "edit");
  assert.equal(node(outputId).editLink.label, "C");
});

test("空编辑稿不能偷偷降级成纯文字生成，暂停或失效的节点也不能补连", async () => {
  store.setState({
    nodes: [
      ...get().nodes,
      { id: 9, kind: "edit", x: 800, y: 0, width: 280 },
      { ...asset(10, "old"), disabled: true },
    ],
  });
  const original = get().nodes;
  await assert.rejects(get().buildCreativeGraph({ ...flow, sources: [9], main: 0 }), /暂无可用/);
  assert.throws(() => get().extendCreativeGraph({ sourceId: 10, scene: "lightbox" }), /暂停/);
  assert.equal(get().nodes, original);
});

test("空项目只留下本次流程，撤销恢复默认首屏，改过的需求不会被清除", async () => {
  const { buildTemplateWorkspace } = await import(source("core/projects.ts"));
  const blank = buildTemplateWorkspace("测试", "blank");
  store.setState({ nodes: blank.nodes, edges: blank.edges });
  const task = { ...flow, sources: [], main: undefined };
  const { createdIds, genId } = await get().buildCreativeGraph(task);
  assert.deepEqual(
    get().nodes.map((n) => n.id),
    createdIds,
  );
  assert.equal(get().nodes.length, 2);
  assert.deepEqual(get().edges, [{ from: createdIds[0], to: genId }]);
  assert.equal(inputs(genId).data.brief.text, flow.prompt);
  get().undo();
  assert.deepEqual(get().nodes, blank.nodes);
  assert.deepEqual(get().edges, blank.edges);
  get().updateBriefText(1, "原来的需求");
  await get().buildCreativeGraph(task);
  assert.equal(get().nodes.length, 4);
  assert.equal(node(1).text, "原来的需求");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import "./source.mjs";
import { inspirationFields, inspirationText, rollInspiration } from "../src/core/inspiration.ts";
import { ADD_GROUPS, DESKTOP_ADD_GROUPS, DESKTOP_TOOLS, compatibleDownstream } from "../src/core/graph.ts";
import { compileMatrixCells, createDefaultMatrix } from "../src/core/variationMatrix.ts";
import type { CanvasNode, Kind } from "../src/core/types.ts";
const { buildRecipeFile } = await import("../src/core/recipe.ts");
const { buildMatrixFixedBase, collectUpstreamNodes } = await import("../src/store/graphHelpers.ts");
const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");
const { useCanvasStore } = await import("../src/store/canvasStore.ts");

function node(id: number, kind: Kind, fields: Partial<CanvasNode> = {}): CanvasNode {
  return { id, kind, x: id * 400, y: 0, width: 320, ...fields };
}

test("菜单常用六项，编辑只从可用来源进入", () => {
  assert.deepEqual(DESKTOP_ADD_GROUPS.map((g) => g.items), [
    ["asset", "brief", "style", "palette"], ["generate", "mix"],
  ]);
  assert.deepEqual(DESKTOP_TOOLS, ["model3d", "mockup"]);
  assert.deepEqual(ADD_GROUPS[0]?.items, ["asset", "style", "brief", "palette", "generate", "mix"]);
  const items = ADD_GROUPS.flatMap((group) => group.items);
  assert.equal(new Set(items).size, items.length);
  assert.ok(items.includes("inspiration"));
  assert.ok(!items.includes("edit") && !items.includes("layout") && !items.includes("export"));
  assert.ok(compatibleDownstream("asset").includes("edit"));
  assert.deepEqual(compatibleDownstream("generate").slice(0, 3), ["generate", "mix", "edit"]);
});

test("灵感随机只改变未锁定项，分享配方不包含提示和锁定值", () => {
  const start = rollInspiration(undefined, () => 0);
  start.locked = ["主体", "风格"];
  const next = rollInspiration(start, () => 0);
  for (const key of inspirationFields) {
    assert.equal(start.values[key] === next.values[key], start.locked.includes(key));
    assert.ok(inspirationText(next).includes(next.values[key]));
  }
  const card = node(1, "brief", { inspiration: next, text: inspirationText(next) });
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("分享", [card], [])), /inspiration|漂浮的温室/);
});

test("双源融合只使用选中的两份来源，暂停后缺少来源时禁止退回单图", () => {
  const gen = node(9, "generate", { mode: "visual", exploreDimension: "breed",
    breedConfig: { parentAId: 3, parentBId: 2 }, directionCount: 5 });
  const images = [1, 2, 3].map((id) => node(id, "asset", { image: "image-" + id, role: "作为主图" }));
  const read = (list: CanvasNode[]) => collectExploreInputs([...list, gen],
    list.map((src) => ({ from: src.id, to: 9 })), gen, new Set());
  const result = read(images);
  assert.ok(result.ok);
  assert.equal(result.data.img, "image-3");
  assert.deepEqual(result.data.photos.map((p) => p.image), ["image-3", "image-2"]);
  assert.equal(result.data.breed?.ratios.length, 5);
  assert.equal(read([images[0]!, { ...images[1]!, disabled: true }]).ok, false);
  assert.equal(read([images[0]!, { ...images[1]!, image: "image-1" }]).ok, false);
  const palette = node(2, "style", { images: ["private"], imageSettings: [
    { dimensions: ["palette"], analyzedColors: ["#224466", "#ffccee"] },
  ] });
  const scoped = read([images[2]!, palette]);
  assert.ok(scoped.ok);
  assert.deepEqual(scoped.data.photos.map((p) => p.image), ["image-3"]);
});

test("矩阵从直连主图与锁定文案编译，采用同一预览，商品场景无海报文字", () => {
  const state = useCanvasStore.getState;
  const prev = state();
  const matrix = createDefaultMatrix("poster_layout");
  const gen = node(4, "generate", { matrix, exploreView: "matrix" });
  const nodes = [
    node(1, "asset", { image: "unrelated", role: "作为主图" }),
    node(2, "asset", { image: "connected", role: "作为主图" }),
    node(3, "brief", { text: "旧文案", lockedSnippets: ["上海站"], lockedFacts: { title: "新品展览", sub: "上海站", cta: "预约" } }),
    gen,
  ];
  const edges = [{ from: 2, to: 4 }, { from: 3, to: 4 }];
  try {
    useCanvasStore.setState({ nodes, edges });
    const inputs = collectUpstreamNodes(nodes, edges, gen.id);
    const { fixedBase } = buildMatrixFixedBase(gen, inputs);
    const [cell] = compileMatrixCells(matrix, fixedBase);
    assert.equal(cell!.previewArtwork.image, "connected");
    assert.equal(cell!.previewArtwork.sub, "上海站");
    const id = state().adoptMatrixCellToEdit(4, cell!.cellId);
    const edit = state().nodes.find((n) => n.id === id);
    assert.deepEqual(edit?.artwork, cell!.previewArtwork);
    assert.deepEqual(edit?.lockedFacts, nodes[2]?.lockedFacts);
    assert.deepEqual(edit?.lockedSnippets, ["上海站"]);
    const product = createDefaultMatrix("product_scene");
    for (const { previewArtwork: art } of compileMatrixCells(product,
      buildMatrixFixedBase({ ...gen, matrix: product }, inputs).fixedBase)) {
      assert.equal(art.title + art.sub + art.badge + art.cta, "");
    }
  } finally { useCanvasStore.setState(prev); }
});

test("独立图片副本不会随上游换图，也不修改原图", () => {
  const state = useCanvasStore.getState;
  const prev = state();
  try {
    useCanvasStore.setState({ nodes: [node(1, "asset", { image: "original" })], edges: [] });
    const copy = state().createEditCopy(1);
    assert.ok(copy);
    assert.equal(state().nodes[0]?.image, "original");
    state().updateNode(1, { image: "new" });
    assert.equal(state().nodes.find((n) => n.id === copy)?.artwork?.image, "original");
  } finally { useCanvasStore.setState(prev); }
});

// Run from the repository root with Node 22.18+. Synthetic inputs only, with no network or persisted project.
import { source } from "../../tests/source.mjs";
import assert from "node:assert/strict";
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} },
});
const network = [];
globalThis.fetch = async (url, init) => {
  if (url === "/api/v1/capabilities") return Response.json(service);
  assert.match(String(url), /^\/api\/v1\/explorations/);
  if (init.method === "POST") {
    network.push(JSON.parse(init.body));
    return Response.json({ error: "simulated connection loss" }, { status: 502 });
  }
  return Response.json({ status: "ready", result: { items: [{ data: [{ url: "fixture" }] }] } });
};
const { inputs, connection, compatibleDownstream, template } = await import(source("core/graph.ts"));
const { NODE_REGISTRY } = await import(source("core/nodeRegistry.ts"));
const { collectExploreInputs, exploreRequest, canvasRequest } = await import(
  source("store/explorationPipeline.ts")
);
const { buildMatrixFixedBase } = await import(source("store/graphHelpers.ts"));
const { effectiveConfig } = await import(source("core/platform.ts"));
const { createDefaultMatrix, compileMatrixCells } = await import(source("core/variationMatrix.ts"));
const { settledNodes } = await import(source("core/persistence.ts"));
const { useCanvasStore: S } = await import(source("store/canvasStore.ts"));
const kinds = Object.keys(inputs);
const dims = ["palette", "lighting", "composition", "material", "typography", "mood"];
const node = (kind, id, extra = {}) => ({
  id,
  kind,
  x: 0,
  y: 0,
  width: 340,
  status: "ready",
  ...extra,
});
const edge = (from, to, dimension) => ({ from, to, ...(dimension ? { dimension } : {}) });
let allowed = 0,
  typed = 0,
  missing = [];
for (const a of kinds)
  for (const b of kinds) {
    const n = [node(a, 1), node(b, 2)];
    const accepted = !connection(n, [], 1, 2).error;
    assert.equal(accepted, inputs[b].includes(a));
    assert.deepEqual(NODE_REGISTRY[b].inputs, inputs[b]);
    if (accepted) {
      allowed++;
      assert.ok(connection(n, [edge(1, 2)], 1, 2).error);
      if (!compatibleDownstream(a).includes(b)) missing.push(a + "→" + b);
      if (inputs[a].includes(b)) assert.ok(connection(n, [edge(1, 2)], 2, 1).error);
    }
    for (const d of dims) {
      if (connection(n, [], 1, 2, d).error) continue;
      typed++;
      assert.ok(connection(n, [edge(1, 2, d)], 1, 2, d).error);
      assert.deepEqual(connection([...n, node(a, 3)], [edge(1, 2, d)], 3, 2, d).replace, edge(1, 2, d));
    }
  }
console.log("graph", {
  kinds: kinds.length,
  ordinary: kinds.length ** 2,
  allowed,
  typedCases: kinds.length ** 2 * dims.length,
  typed,
  missing,
});
const asset = node("asset", 1, {
  image: "data:image/png;base64,AAAA",
  name: "fixture.png",
  role: "作为主图",
});
const gen = node("generate", 2, { mode: "visual", note: "用蓝色重绘杯子", directionCount: 13 });
const a = node("asset", 3, { ...asset, id: 3, image: "other" });
const links = [edge(1, 2)];
const read = (nodes, wires = links, target = gen) =>
  collectExploreInputs(nodes, wires, target, new Set());
assert.equal(read([asset, gen, a]).data.img, asset.image);
assert.equal(read([asset, gen, a], [...links, edge(3, 2)]).ok, false);
assert.equal(
  read([asset, gen, { ...a, disabled: true }], [...links, edge(3, 2)]).data.img,
  asset.image,
);
assert.equal(
  read([asset, gen, a], [...links, { ...edge(3, 2), imageRole: "reference" }]).data.img,
  asset.image,
);
assert.ok(!JSON.stringify(template([asset, gen], links)).includes("fixture.png"));
assert.ok(!JSON.stringify(template([asset, gen], links)).includes("base64"));
console.log("isolated input / conflict / pause / explicit role / template checks passed");
const offer = {
  model: "fixture",
  version: "test",
  provider: "Test",
  units: 5,
  multiImage: { model: "fixture", provider: "Test" },
};
const service = {
  catalog: {
    fast: {},
    balanced: { generate: offer, edit: offer, vision: { ...offer, units: 2 } },
    high: {},
  },
  maxTask: 120,
  usage: { available: 999999 },
  authenticated: true,
};
const cfg = effectiveConfig("smart", "balanced", {}, service);
const x = read([asset, gen]).data;
console.log(
  "saved count",
  gen.directionCount,
  "UI formula",
  canvasRequest(cfg, x.photos, true, x.img, false, Math.min(12, x.count)).cost,
  "run quote",
  exploreRequest(cfg, x, gen).cost,
);
const palette = node("palette", 4, { colors: ["#0000ff", "#102030", "#eeeeee"], lockColor: "#0000ff" });
const refs = [5, 6, 7].map((id) =>
  node("style", id, { images: ["ref" + id], imageSettings: [{ dimensions: ["mood", "texture"] }] }),
);
const set = [asset, gen, palette, ...refs];
const inp = read(
  set,
  set.filter((n) => n !== gen).map((n) => edge(n.id, 2)),
).data;
console.log(
  "palette + main + 3 style refs",
  exploreRequest(cfg, inp, gen).photos.map((p) => p.scope),
);
const matrix = createDefaultMatrix("product_scene", "fixture");
const mg = { ...gen, matrix, exploreView: "matrix" };
const { fixedBase } = buildMatrixFixedBase(mg, [asset]);
const cell = compileMatrixCells(matrix, fixedBase)[0];
S.setState({ nodes: [asset, mg], edges: links, aiConfig: cfg, service });
await S.getState().runMatrixCells(2, [cell.cellId]);
const stored = S.getState().nodes[1].matrix.results[cell.cellId];

assert.equal(network.length, 1);
console.log("matrix persisted requestId matches outgoing", stored.requestId === network[0].requestId);
const pending = {
  ...mg,
  status: "running",
  matrix: {
    ...matrix,
    results: { [cell.cellId]: { ...stored, status: "running", requestId: network[0].requestId } },
  },
};
const snapshot = settledNodes([asset, pending]);
console.log(
  "snapshot status node / cell",
  snapshot[1].status,
  snapshot[1].matrix.results[cell.cellId].status,
);
S.setState({ nodes: snapshot });
await S.getState().reconcileMatrixPendingCells(2);
console.log(
  "manual reconcile with server ready →",
  S.getState().nodes[1].matrix.results[cell.cellId].status,
);
const directions = ["A", "B"].map((label) => ({
  id: label,
  label,
  artwork: { image: label, mode: "visual", colors: ["#ffffff"] },
}));
S.setState({
  nodes: [{ ...gen, directions, keepIdx: 1 }, node("edit", 8), node("mockup", 9)],
  edges: [],
  selectedDirections: [{ nodeId: 2, directionId: "B" }],
});
S.getState().connectNodes(2, 8);
S.getState().connectNodes(2, 9);
const { resolveMockupInput } = await import(source("core/mockupEngine.ts"));
const [parent, edit, mockup] = S.getState().nodes;
console.log(
  "connected selected B → edit / mockup",
  edit.artwork?.image,
  resolveMockupInput(parent, mockup.upstreamDirectionLabel).visual?.image,
);

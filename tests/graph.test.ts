import { test } from "node:test";
import assert from "node:assert/strict";
import { connection, template, downstream, inputs } from "../src/features/exploration/graph.ts";
const nodes = [
  { id: 1, kind: "brief" },
  { id: 2, kind: "generate" },
  { id: 3, kind: "edit" },
  { id: 4, kind: "brief" },
] as const;
const e = [
  { from: 1, to: 2 },
  { from: 2, to: 3 },
];
test("node graph rejects duplicate and reverse edges and identifies replaceable input", () => {
  assert.equal(Object.keys(inputs).length, 14);
  assert.equal(Object.hasOwn(inputs, "series"), false);
  assert.ok(connection([...nodes], e, 1, 2).error);
  assert.ok(connection([...nodes], e, 3, 2).error);
  assert.deepEqual(connection([...nodes], e, 4, 2).replace, e[0]);
  assert.deepEqual([...downstream(e, 1)], [2, 3]);
});
test("templates keep only whitelisted configuration and internal edges", () => {
  const group = nodes
    .slice(0, 2)
    .map((n) => ({
      ...n,
      x: 20,
      y: 20,
      text: "私人",
      images: ["私人"],
      note: "私人",
      results: ["私人"],
    }));
  const saved = template(group, e);
  assert.equal(JSON.stringify(saved).includes("私人"), false);
  assert.deepEqual(saved.edges, [e[0]]);
});
test("style accepts one active image input and export has one active source", () => {
  const refs = Array.from({ length: 2 }, (_, i) => ({ id: i + 1, kind: "asset" as const }));
  const list = [...refs, { id: 6, kind: "style" as const }];
  const wires = [{ from: 1, to: 6 }];
  assert.deepEqual(connection(list, wires, 2, 6).replace, { from: 1, to: 6 });
  const graph = [...nodes, { id: 5, kind: "export" as const }];
  const old = { from: 3, to: 5 };
  assert.deepEqual(connection(graph, [...e, old], 2, 5).replace, old);
});
test("edit node and generate node can connect to downstream generate, palette and style without loops", () => {
  const chain = [
    { id: 1, kind: "asset" as const },
    { id: 2, kind: "generate" as const },
    { id: 3, kind: "edit" as const },
    { id: 4, kind: "asset" as const },
    { id: 5, kind: "generate" as const },
    { id: 6, kind: "palette" as const },
    { id: 7, kind: "style" as const },
  ];
  const wires = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 4, to: 5 },
  ];
  // edit + new reference asset can coexist on a new generate node
  assert.deepEqual(connection(chain, wires, 3, 5), { replace: undefined });
  // edit can also feed palette and style
  assert.deepEqual(connection(chain, wires, 3, 6), { replace: undefined });
  assert.deepEqual(connection(chain, wires, 3, 7), { replace: undefined });
  // palette replaces existing asset source when edit is connected
  assert.deepEqual(connection(chain, [...wires, { from: 4, to: 6 }], 3, 6).replace, { from: 4, to: 6 });
  // direct generate -> generate is allowed (picks upstream A/B/C direction), while reverse loop is rejected
  assert.deepEqual(connection(chain, wires, 2, 5), { replace: undefined });
  assert.ok(connection(chain, [...wires, { from: 2, to: 5 }], 5, 2).error);
});

test("DNA keeps one base across kinds and mix accepts six traits before the main image", () => {
  const sources = [
    { id: 1, kind: "asset" as const }, { id: 2, kind: "edit" as const },
    { id: 3, kind: "dna" as const }, { id: 4, kind: "mix" as const },
  ];
  const dims = ["palette", "composition", "material", "lighting", "mood", "typography"] as const;
  const typed = dims.map((dimension) => ({ from: 1, to: 4, dimension }));
  assert.equal(connection(sources, typed, 1, 4).error, undefined);
  assert.ok(connection(sources, [...typed, { from: 1, to: 4 }], 2, 4).error);
  const base = { from: 1, to: 3 };
  const incoming = [...typed.map((edge) => ({ ...edge, to: 3 })), base];
  assert.deepEqual(connection(sources, incoming, 2, 3).replace, base);
});

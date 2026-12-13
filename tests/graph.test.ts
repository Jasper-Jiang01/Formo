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
test("eight node graph rejects duplicate and reverse edges and identifies replaceable input", () => {
  assert.equal(Object.keys(inputs).length, 8);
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
test("style accepts up to four inputs and export has one active source", () => {
  const refs = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, kind: "asset" as const }));
  const list = [...refs, { id: 6, kind: "style" as const }];
  const wires = refs.slice(0, 4).map((n) => ({ from: n.id, to: 6 }));
  assert.ok(connection(list, wires, 5, 6).error);
  const graph = [...nodes, { id: 5, kind: "export" as const }];
  const old = { from: 3, to: 5 };
  assert.deepEqual(connection(graph, [...e, old], 2, 5).replace, old);
});

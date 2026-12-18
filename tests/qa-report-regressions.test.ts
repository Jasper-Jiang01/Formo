import assert from "node:assert/strict";
import test from "node:test";
import { makeBlob, packWorkspace, unpackWorkspace } from "../src/core/assetStorage.ts";
import { validGraph } from "../src/core/recipe.ts";
import type { PersistedWorkspace } from "../src/core/persistence.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("P0 regression: packWorkspace/unpackWorkspace preserves mixPicks.image node refs without colliding with blob keys", async () => {
  const doc: PersistedWorkspace = {
    schema: "altera.workspace.v1",
    projectName: "混搭恢复回归",
    nodes: [
      {
        id: 1,
        kind: "asset",
        x: 80,
        y: 80,
        width: 280,
        status: "ready",
        name: "参考图",
        image: TINY_PNG,
      },
      {
        id: 2,
        kind: "mix",
        x: 440,
        y: 80,
        width: 360,
        status: "ready",
        mixPicks: {
          image: "asset:1",
          layout: "asset:1",
          palette: "asset:1:dna:palette",
        },
        artwork: {
          mode: "poster",
          layout: "hero",
          ratio: "3:4",
          bg: "#111827",
          fg: "#F8FAFC",
          accent: "#6366F1",
          colors: ["#111827", "#F8FAFC", "#6366F1"],
          image: TINY_PNG,
          title: "混搭测试",
          sub: "副标题",
          badge: "TEST",
          cta: "查看",
          idea: "回归验证",
        },
      },
    ],
    edges: [
      { from: 1, to: 2 },
      { from: 1, to: 2, dimension: "palette" },
    ],
    groups: [],
    techniques: [],
    collections: [],
    savedAt: Date.now(),
  };

  const { packed, urls } = await packWorkspace(doc);
  assert.equal(packed.keys.length, 1);

  const blobs = new Map([...urls].map(([k, v]) => [k, makeBlob(v)]));
  const restored = await unpackWorkspace(packed, blobs);

  assert.equal(restored.nodes[0]?.image, TINY_PNG);
  assert.equal(restored.nodes[1]?.mixPicks?.image, "asset:1");
  assert.equal(restored.nodes[1]?.mixPicks?.layout, "asset:1");
  assert.equal(restored.nodes[1]?.artwork?.image, TINY_PNG);

  // Real missing media ref in a real image field must still throw
  const broken = structuredClone(packed);
  broken.workspace.nodes[0]!.image = "asset:deadbeef";
  await assert.rejects(unpackWorkspace(broken, blobs), /图片引用无效/);
});

test("P1 regression: validGraph allows multi-dimension edges between same nodes and rejects duplicates/cycles/overflow", () => {
  const nodes: Pick<CanvasNode, "id" | "kind" | "x" | "y">[] = [
    { id: 1, kind: "asset", x: 0, y: 0 },
    { id: 2, kind: "mix", x: 300, y: 0 },
  ];

  // Two dimensions from same source -> valid
  const twoDims: CanvasEdge[] = [
    { from: 1, to: 2, dimension: "palette" },
    { from: 1, to: 2, dimension: "lighting" },
  ];
  assert.equal(validGraph(nodes, twoDims, true), true);

  // Main untyped image + all 6 DNA dimensions = 7 total -> valid
  const allSeven: CanvasEdge[] = [
    { from: 1, to: 2 },
    { from: 1, to: 2, dimension: "palette" },
    { from: 1, to: 2, dimension: "composition" },
    { from: 1, to: 2, dimension: "lighting" },
    { from: 1, to: 2, dimension: "material" },
    { from: 1, to: 2, dimension: "typography" },
    { from: 1, to: 2, dimension: "mood" },
  ];
  assert.equal(validGraph(nodes, allSeven, true), true);

  // Duplicate same dimension -> invalid
  const dupDim: CanvasEdge[] = [
    { from: 1, to: 2, dimension: "palette" },
    { from: 1, to: 2, dimension: "palette" },
  ];
  assert.equal(validGraph(nodes, dupDim, true), false);

  // Duplicate untyped edge -> invalid
  const dupUntyped: CanvasEdge[] = [
    { from: 1, to: 2 },
    { from: 1, to: 2 },
  ];
  assert.equal(validGraph(nodes, dupUntyped, true), false);

  // Cycle -> invalid
  const cycleNodes: Pick<CanvasNode, "id" | "kind" | "x" | "y">[] = [
    { id: 1, kind: "generate", x: 0, y: 0 },
    { id: 2, kind: "generate", x: 300, y: 0 },
  ];
  const cycleEdges: CanvasEdge[] = [
    { from: 1, to: 2 },
    { from: 2, to: 1 },
  ];
  assert.equal(validGraph(cycleNodes, cycleEdges, true), false);
});

test("P1 regression: hero series graph brief -> generate -> series is valid while brief -> edit is rejected", () => {
  const invalidNodes: Pick<CanvasNode, "id" | "kind" | "x" | "y">[] = [
    { id: 1, kind: "brief", x: 60, y: 120 },
    { id: 2, kind: "edit", x: 410, y: 80 },
    { id: 3, kind: "series", x: 790, y: 60 },
  ];
  assert.equal(
    validGraph(
      invalidNodes,
      [
        { from: 1, to: 2 },
        { from: 2, to: 3 },
      ],
      true,
    ),
    false,
  );

  const validNodes: Pick<CanvasNode, "id" | "kind" | "x" | "y">[] = [
    { id: 1, kind: "brief", x: 60, y: 120 },
    { id: 2, kind: "generate", x: 410, y: 80 },
    { id: 3, kind: "series", x: 840, y: 60 },
  ];
  assert.equal(
    validGraph(
      validNodes,
      [
        { from: 1, to: 2 },
        { from: 2, to: 3 },
      ],
      true,
    ),
    true,
  );
});

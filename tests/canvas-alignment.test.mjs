import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";

const { computeSmartSnap, computeAutoLayout } = await import(source("core/canvasAlignment.ts"));

test("computeSmartSnap magnetically snaps to sibling edges/centers and falls back to 12px grid", () => {
  const sibling = { id: 1, x: 120, y: 84, width: 300, height: 240 };

  // Within 10px of left edge (120) and top edge (84) -> snaps both + emits 2 guides
  const snapped = computeSmartSnap({ id: 2, x: 126, y: 78, width: 300, height: 200 }, [sibling]);
  assert.equal(snapped.x, 120);
  assert.equal(snapped.y, 84);
  assert.equal(snapped.snappedX, true);
  assert.equal(snapped.snappedY, true);
  assert.equal(snapped.guides.length, 2);

  // Far away -> snaps cleanly to 12px grid with 0 guides
  const grid = computeSmartSnap({ id: 2, x: 605, y: 403, width: 300, height: 200 }, [sibling]);
  assert.equal(grid.x, 600);
  assert.equal(grid.y, 408);
  assert.equal(grid.snappedX, false);
  assert.equal(grid.snappedY, false);
  assert.equal(grid.guides.length, 0);
});

test("computeAutoLayout organizes upstream, generate, and edit nodes into aligned non-overlapping columns", () => {
  const nodes = [
    { id: 1, kind: "asset", x: 523, y: 412, width: 300 },
    { id: 2, kind: "brief", x: 19, y: 900, width: 360 },
    { id: 3, kind: "generate", x: 120, y: 50, width: 660 },
    { id: 4, kind: "edit", x: 30, y: 30, width: 320 },
  ];
  const edges = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
  ];
  const laid = computeAutoLayout(nodes, edges);
  const byId = new Map(laid.map((p) => [p.id, p]));

  // Column 0: asset (1) & brief (2) share identical aligned X
  assert.equal(byId.get(1).x, byId.get(2).x);
  assert.ok(byId.get(2).y > byId.get(1).y);
  // Column 1: generate (3) strictly to the right of column 0
  assert.ok(byId.get(3).x > byId.get(1).x + 360);
  // Column 2: edit (4) strictly to the right of generate (3)
  assert.ok(byId.get(4).x > byId.get(3).x + 660);
});

test("computeAutoLayout guarantees zero overlap across wide generate, palette, brief, origins mix, and series without measuredSizes", () => {
  const nodes = [
    { id: 1, kind: "asset", x: 500, y: 100, width: 320, analyzedSize: [1600, 900] },
    { id: 2, kind: "brief", x: 510, y: 120, width: 320 },
    { id: 3, kind: "palette", x: 520, y: 130, width: 280 },
    {
      id: 4,
      kind: "generate",
      x: 530,
      y: 140,
      width: 660,
      directions: [
        { id: "a", artwork: { ratio: "16:9" } },
        { id: "b", artwork: { ratio: "16:9" } },
        { id: "c", artwork: { ratio: "16:9" } },
        { id: "d", artwork: { ratio: "16:9" } },
      ],
    },
    {
      id: 5,
      kind: "mix",
      x: 540,
      y: 150,
      width: 320,
      artwork: { ratio: "3:4" },
      origins: {
        layout: { nodeId: 4, directionId: "a", version: 1 },
        color: { nodeId: 4, directionId: "b", version: 1 },
      },
    },
    {
      id: 6,
      kind: "series",
      x: 550,
      y: 160,
      width: 660,
      seriesItems: [{ id: "main" }, { id: "square" }, { id: "banner" }, { id: "story" }],
    },
  ];
  const edges = [
    { from: 1, to: 4 },
    { from: 2, to: 4 },
    { from: 3, to: 4 },
    { from: 5, to: 6 },
  ];

  const laid = computeAutoLayout(nodes, edges);
  const byId = new Map(laid.map((p) => [p.id, p]));

  // Realistic rendered sizes matching NodeFrame / GenerateNode / SeriesNode
  const renderedSize = new Map([
    [1, { w: 427, h: 400 }],
    [2, { w: 320, h: 340 }],
    [3, { w: 428, h: 340 }],
    [4, { w: 920, h: 660 }],
    [5, { w: 320, h: 647 }],
    [6, { w: 660, h: 720 }],
  ]);

  // Verify column progression: col 0 (1,2,3) < col 1 (4) < col 2 (5 via origins) < col 3 (6)
  assert.ok(byId.get(4).x >= byId.get(3).x + renderedSize.get(3).w + 48);
  assert.ok(byId.get(5).x >= byId.get(4).x + renderedSize.get(4).w + 48);
  assert.ok(byId.get(6).x >= byId.get(5).x + renderedSize.get(5).w + 48);

  // Pairwise non-overlap check across all nodes
  for (let i = 0; i < laid.length; i++) {
    for (let j = i + 1; j < laid.length; j++) {
      const a = laid[i];
      const b = laid[j];
      const sa = renderedSize.get(a.id);
      const sb = renderedSize.get(b.id);
      const separated =
        a.x + sa.w + 24 <= b.x ||
        b.x + sb.w + 24 <= a.x ||
        a.y + sa.h + 24 <= b.y ||
        b.y + sb.h + 24 <= a.y;
      assert.ok(separated, `Nodes ${a.id} and ${b.id} overlapped`);
    }
  }
});

test("computeAutoLayout reserves full expanded style moodboard bounds and honors measuredSizes", () => {
  const nodes = [
    { id: 10, kind: "style", x: 100, y: 100, width: 320, height: 240, collapsed: false },
    { id: 11, kind: "asset", groupId: 10, x: 124, y: 164, width: 320, analyzedSize: [800, 800] },
    { id: 12, kind: "asset", groupId: 10, x: 464, y: 164, width: 320, analyzedSize: [800, 800] },
    { id: 20, kind: "brief", x: 100, y: 200, width: 340 },
    { id: 30, kind: "generate", x: 150, y: 120, width: 660 },
  ];
  const edges = [
    { from: 10, to: 30 },
    { from: 20, to: 30 },
  ];
  const measured = new Map([
    [20, { width: 380, height: 590 }],
    [30, { width: 780, height: 810 }],
  ]);

  const laid = computeAutoLayout(nodes, edges, measured);
  const byId = new Map(laid.map((p) => [p.id, p]));

  // Moodboard member cards span width ~708px, so generate (30) must be strictly to its right
  assert.ok(byId.get(30).x >= byId.get(10).x + 708 + 48);
  // Brief (20) below moodboard (10) must not overlap moodboard height (~440px)
  assert.ok(byId.get(20).y >= byId.get(10).y + 440 + 24);
});

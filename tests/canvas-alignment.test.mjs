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

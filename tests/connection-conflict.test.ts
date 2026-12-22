import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWavyConnectionPath,
  evaluateConnectionConflict,
} from "../src/core/connectionConflict.ts";

test("evaluateConnectionConflict increases tension monotonically as a 2nd palette nears generate", () => {
  const nodes = [
    { id: 1, kind: "palette" as const },
    { id: 2, kind: "palette" as const },
    { id: 3, kind: "generate" as const },
  ];
  const edges = [{ from: 1, to: 3 }];
  const targets = [
    { id: 1, x: 0, y: 0, width: 280, height: 140 },
    { id: 2, x: 0, y: 200, width: 280, height: 140 },
    { id: 3, x: 500, y: 80, width: 420, height: 240 },
  ];

  // Port of node 3 is at (500, 200)
  const far = evaluateConnectionConflict(2, undefined, 100, 200, targets, nodes, edges);
  assert.equal(far, null);

  const mid = evaluateConnectionConflict(2, undefined, 340, 200, targets, nodes, edges);
  const near = evaluateConnectionConflict(2, undefined, 460, 200, targets, nodes, edges);
  const onPort = evaluateConnectionConflict(2, undefined, 500, 200, targets, nodes, edges);

  assert.ok(mid && near && onPort);
  assert.equal(mid.kind, "duplicate");
  assert.equal(near.label, "已有配色 · 不可重复连接");
  assert.ok(mid.tension > 0 && mid.tension < near.tension);
  assert.ok(near.tension < onPort.tension);
  assert.equal(onPort.tension, 1);
});

test("buildWavyConnectionPath returns calm cubic bezier at tension 0 and wavy polyline at high tension", () => {
  const calm = buildWavyConnectionPath(0, 100, 300, 100, 0, 0);
  assert.ok(calm.includes(" C "), "expected smooth cubic bezier when tension is 0");

  const wavy = buildWavyConnectionPath(0, 100, 300, 100, 0.9, 1.2);
  assert.ok(wavy.includes(" L "), "expected sampled wavy polyline when tension > 0");
  // Extract y coordinates and confirm significant vertical deviation from y=100
  const ys = [...wavy.matchAll(/(-?\d+\.\d+),(-?\d+\.\d+)/g)].map((m) => Number(m[2]));
  const maxDev = Math.max(...ys.map((y) => Math.abs(y - 100)));
  assert.ok(maxDev > 8, `expected dramatic wave amplitude (>8px), got ${maxDev.toFixed(2)}px`);
});

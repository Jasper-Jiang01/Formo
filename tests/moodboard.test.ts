import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCollapsedPreviewLayout,
  computeGroupBounds,
  estimateAssetCardHeight,
  getGroupMembers,
  GROUP_PAD_BOTTOM,
  GROUP_PAD_TOP,
  GROUP_PAD_X,
} from "../src/core/moodboard.ts";
import type { CanvasNode } from "../src/core/types.ts";

const makeAsset = (id: number, x: number, y: number, extra: Partial<CanvasNode> = {}): CanvasNode => ({
  id,
  kind: "asset",
  x,
  y,
  width: 320,
  name: `ref-${id}.png`,
  image: `data:image/png;base64,img${id}`,
  ...extra,
});

test("computeGroupBounds wraps member assets with exact padding without mutating positions", () => {
  const a1 = makeAsset(1, 200, 300, { analyzedRatio: "1:1" });
  const a2 = makeAsset(2, 560, 300, { analyzedRatio: "3:4" });
  const bounds = computeGroupBounds([a1, a2]);

  assert.equal(a1.x, 200);
  assert.equal(a1.y, 300);
  assert.equal(bounds.x, 200 - GROUP_PAD_X);
  assert.equal(bounds.y, 300 - GROUP_PAD_TOP);
  assert.ok(bounds.width >= 560 + 320 - 200 + GROUP_PAD_X * 2);
  assert.ok(bounds.height >= 320 + GROUP_PAD_TOP + GROUP_PAD_BOTTOM);
});

test("computeCollapsedPreviewLayout preserves relative spatial arrangement inside summary box", () => {
  const leftTop = makeAsset(1, 100, 100, { analyzedRatio: "1:1" });
  const rightTop = makeAsset(2, 500, 100, { analyzedRatio: "1:1" });
  const rightBottom = makeAsset(3, 500, 480, { analyzedRatio: "16:9" });

  const rects = computeCollapsedPreviewLayout([leftTop, rightTop, rightBottom], 330, 112);
  assert.equal(rects.length, 3);
  const byId = new Map(rects.map((r) => [r.node.id, r]));

  assert.ok(byId.get(1)!.left < byId.get(2)!.left);
  assert.ok(byId.get(2)!.top < byId.get(3)!.top);
  for (const r of rects) {
    assert.ok(r.left >= 0 && r.top >= 0);
    assert.ok(r.left + r.width <= 332);
    assert.ok(r.top + r.height <= 114);
  }
});

test("getGroupMembers returns only asset nodes assigned to the specified moodboard", () => {
  const nodes: CanvasNode[] = [
    makeAsset(1, 0, 0, { groupId: 10 }),
    makeAsset(2, 360, 0, { groupId: 10 }),
    makeAsset(3, 800, 0),
    { id: 10, kind: "style", x: -24, y: -64, width: 720, height: 420, name: "星夜票集" },
  ];
  const members = getGroupMembers(nodes, 10);
  assert.deepEqual(
    members.map((m) => m.id),
    [1, 2],
  );
});

test("estimateAssetCardHeight respects analyzed aspect ratio and clamps extreme ratios", () => {
  const square = makeAsset(1, 0, 0, { analyzedSize: [800, 800] });
  const wide = makeAsset(2, 0, 0, { analyzedSize: [1600, 400] });
  const tall = makeAsset(3, 0, 0, { analyzedSize: [400, 1600] });
  assert.equal(estimateAssetCardHeight(square), 352);
  assert.ok(estimateAssetCardHeight(wide) < estimateAssetCardHeight(square));
  assert.ok(estimateAssetCardHeight(tall) > estimateAssetCardHeight(square));
});

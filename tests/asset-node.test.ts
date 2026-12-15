import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSET_CARD_MAX_WIDTH,
  ASSET_CARD_MIN_WIDTH,
  buildCssFilter,
  computeAssetCardWidth,
  computeCenteredCropRect,
  DEFAULT_ADJUSTMENTS,
  formatBorrowCtaLabel,
  hasNonDefaultAdjustments,
} from "../src/core/assetTransforms.ts";
import { buildGeneRecipe } from "../src/core/references.ts";
import type { CanvasNode } from "../src/core/types.ts";

test("buildCssFilter generates expected CSS filter string and detects changes", () => {
  assert.equal(hasNonDefaultAdjustments(DEFAULT_ADJUSTMENTS), false);
  const neutral = buildCssFilter(DEFAULT_ADJUSTMENTS);
  assert.match(neutral, /brightness\(1\.00\)/);
  assert.match(neutral, /contrast\(1\.00\)/);
  assert.match(neutral, /saturate\(1\.00\)/);

  const edited = {
    brightness: 10,
    contrast: 20,
    saturation: 38,
    hue: 26,
    temperature: 10,
  };
  assert.equal(hasNonDefaultAdjustments(edited), true);
  const css = buildCssFilter(edited);
  assert.match(css, /brightness\(1\.10\)/);
  assert.match(css, /contrast\(1\.20\)/);
  assert.match(css, /saturate\(1\.38\)/);
  assert.match(css, /hue-rotate\(/);
  assert.match(css, /sepia\(/);
});

test("computeCenteredCropRect centers crop accurately for aspect ratios", () => {
  const sq = computeCenteredCropRect(1200, 800, "1:1");
  assert.deepEqual(sq, { sx: 200, sy: 0, sw: 800, sh: 800 });

  const portrait = computeCenteredCropRect(1000, 1000, "3:4");
  assert.deepEqual(portrait, { sx: 125, sy: 0, sw: 750, sh: 1000 });

  const orig = computeCenteredCropRect(1200, 800, "original");
  assert.deepEqual(orig, { sx: 0, sy: 0, sw: 1200, sh: 800 });
});

test("formatBorrowCtaLabel adapts to selected dimensions and image role", () => {
  assert.equal(formatBorrowCtaLabel(["palette"], "只作参考"), "仅借配色，连接探索");
  assert.equal(formatBorrowCtaLabel(["palette", "composition"], "只作参考"), "借配色与构图，连接探索");
  assert.equal(formatBorrowCtaLabel(["palette", "composition", "mood"], "只作参考"), "借 3 项特征，连接探索");
  assert.equal(formatBorrowCtaLabel(["palette"], "作为主图"), "作为主图，连接探索");
  assert.equal(formatBorrowCtaLabel([], "Logo"), "作为 Logo，连接探索");
});

test("computeAssetCardWidth adapts to portrait, square, and landscape image sizes", () => {
  assert.equal(computeAssetCardWidth(undefined), ASSET_CARD_MIN_WIDTH);
  assert.equal(computeAssetCardWidth([750, 1624]), ASSET_CARD_MIN_WIDTH);
  assert.equal(computeAssetCardWidth([1000, 1000]), ASSET_CARD_MIN_WIDTH);

  const w43 = computeAssetCardWidth([1200, 900]);
  const w169 = computeAssetCardWidth([1920, 1080]);
  const wUltraWide = computeAssetCardWidth([3200, 600]);
  assert.ok(w43 > ASSET_CARD_MIN_WIDTH && w43 < w169);
  assert.ok(w169 > w43 && w169 <= ASSET_CARD_MAX_WIDTH);
  assert.equal(wUltraWide, ASSET_CARD_MAX_WIDTH);
});

test("buildGeneRecipe attributes dimensions to upstream nodes and flags conflicts", () => {
  const assetA: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 260,
    name: "落日照片.png",
    image: "data:image/png;base64,a",
    role: "只作参考",
    dimensions: ["palette", "mood"],
    analyzedColors: ["#FF6B35", "#2B193D"],
  };
  const assetB: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 0,
    y: 300,
    width: 260,
    name: "演出海报.jpg",
    image: "data:image/png;base64,b",
    role: "只作参考",
    dimensions: ["composition", "palette"],
    analyzedColors: ["#111111", "#EEEEEE"],
  };
  const assetC: CanvasNode = {
    id: 3,
    kind: "asset",
    x: 0,
    y: 600,
    width: 260,
    name: "旧唱片封套.webp",
    image: "data:image/png;base64,c",
    role: "只作参考",
    dimensions: ["texture"],
  };

  const recipe = buildGeneRecipe([assetA, assetB, assetC]);
  assert.deepEqual(
    recipe.map((s) => ({ dim: s.dim, sourceName: s.sourceName, conflictCount: s.conflictCount })),
    [
      { dim: "palette", sourceName: "落日照片", conflictCount: 2 },
      { dim: "composition", sourceName: "演出海报", conflictCount: 0 },
      { dim: "texture", sourceName: "旧唱片封套", conflictCount: 0 },
      { dim: "mood", sourceName: "落日照片", conflictCount: 0 },
    ],
  );

  // Explicit palette node overrides asset palette conflict
  const paletteNode: CanvasNode = {
    id: 4,
    kind: "palette",
    x: 0,
    y: 900,
    width: 300,
    name: "品牌主色",
    colors: ["#6247EF", "#EEF0FF"],
  };
  const withPalette = buildGeneRecipe([assetA, assetB, paletteNode]);
  const palSlot = withPalette.find((s) => s.dim === "palette");
  assert.equal(palSlot?.sourceName, "品牌主色");
  assert.equal(palSlot?.sourceKind, "palette");
  assert.equal(palSlot?.conflictCount, 0);
});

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

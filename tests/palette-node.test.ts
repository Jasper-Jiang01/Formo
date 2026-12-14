import assert from "node:assert/strict";
import test from "node:test";
import { getInspirationPalettes } from "../src/core/inspirationPalettes.ts";
import {
  BUILTIN_PALETTES,
  generateOklchHarmony,
  generatePaletteBranches,
  getContrastRatio,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  isLightHex,
  normalizeHex,
  shufflePalettePreservingLocks,
} from "../src/core/paletteTools.ts";

test("HEX/RGB/HSV conversions round-trip cleanly and detect luminance", () => {
  assert.equal(normalizeHex("abc"), "#AABBCC");
  assert.equal(normalizeHex("#6247ef"), "#6247EF");
  assert.equal(normalizeHex("invalid"), null);

  const rgb = hexToRgb("#6247EF");
  assert.deepEqual(rgb, { r: 98, g: 71, b: 239 });

  const hsv = hexToHsv("#6247EF");
  const back = hsvToHex(hsv.h, hsv.s, hsv.v);
  assert.ok(back.startsWith("#") && back.length === 7);

  assert.equal(isLightHex("#EEF0FF"), true);
  assert.equal(isLightHex("#0D1229"), false);
});

test("shufflePalettePreservingLocks keeps all locked colors intact", () => {
  const base = BUILTIN_PALETTES[0]!.colors;
  const locked = ["#6247EF", "#0D1229"];
  const next = shufflePalettePreservingLocks(base, locked, 60);

  assert.equal(next.length, base.length);
  assert.equal(next[0], "#0D1229");
  assert.equal(next[2], "#6247EF");
  assert.notEqual(next[1], base[1]);
});

test("generatePaletteBranches creates requested count of branches preserving locked colors", () => {
  const base = BUILTIN_PALETTES[0]!.colors;
  const branches = generatePaletteBranches(base, ["#6247EF"], "#6247EF", "保留品牌紫，试试更克制的配色", 3);

  assert.equal(branches.length, 3);
  for (const b of branches) {
    assert.equal(b.colors.length, 5);
    assert.equal(b.colors[2], "#6247EF");
    assert.equal(b.lockColor, "#6247EF");
    assert.deepEqual(b.lockedColors, ["#6247EF"]);
  }
});

test("OKLCH harmony, WCAG contrast, and inspiration library return valid hex palettes", () => {
  const harmonious = generateOklchHarmony("#6247EF", "analogous", 5);
  assert.equal(harmonious.length, 5);
  for (const hex of harmonious) {
    assert.match(hex, /^#[0-9A-F]{6}$/);
  }

  assert.ok(getContrastRatio("#FFFFFF", "#0D1229") > 14);
  assert.ok(getContrastRatio("#111110", "#EEF0FF") > 15);

  const inspired = getInspirationPalettes(0, 8);
  assert.equal(inspired.length, 8);
  assert.equal(inspired[0]!.colors.length, 5);
});

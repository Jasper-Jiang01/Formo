import assert from "node:assert/strict";
import test from "node:test";
import { buildRecipeFile } from "../src/core/recipe.ts";
import {
  clearMediaAssets,
  dehydrateHistoryImages,
  MEDIA_REF_PREFIX,
  rehydrateHistoryImages,
} from "../src/core/mediaAssets.ts";
import {
  buildEmptyScenePrompt,
  compositeProductPixels,
  createMaskVersion,
  DEFAULT_CONTACT_SHADOW,
  erodeOpaqueCoreMask,
  verifyProductPreservation,
} from "../src/core/productComposite.ts";
import type { CanvasNode } from "../src/core/types.ts";

function makeRgba(w: number, h: number, fill: [number, number, number, number]): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = fill[0];
    buf[i * 4 + 1] = fill[1];
    buf[i * 4 + 2] = fill[2];
    buf[i * 4 + 3] = fill[3];
  }
  return buf;
}

function paintRect(
  buf: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  rgba: [number, number, number, number],
) {
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      const p = (y * w + x) * 4;
      buf[p] = rgba[0];
      buf[p + 1] = rgba[1];
      buf[p + 2] = rgba[2];
      buf[p + 3] = rgba[3];
    }
  }
}

test("P0.3 #1: 本机原图合成保留不透明核心区逐像素零误差，且接触阴影不影响商品前景", () => {
  const w = 32;
  const h = 32;
  const bg = makeRgba(w, h, [36, 57, 80, 255]); // ice blue background
  const fg = makeRgba(w, h, [0, 0, 0, 0]);
  // Opaque amber bottle in center (x: 10..21, y: 8..23)
  paintRect(fg, w, 10, 8, 12, 16, [146, 70, 34, 255]);

  const composited = compositeProductPixels(bg, fg, w, h, DEFAULT_CONTACT_SHADOW);
  const report = verifyProductPreservation({
    referenceRgba: fg,
    candidateRgba: composited,
    width: w,
    height: h,
  });

  assert.equal(report.status, "verified");
  assert.equal(report.statusLabel, "原图层已核对");
  assert.equal(report.mismatchedCorePixels, 0);
  assert.equal(report.maxChannelDelta, 0);
  assert.equal(report.outOfBounds, false);
  assert.ok(report.corePixelCount > 0);
  // Background outside bottle remains ice blue (or darkened by contact shadow below bottle)
  assert.equal(composited[0], 36);
  assert.equal(composited[1], 57);
  assert.equal(composited[2], 80);
});

test("P0.3 #2: 核心区出现改字/换标/漂色或商品触边裁切时，硬校验立即报「商品有变化」", () => {
  const w = 32;
  const h = 32;
  const bg = makeRgba(w, h, [240, 220, 200, 255]);
  const fg = makeRgba(w, h, [0, 0, 0, 0]);
  paintRect(fg, w, 10, 8, 12, 16, [146, 70, 34, 255]);

  const composited = compositeProductPixels(bg, fg, w, h, {
    ...DEFAULT_CONTACT_SHADOW,
    enabled: false,
  });

  // Simulate hallucinated white label pixel inside eroded core (15, 15)
  const tampered = new Uint8ClampedArray(composited);
  const p = (15 * w + 15) * 4;
  tampered[p] = 250;
  tampered[p + 1] = 250;
  tampered[p + 2] = 250;

  const changedReport = verifyProductPreservation({
    referenceRgba: fg,
    candidateRgba: tampered,
    width: w,
    height: h,
  });
  assert.equal(changedReport.status, "product_changed");
  assert.equal(changedReport.statusLabel, "商品有变化");
  assert.ok(changedReport.mismatchedCorePixels >= 1);
  assert.ok(changedReport.maxChannelDelta > 1);

  // Simulate product touching top edge (out of bounds clipping)
  const clippedFg = makeRgba(w, h, [0, 0, 0, 0]);
  paintRect(clippedFg, w, 10, 0, 12, 16, [146, 70, 34, 255]);
  const clippedOut = compositeProductPixels(bg, clippedFg, w, h, {
    ...DEFAULT_CONTACT_SHADOW,
    enabled: false,
  });
  const clipReport = verifyProductPreservation({
    referenceRgba: clippedFg,
    candidateRgba: clippedOut,
    width: w,
    height: h,
  });
  assert.equal(clipReport.status, "product_changed");
  assert.equal(clipReport.outOfBounds, true);
});

test("P0.3 #3: 半透明边缘占比高时报「边缘待复核」，核心区面积不足时报「无法验证」", () => {
  const w = 32;
  const h = 32;
  const bg = makeRgba(w, h, [40, 40, 45, 255]);

  // 1. Translucent outer halo around opaque core -> edge_review
  const haloFg = makeRgba(w, h, [0, 0, 0, 0]);
  paintRect(haloFg, w, 6, 6, 20, 20, [146, 70, 34, 140]); // semi-transparent glass halo
  paintRect(haloFg, w, 11, 11, 10, 10, [146, 70, 34, 255]); // solid core
  const haloOut = compositeProductPixels(bg, haloFg, w, h, {
    ...DEFAULT_CONTACT_SHADOW,
    enabled: false,
  });
  const edgeReport = verifyProductPreservation({
    referenceRgba: haloFg,
    candidateRgba: haloOut,
    width: w,
    height: h,
  });
  assert.equal(edgeReport.status, "edge_review");
  assert.equal(edgeReport.statusLabel, "边缘待复核");
  assert.equal(edgeReport.mismatchedCorePixels, 0);

  // 2. Pure semi-transparent veil (no opaque core) -> unverifiable
  const veilFg = makeRgba(w, h, [0, 0, 0, 0]);
  paintRect(veilFg, w, 8, 8, 16, 16, [220, 220, 230, 120]);
  const veilOut = compositeProductPixels(bg, veilFg, w, h, {
    ...DEFAULT_CONTACT_SHADOW,
    enabled: false,
  });
  const unverifiable = verifyProductPreservation({
    referenceRgba: veilFg,
    candidateRgba: veilOut,
    width: w,
    height: h,
  });
  assert.equal(unverifiable.status, "unverifiable");
  assert.equal(unverifiable.statusLabel, "无法验证");

  // Confirm erosion helper shrinks opaque region inward by 2px
  const core = erodeOpaqueCoreMask(haloFg, w, h, 252, 2);
  assert.equal(core[11 * w + 11], 0, "border pixel of opaque box must be eroded out");
  assert.equal(core[15 * w + 15], 1, "interior pixel of opaque box must remain in core");
});

test("P0.3 #4: 空场景提示词禁商品禁字、遮罩不进入公开配方、历史快照自动脱敏压缩", () => {
  const emptyPrompt = buildEmptyScenePrompt("暖调日落石材台面");
  assert.match(emptyPrompt, /EMPTY STUDIO SCENE ONLY/);
  assert.match(emptyPrompt, /ZERO products/);
  assert.match(emptyPrompt, /ZERO text/);

  const bigCutout = `data:image/png;base64,${"A".repeat(5000)}`;
  const version = createMaskVersion(bigCutout, 12345);
  assert.match(version, /^mask-/);

  const assetNode: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 240,
    name: "客户私密新品",
    role: "作为主图",
    image: bigCutout,
    productProtectionMode: "preserve_original",
    productMaskVersion: version,
    productMask: {
      version,
      foregroundCutout: bigCutout,
      confirmed: true,
      method: "ISNet 神经抠图",
    },
  };

  // Public recipe via buildRecipeFile() MUST NOT leak productMask or cutout image
  const recipe = buildRecipeFile("测试配方", [assetNode], []);
  const serialized = JSON.stringify(recipe);
  assert.equal(serialized.includes("foregroundCutout"), false);
  assert.equal(serialized.includes("productMask"), false);
  assert.equal(serialized.includes("AAAA"), false);

  // History dehydration compresses foregroundCutout to media: pointer and restores losslessly
  clearMediaAssets();
  const dehydrated = dehydrateHistoryImages([assetNode]);
  assert.ok(dehydrated[0]!.productMask!.foregroundCutout.startsWith(MEDIA_REF_PREFIX));
  const rehydrated = rehydrateHistoryImages(dehydrated);
  assert.equal(rehydrated[0]!.productMask!.foregroundCutout, bigCutout);
});

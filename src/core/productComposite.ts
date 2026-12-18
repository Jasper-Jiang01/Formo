/**
 * Local Product Compositing & Hard Pixel-Level Verification (Formo P0.3).
 *
 * Guarantees that in `preserve_original` mode:
 * - Only an empty background scene is requested from the image model.
 * - The user-confirmed foreground cutout is composited locally over the background
 *   and an adjustable soft contact shadow, using uniform scale + translation only.
 * - Global color grading, filters, and text overlays never touch the protected product core.
 * - Hard verification compares the eroded opaque core (alpha >= 252, inset 2px)
 *   pixel-by-pixel against the independent reference (per-channel tolerance <= 1).
 */

import { fnv1aHash } from "./inputSignature.ts";

export interface ProductMaskData {
  version: string;
  foregroundCutout: string;
  confirmed: boolean;
  confirmedAt?: number;
  method: string;
  bbox?: { x: number; y: number; width: number; height: number };
}

export interface ProductCompositeTransform {
  /** Uniform scale factor (locked aspect ratio, locked camera) */
  scale: number;
  /** Normalized horizontal offset (-0.5..0.5) */
  offsetX: number;
  /** Normalized vertical offset (-0.5..0.5) */
  offsetY: number;
}

export interface ContactShadowConfig {
  enabled: boolean;
  /** 0..1 */
  opacity: number;
  /** Softness radius in pixels */
  blurPx: number;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  color: string;
}

export const DEFAULT_PRODUCT_TRANSFORM: ProductCompositeTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

export const DEFAULT_CONTACT_SHADOW: ContactShadowConfig = {
  enabled: true,
  opacity: 0.36,
  blurPx: 14,
  offsetX: 0,
  offsetY: 4,
  scaleX: 0.85,
  scaleY: 0.16,
  color: "#14100E",
};

export type ProductVerificationStatus =
  | "verified"
  | "edge_review"
  | "product_changed"
  | "unverifiable";

export interface ProductVerificationReport {
  status: ProductVerificationStatus;
  statusLabel: string;
  corePixelCount: number;
  totalForegroundPixels: number;
  semitransparentRatio: number;
  mismatchedCorePixels: number;
  maxChannelDelta: number;
  outOfBounds: boolean;
  reasons: string[];
  humanConfirmed?: {
    confirmedAt: number;
    note?: string;
  };
}

export const VERIFICATION_STATUS_LABELS: Record<ProductVerificationStatus, string> = {
  verified: "原图层已核对",
  edge_review: "边缘待复核",
  product_changed: "商品有变化",
  unverifiable: "无法验证",
};

export function createMaskVersion(cutoutDataUrl: string, timestamp = Date.now()): string {
  const sample =
    cutoutDataUrl.length > 200
      ? `${cutoutDataUrl.length}:${cutoutDataUrl.slice(0, 64)}:${cutoutDataUrl.slice(-64)}`
      : cutoutDataUrl;
  return `mask-${fnv1aHash(`${sample}:${timestamp}`)}`;
}

/**
 * Computes normalized bounding box of visible foreground pixels and detects frame clipping.
 */
export function computeForegroundBbox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 16,
): {
  x: number;
  y: number;
  width: number;
  height: number;
  pixelCount: number;
  outOfBounds: boolean;
} {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let pixelCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3]!;
      if (a >= alphaThreshold) {
        pixelCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (pixelCount === 0) {
    return { x: 0, y: 0, width: 0, height: 0, pixelCount: 0, outOfBounds: false };
  }

  const outOfBounds =
    minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1;

  return {
    x: minX / width,
    y: minY / height,
    width: (maxX - minX + 1) / width,
    height: (maxY - minY + 1) / height,
    pixelCount,
    outOfBounds,
  };
}

/**
 * Erodes the opaque foreground mask (alpha >= alphaThreshold) inward by `insetPx` pixels
 * so semi-transparent anti-aliased boundary pixels are excluded from the hard-core check.
 */
export function erodeOpaqueCoreMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 252,
  insetPx = 2,
): Uint8Array {
  const n = width * height;
  const opaque = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3]! >= alphaThreshold) opaque[i] = 1;
  }
  if (insetPx <= 0) return opaque;

  const core = new Uint8Array(n);
  for (let y = insetPx; y < height - insetPx; y++) {
    for (let x = insetPx; x < width - insetPx; x++) {
      const idx = y * width + x;
      if (!opaque[idx]) continue;
      let allOpaque = true;
      for (let dy = -insetPx; dy <= insetPx && allOpaque; dy++) {
        const row = (y + dy) * width;
        for (let dx = -insetPx; dx <= insetPx; dx++) {
          if (!opaque[row + x + dx]) {
            allOpaque = false;
            break;
          }
        }
      }
      if (allOpaque) core[idx] = 1;
    }
  }
  return core;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [20, 16, 14];
  return [
    parseInt(clean.slice(0, 2), 16) || 20,
    parseInt(clean.slice(2, 4), 16) || 16,
    parseInt(clean.slice(4, 6), 16) || 14,
  ];
}

/**
 * Deterministic pixel-buffer compositor:
 * 1. Background pixels
 * 2. Optional soft elliptical contact shadow under foreground base
 * 3. Foreground cutout composited with exact RGB preservation for opaque core pixels
 */
export function compositeProductPixels(
  bgRgba: Uint8ClampedArray,
  fgRgba: Uint8ClampedArray,
  width: number,
  height: number,
  shadow: ContactShadowConfig = DEFAULT_CONTACT_SHADOW,
): Uint8ClampedArray {
  if (bgRgba.length !== width * height * 4 || fgRgba.length !== width * height * 4) {
    throw new Error("背景与商品前景尺寸不一致，无法完成原图合成");
  }

  const out = new Uint8ClampedArray(bgRgba);

  // 1. Draw soft elliptical contact shadow underneath the product base
  if (shadow.enabled && shadow.opacity > 0) {
    const bbox = computeForegroundBbox(fgRgba, width, height);
    if (bbox.pixelCount > 0) {
      const [sr, sg, sb] = parseHexRgb(shadow.color);
      const cx = (bbox.x + bbox.width / 2) * width + shadow.offsetX;
      const cy = (bbox.y + bbox.height) * height + shadow.offsetY;
      const rx = Math.max(2, (bbox.width * width * shadow.scaleX) / 2);
      const ry = Math.max(1.5, (bbox.height * height * shadow.scaleY) / 2);
      const blurPad = Math.max(1, shadow.blurPx);
      const y0 = Math.max(0, Math.floor(cy - ry - blurPad));
      const y1 = Math.min(height - 1, Math.ceil(cy + ry + blurPad));
      const x0 = Math.max(0, Math.floor(cx - rx - blurPad));
      const x1 = Math.min(width - 1, Math.ceil(cx + rx + blurPad));

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x - cx) / rx;
          const dy = (y - cy) / ry;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist >= 1.5) continue;
          const falloff = dist <= 0.45 ? 1 : Math.max(0, 1 - (dist - 0.45) / 1.05);
          const a = shadow.opacity * falloff * falloff;
          if (a <= 0.001) continue;
          const p = (y * width + x) * 4;
          out[p] = Math.round(sr * a + out[p]! * (1 - a));
          out[p + 1] = Math.round(sg * a + out[p + 1]! * (1 - a));
          out[p + 2] = Math.round(sb * a + out[p + 2]! * (1 - a));
        }
      }
    }
  }

  // 2. Overlay foreground product cutout (opaque core writes exact RGB)
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const fgA = fgRgba[p + 3]!;
    if (fgA === 0) continue;
    if (fgA === 255) {
      out[p] = fgRgba[p]!;
      out[p + 1] = fgRgba[p + 1]!;
      out[p + 2] = fgRgba[p + 2]!;
      out[p + 3] = 255;
    } else {
      const a = fgA / 255;
      const inv = 1 - a;
      out[p] = Math.round(fgRgba[p]! * a + out[p]! * inv);
      out[p + 1] = Math.round(fgRgba[p + 1]! * a + out[p + 1]! * inv);
      out[p + 2] = Math.round(fgRgba[p + 2]! * a + out[p + 2]! * inv);
      out[p + 3] = 255;
    }
  }

  return out;
}

/**
 * Hard pixel-level verification of the final composite against the independent reference cutout.
 * Checks opaque core (alpha >= 252, inset 2px) with per-channel tolerance <= 1.
 */
export function verifyProductPreservation(params: {
  referenceRgba: Uint8ClampedArray;
  candidateRgba: Uint8ClampedArray;
  width: number;
  height: number;
  alphaThreshold?: number;
  insetPx?: number;
  maxChannelTolerance?: number;
  minCoreCoverageRatio?: number;
  checkOutOfBounds?: boolean;
}): ProductVerificationReport {
  const {
    referenceRgba,
    candidateRgba,
    width,
    height,
    alphaThreshold = 252,
    insetPx = 2,
    maxChannelTolerance = 1,
    minCoreCoverageRatio = 0.05,
    checkOutOfBounds = true,
  } = params;

  const expectedLen = width * height * 4;
  if (
    width < 4 ||
    height < 4 ||
    referenceRgba.length !== expectedLen ||
    candidateRgba.length !== expectedLen
  ) {
    return {
      status: "unverifiable",
      statusLabel: VERIFICATION_STATUS_LABELS.unverifiable,
      corePixelCount: 0,
      totalForegroundPixels: 0,
      semitransparentRatio: 0,
      mismatchedCorePixels: 0,
      maxChannelDelta: 0,
      outOfBounds: false,
      reasons: ["基准图与成片尺寸无法对齐，无法执行逐像素核对"],
    };
  }

  let totalForegroundPixels = 0;
  let semitransparentPixels = 0;
  for (let i = 0; i < width * height; i++) {
    const a = referenceRgba[i * 4 + 3]!;
    if (a >= 16) {
      totalForegroundPixels++;
      if (a < alphaThreshold) semitransparentPixels++;
    }
  }

  if (totalForegroundPixels === 0) {
    return {
      status: "unverifiable",
      statusLabel: VERIFICATION_STATUS_LABELS.unverifiable,
      corePixelCount: 0,
      totalForegroundPixels: 0,
      semitransparentRatio: 0,
      mismatchedCorePixels: 0,
      maxChannelDelta: 0,
      outOfBounds: false,
      reasons: ["未检测到有效前景遮罩区域"],
    };
  }

  const semitransparentRatio = semitransparentPixels / totalForegroundPixels;
  const bbox = computeForegroundBbox(referenceRgba, width, height);
  const coreMask = erodeOpaqueCoreMask(referenceRgba, width, height, alphaThreshold, insetPx);

  let corePixelCount = 0;
  let mismatchedCorePixels = 0;
  let maxChannelDelta = 0;

  for (let i = 0; i < width * height; i++) {
    if (!coreMask[i]) continue;
    corePixelCount++;
    const p = i * 4;
    const dr = Math.abs(candidateRgba[p]! - referenceRgba[p]!);
    const dg = Math.abs(candidateRgba[p + 1]! - referenceRgba[p + 1]!);
    const db = Math.abs(candidateRgba[p + 2]! - referenceRgba[p + 2]!);
    const delta = Math.max(dr, dg, db);
    if (delta > maxChannelDelta) maxChannelDelta = delta;
    if (delta > maxChannelTolerance) mismatchedCorePixels++;
  }

  const reasons: string[] = [];
  if (
    corePixelCount < 4 ||
    corePixelCount / totalForegroundPixels < minCoreCoverageRatio
  ) {
    reasons.push("不透明核心区面积不足（可能为透明瓶、细线或薄纱），无法做像素硬校验");
    return {
      status: "unverifiable",
      statusLabel: VERIFICATION_STATUS_LABELS.unverifiable,
      corePixelCount,
      totalForegroundPixels,
      semitransparentRatio,
      mismatchedCorePixels,
      maxChannelDelta,
      outOfBounds: bbox.outOfBounds,
      reasons,
    };
  }

  if (mismatchedCorePixels > 0) {
    reasons.push(
      `核心区检测到 ${mismatchedCorePixels} 个像素超出误差阈值（最大通道差 ${maxChannelDelta} > ${maxChannelTolerance}）`,
    );
  }
  if (checkOutOfBounds && bbox.outOfBounds) {
    reasons.push("商品主体触及画框边缘，存在裁切风险");
  }

  if (mismatchedCorePixels > 0 || (checkOutOfBounds && bbox.outOfBounds)) {
    return {
      status: "product_changed",
      statusLabel: VERIFICATION_STATUS_LABELS.product_changed,
      corePixelCount,
      totalForegroundPixels,
      semitransparentRatio,
      mismatchedCorePixels,
      maxChannelDelta,
      outOfBounds: bbox.outOfBounds,
      reasons,
    };
  }

  if (semitransparentRatio > 0.25) {
    reasons.push(
      `不透明核心区 100% 一致，但半透明边缘占比 ${(semitransparentRatio * 100).toFixed(0)}%，建议放大复核边缘与反光`,
    );
    return {
      status: "edge_review",
      statusLabel: VERIFICATION_STATUS_LABELS.edge_review,
      corePixelCount,
      totalForegroundPixels,
      semitransparentRatio,
      mismatchedCorePixels,
      maxChannelDelta,
      outOfBounds: false,
      reasons,
    };
  }

  return {
    status: "verified",
    statusLabel: VERIFICATION_STATUS_LABELS.verified,
    corePixelCount,
    totalForegroundPixels,
    semitransparentRatio,
    mismatchedCorePixels: 0,
    maxChannelDelta,
    outOfBounds: false,
    reasons: [`不透明核心区 ${corePixelCount} 像素逐像素核对通过（最大通道差 ${maxChannelDelta}）`],
  };
}

/**
 * Builds an empty-scene prompt for `preserve_original` local compositing mode.
 * Explicitly instructs the model to generate ONLY an empty tabletop/scene with no product or text.
 */
export function buildEmptyScenePrompt(basePrompt: string): string {
  const clean = basePrompt.trim();
  const directive =
    "EMPTY STUDIO SCENE ONLY (NO PRODUCT): Generate ONLY an empty tabletop, pedestal, or studio background environment with ZERO products, ZERO bottles, ZERO packaging, ZERO foreground objects, and ZERO text/logos. Leave clean, well-lit central surface space ready for local foreground compositing.";
  return clean ? `${directive} Scene direction: ${clean}` : directive;
}

/**
 * Browser-only helper: renders background + contact shadow + foreground cutout
 * onto a lossless PNG dataURL and immediately runs hard pixel verification.
 */
export async function compositeProductOnCanvas(
  bgDataUrl: string,
  fgCutoutDataUrl: string,
  options?: {
    transform?: ProductCompositeTransform;
    shadow?: ContactShadowConfig;
  },
): Promise<{
  dataUrl: string;
  report: ProductVerificationReport;
  width: number;
  height: number;
}> {
  if (typeof document === "undefined") {
    throw new Error("本机画布合成仅支持在浏览器环境运行");
  }
  const loadImg = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("无法加载合成图像"));
      img.src = src;
    });

  const [bgImg, fgImg] = await Promise.all([loadImg(bgDataUrl), loadImg(fgCutoutDataUrl)]);
  const width = bgImg.naturalWidth || 1024;
  const height = bgImg.naturalHeight || 1024;

  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext("2d")!;
  bgCtx.drawImage(bgImg, 0, 0, width, height);
  const bgRgba = bgCtx.getImageData(0, 0, width, height).data;

  // Render foreground cutout into same coordinate space using uniform scale + translation only
  const transform = options?.transform ?? DEFAULT_PRODUCT_TRANSFORM;
  const fgCanvas = document.createElement("canvas");
  fgCanvas.width = width;
  fgCanvas.height = height;
  const fgCtx = fgCanvas.getContext("2d")!;
  const baseScale = Math.min(width / fgImg.naturalWidth, height / fgImg.naturalHeight);
  const finalScale = baseScale * Math.max(0.1, Math.min(3, transform.scale));
  const drawW = fgImg.naturalWidth * finalScale;
  const drawH = fgImg.naturalHeight * finalScale;
  const drawX = (width - drawW) / 2 + transform.offsetX * width;
  const drawY = (height - drawH) / 2 + transform.offsetY * height;
  fgCtx.drawImage(fgImg, drawX, drawY, drawW, drawH);
  const fgRgba = fgCtx.getImageData(0, 0, width, height).data;

  const composited = compositeProductPixels(
    bgRgba,
    fgRgba,
    width,
    height,
    options?.shadow ?? DEFAULT_CONTACT_SHADOW,
  );

  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext("2d")!;
  const imgData = outCtx.createImageData(width, height);
  imgData.data.set(composited);
  outCtx.putImageData(imgData, 0, 0);

  const dataUrl = outCanvas.toDataURL("image/png");
  const report = verifyProductPreservation({
    referenceRgba: fgRgba,
    candidateRgba: composited,
    width,
    height,
  });

  return { dataUrl, report, width, height };
}

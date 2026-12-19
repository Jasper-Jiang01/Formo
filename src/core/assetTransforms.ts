export const ASSET_CARD_MIN_WIDTH = 320;
export const ASSET_CARD_MAX_WIDTH = 480;

/**
 * Computes an appropriate canvas card width for a reference (`asset`) node
 * based on the imported image's natural dimensions.
 * - Portrait & square images use the base 320px width so their full height
 *   renders naturally without cropping.
 * - Landscape images widen gently (up to 480px) so wide frames remain legible.
 */
export function computeAssetCardWidth(
  size?: [number, number],
  fallbackWidth = ASSET_CARD_MIN_WIDTH,
): number {
  const base = Math.max(ASSET_CARD_MIN_WIDTH, Math.round(fallbackWidth || ASSET_CARD_MIN_WIDTH));
  if (!size || size[0] <= 0 || size[1] <= 0) {
    return Math.min(ASSET_CARD_MAX_WIDTH, base);
  }
  const aspect = size[0] / size[1];
  if (aspect <= 1) {
    return ASSET_CARD_MIN_WIDTH;
  }
  return Math.min(
    ASSET_CARD_MAX_WIDTH,
    Math.max(ASSET_CARD_MIN_WIDTH, Math.round(ASSET_CARD_MIN_WIDTH * Math.sqrt(aspect))),
  );
}

export interface ImageAdjustments {
  brightness: number; // -50 .. +50
  contrast: number; // -50 .. +50
  saturation: number; // -100 .. +100
  hue: number; // -180 .. +180
  temperature: number; // -50 .. +50
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
};

export type CropRatioOption = "free" | "original" | "1:1" | "4:3" | "3:4" | "16:9";

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface ImageCropState {
  ratio: CropRatioOption;
  rotation: number; // 0 | 90 | 180 | 270
  flipX: boolean;
  /** Optional interactive normalized crop rectangle (0..1 relative to rotated stage) */
  rect?: NormalizedCropRect;
}

export const DEFAULT_CROP_STATE: ImageCropState = {
  ratio: "original",
  rotation: 0,
  flipX: false,
};

export function hasNonDefaultAdjustments(adj: ImageAdjustments): boolean {
  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.saturation !== 0 ||
    adj.hue !== 0 ||
    adj.temperature !== 0
  );
}

export function buildCssFilter(adj: ImageAdjustments): string {
  const b = Math.max(0.2, 1 + adj.brightness / 100);
  const c = Math.max(0.2, 1 + adj.contrast / 100);
  const s = Math.max(0, 1 + adj.saturation / 100);
  // Subtle temperature shift using sepia + hue-rotate
  const tempHue = adj.temperature < 0 ? adj.temperature * 0.35 : adj.temperature * -0.15;
  const sepia = adj.temperature > 0 ? Math.min(0.35, adj.temperature / 140) : 0;
  const parts = [
    `brightness(${b.toFixed(2)})`,
    `contrast(${c.toFixed(2)})`,
    `saturate(${s.toFixed(2)})`,
  ];
  if (adj.hue !== 0 || tempHue !== 0) {
    parts.push(`hue-rotate(${Math.round(adj.hue + tempHue)}deg)`);
  }
  if (sepia > 0.005) {
    parts.push(`sepia(${sepia.toFixed(2)})`);
  }
  return parts.join(" ");
}

export function parseRatioNumber(ratio: CropRatioOption, naturalW: number, naturalH: number): number {
  const orig = naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 1;
  switch (ratio) {
    case "1:1":
      return 1;
    case "4:3":
      return 4 / 3;
    case "3:4":
      return 3 / 4;
    case "16:9":
      return 16 / 9;
    case "free":
    case "original":
    default:
      return orig;
  }
}

export function computeCenteredCropRect(
  naturalW: number,
  naturalH: number,
  ratio: CropRatioOption,
): { sx: number; sy: number; sw: number; sh: number } {
  if (ratio === "original" || ratio === "free") {
    return { sx: 0, sy: 0, sw: naturalW, sh: naturalH };
  }
  const targetRatio = parseRatioNumber(ratio, naturalW, naturalH);
  const currentRatio = naturalW / naturalH;
  if (currentRatio > targetRatio) {
    const sw = Math.round(naturalH * targetRatio);
    return { sx: Math.round((naturalW - sw) / 2), sy: 0, sw, sh: naturalH };
  }
  const sh = Math.round(naturalW / targetRatio);
  return { sx: 0, sy: Math.round((naturalH - sh) / 2), sw: naturalW, sh };
}

export function computeInitialNormalizedCropRect(
  stageW: number,
  stageH: number,
  ratio: CropRatioOption,
): NormalizedCropRect {
  const w = Math.max(1, stageW);
  const h = Math.max(1, stageH);
  if (ratio === "free") {
    return { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
  }
  const px = computeCenteredCropRect(w, h, ratio);
  return {
    x: px.sx / w,
    y: px.sy / h,
    w: px.sw / w,
    h: px.sh / h,
  };
}

export function resolveCropPixelRect(
  stageW: number,
  stageH: number,
  crop: ImageCropState,
): { sx: number; sy: number; sw: number; sh: number } {
  if (!crop.rect) {
    return computeCenteredCropRect(stageW, stageH, crop.ratio);
  }
  const rx = clamp(crop.rect.x, 0, 0.96);
  const ry = clamp(crop.rect.y, 0, 0.96);
  const rw = clamp(crop.rect.w, 0.04, 1 - rx);
  const rh = clamp(crop.rect.h, 0.04, 1 - ry);
  const sx = Math.round(rx * stageW);
  const sy = Math.round(ry * stageH);
  const sw = Math.max(16, Math.min(stageW - sx, Math.round(rw * stageW)));
  const sh = Math.max(16, Math.min(stageH - sy, Math.round(rh * stageH)));
  return { sx, sy, sw, sh };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

export type AutoTuneScene = "low_key" | "high_key" | "balanced";

export interface AutoAdjustResult {
  adjustments: ImageAdjustments;
  scene: AutoTuneScene;
  summary: string;
}

const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

/**
 * Computes scene-aware photographic adjustments from RGBA pixel data.
 * Uses Rec.709 luminance quantiles (P05/P50/P95/P98), mean saturation,
 * and damped highlight/gray-world white balance while protecting locked palettes.
 */
export function computeAutoAdjustmentsFromPixels(
  rgba: Uint8ClampedArray,
  options: { lockTemperature?: boolean } = {},
): AutoAdjustResult {
  const hist = new Uint32Array(256);
  let count = 0;
  let satSum = 0;
  let rSum = 0;
  let bSum = 0;
  let neutralCount = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a < 16) continue;
    const r = rgba[i]! / 255;
    const g = rgba[i + 1]! / 255;
    const b = rgba[i + 2]! / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const bin = Math.min(255, Math.max(0, Math.round(lum * 255)));
    hist[bin]! += 1;
    count += 1;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max > 0.001 ? (max - min) / max : 0;
    satSum += sat;

    // Sample mid-to-bright reasonably neutral pixels for gentle white balance
    if (lum >= 0.18 && lum <= 0.92 && sat <= 0.45) {
      rSum += r;
      bSum += b;
      neutralCount += 1;
    }
  }

  if (count === 0) {
    return { adjustments: { ...DEFAULT_ADJUSTMENTS }, scene: "balanced", summary: "保持原图" };
  }

  const quantile = (q: number): number => {
    const target = q * count;
    let acc = 0;
    for (let bin = 0; bin < 256; bin += 1) {
      acc += hist[bin]!;
      if (acc >= target) return bin / 255;
    }
    return 1;
  };

  const p05 = quantile(0.05);
  const p50 = quantile(0.5);
  const p95 = quantile(0.95);
  const p98 = quantile(0.98);
  const span = Math.max(0.05, p95 - p05);
  const meanSat = satSum / count;

  const scene: AutoTuneScene =
    p50 < 0.34 && p95 < 0.82
      ? "low_key"
      : p50 > 0.66 && p05 > 0.16
        ? "high_key"
        : "balanced";

  // 1. Scene-preserving brightness with highlight headroom protection
  const targetMid = scene === "low_key" ? 0.34 : scene === "high_key" ? 0.68 : 0.51;
  let brightness = Math.round((targetMid - p50) * 52);
  if (p98 > 0.95 && brightness > 0) {
    brightness = Math.round(brightness * 0.45);
  }
  brightness = Math.round(clamp(brightness, -16, 20));

  // 2. Dynamic-range dehaze & micro-contrast
  const targetSpan = scene === "low_key" ? 0.66 : 0.78;
  let contrast = Math.round((targetSpan - span) * 44);
  if (span < 0.62) contrast = Math.max(contrast, 8);
  contrast = Math.round(clamp(contrast, -8, 24));

  // 3. Natural vibrance-oriented saturation target
  const targetSat = 0.42;
  let saturation = 0;
  if (meanSat < 0.34) {
    saturation = Math.round((targetSat - meanSat) * 58);
  } else if (meanSat > 0.62) {
    saturation = Math.round((0.56 - meanSat) * 42);
  }
  saturation = Math.round(clamp(saturation, -14, 20));

  // 4. Gentle white balance (strictly locked when upstream palette dictates color temperature)
  let temperature = 0;
  if (!options.lockTemperature && neutralCount >= Math.max(24, count * 0.08)) {
    const avgR = rSum / neutralCount;
    const avgB = bSum / neutralCount;
    const cast = avgR - avgB; // >0 means warm cast, <0 means cool cast
    if (Math.abs(cast) > 0.045) {
      temperature = Math.round(clamp(-cast * 42, -12, 12));
    }
  }

  // Ensure clicking Smart Optimize always yields a gentle polish if image is nearly neutral
  if (brightness === 0 && contrast === 0 && saturation === 0 && temperature === 0) {
    contrast = 6;
    saturation = 5;
  }

  const tags: string[] = [];
  if (scene === "low_key") tags.push("暗调增透");
  else if (scene === "high_key") tags.push("清透提层");
  else if (contrast >= 10) tags.push("去灰提立体");
  else tags.push("均衡通透");
  if (saturation >= 8) tags.push("自然提鲜");
  if (options.lockTemperature) tags.push("已保护色板色温");

  return {
    adjustments: {
      brightness,
      contrast,
      saturation,
      hue: 0,
      temperature,
    },
    scene,
    summary: tags.join(" · "),
  };
}

/**
 * Photographic in-place RGBA pixel processor:
 * - Filmic highlight-rolloff exposure (lifts shadows/mids without blowing out highlights)
 * - Smooth S-curve contrast (avoids crushed blacks / clipped whites)
 * - Vibrance-weighted saturation (boosts dull areas without oversaturating vivid hues)
 * - Luminance-preserving warm/cool temperature shift
 */
export function applyPhotographicToneToPixels(
  rgba: Uint8ClampedArray,
  adj: ImageAdjustments,
): void {
  if (!hasNonDefaultAdjustments(adj)) return;

  const bNorm = clamp(adj.brightness, -50, 50) / 100; // -0.5 .. 0.5
  const cNorm = clamp(adj.contrast, -50, 50) / 100; // -0.5 .. 0.5
  const sNorm = clamp(adj.saturation, -100, 100) / 100; // -1 .. 1
  const tNorm = clamp(adj.temperature, -50, 50) / 100; // -0.5 .. 0.5
  const hDeg = adj.hue || 0;

  // Build 256-entry photographic tone LUT (highlight roll-off + S-curve contrast)
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let v = i / 255;
    // Highlight-protected exposure curve
    if (bNorm > 0) {
      v = v + bNorm * 0.92 * (1 - v) * (0.28 + 0.72 * Math.sqrt(v));
    } else if (bNorm < 0) {
      v = v * (1 + bNorm * 0.85);
    }
    // Smooth S-curve contrast around mid-gray
    if (cNorm !== 0) {
      const sCurve = v * v * (3 - 2 * v);
      const strength = cNorm * 1.15;
      v = v + (sCurve - v) * strength;
    }
    lut[i] = clamp(v, 0, 1);
  }

  // Luminance-preserving temperature multipliers
  const rTemp = 1 + tNorm * 0.24;
  const gTemp = 1 + tNorm * 0.03;
  const bTemp = 1 - tNorm * 0.24;

  // Optional hue rotation matrix coefficients
  const cosH = hDeg !== 0 ? Math.cos((hDeg * Math.PI) / 180) : 1;
  const sinH = hDeg !== 0 ? Math.sin((hDeg * Math.PI) / 180) : 0;

  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! === 0) continue;

    // 1. Tone LUT (filmic exposure + S-curve)
    let r = lut[rgba[i]!]!;
    let g = lut[rgba[i + 1]!]!;
    let b = lut[rgba[i + 2]!]!;

    // 2. Temperature shift
    if (tNorm !== 0) {
      const lumBefore = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r *= rTemp;
      g *= gTemp;
      b *= bTemp;
      const lumAfter = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lumAfter > 0.0001) {
        const gain = lumBefore / lumAfter;
        r *= gain;
        g *= gain;
        b *= gain;
      }
    }

    // 3. Vibrance-weighted saturation (protects already vivid colors on boost)
    if (sNorm !== 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const curSat = maxC > 0.001 ? (maxC - minC) / maxC : 0;
      const effectiveSat = sNorm > 0 ? sNorm * (1 - curSat * 0.62) : sNorm;
      const factor = Math.max(0, 1 + effectiveSat);
      r = lum + (r - lum) * factor;
      g = lum + (g - lum) * factor;
      b = lum + (b - lum) * factor;
    }

    // 4. Optional hue rotation
    if (hDeg !== 0) {
      const r0 = r;
      const g0 = g;
      const b0 = b;
      r =
        r0 * (0.213 + cosH * 0.787 - sinH * 0.213) +
        g0 * (0.715 - cosH * 0.715 - sinH * 0.715) +
        b0 * (0.072 - cosH * 0.072 + sinH * 0.928);
      g =
        r0 * (0.213 - cosH * 0.213 + sinH * 0.143) +
        g0 * (0.715 + cosH * 0.285 + sinH * 0.14) +
        b0 * (0.072 - cosH * 0.072 - sinH * 0.283);
      b =
        r0 * (0.213 - cosH * 0.213 - sinH * 0.787) +
        g0 * (0.715 - cosH * 0.715 + sinH * 0.715) +
        b0 * (0.072 + cosH * 0.928 + sinH * 0.072);
    }

    rgba[i] = Math.round(clamp(r, 0, 1) * 255);
    rgba[i + 1] = Math.round(clamp(g, 0, 1) * 255);
    rgba[i + 2] = Math.round(clamp(b, 0, 1) * 255);
  }
}

export async function analyzeAutoAdjustments(
  src: string,
  options: { lockTemperature?: boolean } = {},
): Promise<AutoAdjustResult> {
  const img = await loadHtmlImage(src);
  const nw = img.naturalWidth || 256;
  const nh = img.naturalHeight || 256;
  const scale = Math.min(1, 128 / Math.max(nw, nh));
  const w = Math.max(16, Math.round(nw * scale));
  const h = Math.max(16, Math.round(nh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 不可用");
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return computeAutoAdjustmentsFromPixels(imageData.data, options);
}

export async function renderAdjustedImage(
  src: string,
  adj: ImageAdjustments,
): Promise<string> {
  const img = await loadHtmlImage(src);
  const w = Math.min(1200, img.naturalWidth || 800);
  const h = Math.round((w / (img.naturalWidth || 800)) * (img.naturalHeight || 800));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 不可用");
  ctx.drawImage(img, 0, 0, w, h);
  if (hasNonDefaultAdjustments(adj)) {
    const imageData = ctx.getImageData(0, 0, w, h);
    applyPhotographicToneToPixels(imageData.data, adj);
    ctx.putImageData(imageData, 0, 0);
  }
  return canvas.toDataURL("image/png");
}

export async function renderCroppedImage(
  src: string,
  crop: ImageCropState,
): Promise<{ dataUrl: string; ratioLabel: string }> {
  const img = await loadHtmlImage(src);
  const nw = img.naturalWidth || 800;
  const nh = img.naturalHeight || 800;
  const rotated = crop.rotation === 90 || crop.rotation === 270;

  // Step 1: apply rotation & flip to intermediate canvas
  const step1 = document.createElement("canvas");
  step1.width = rotated ? nh : nw;
  step1.height = rotated ? nw : nh;
  const ctx1 = step1.getContext("2d");
  if (!ctx1) throw new Error("Canvas 不可用");
  ctx1.translate(step1.width / 2, step1.height / 2);
  ctx1.rotate((crop.rotation * Math.PI) / 180);
  if (crop.flipX) ctx1.scale(-1, 1);
  ctx1.drawImage(img, -nw / 2, -nh / 2, nw, nh);

  // Step 2: crop to interactive rect or centered target aspect ratio
  const rect = resolveCropPixelRect(step1.width, step1.height, crop);
  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(rect.sw, rect.sh));
  const outW = Math.max(1, Math.round(rect.sw * scale));
  const outH = Math.max(1, Math.round(rect.sh * scale));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx2 = out.getContext("2d");
  if (!ctx2) throw new Error("Canvas 不可用");
  ctx2.drawImage(step1, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outW, outH);

  const ratioLabel =
    crop.ratio === "original" || crop.ratio === "free"
      ? outW > outH * 1.2
        ? "16:9"
        : outH > outW * 1.15
          ? "3:4"
          : "1:1"
      : crop.ratio;

  return { dataUrl: out.toDataURL("image/png"), ratioLabel };
}

export async function sampleImagePixelHex(
  src: string,
  normX: number,
  normY: number,
): Promise<string | null> {
  try {
    const img = await loadHtmlImage(src);
    const canvas = document.createElement("canvas");
    const w = Math.min(480, img.naturalWidth || 480);
    const h = Math.max(1, Math.round((w / (img.naturalWidth || 480)) * (img.naturalHeight || 480)));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const px = Math.max(0, Math.min(w - 1, Math.round(normX * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.round(normY * (h - 1))));
    const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
    const toHex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
    return `#${toHex(r!)}${toHex(g!)}${toHex(b!)}`;
  } catch {
    return null;
  }
}

export function formatBorrowCtaLabel(dims: string[], role?: string): string {
  if (role === "作为主图") return "作为主图，连接探索";
  if (role === "Logo") return "作为 Logo，连接探索";
  if (dims.length === 0) return "连接探索";
  const map: Record<string, string> = {
    palette: "配色",
    composition: "构图",
    texture: "质感",
    mood: "氛围",
  };
  const labels = dims.map((d) => map[d] || d);
  if (labels.length === 1) return `仅借${labels[0]}，连接探索`;
  if (labels.length === 2) return `借${labels[0]}与${labels[1]}，连接探索`;
  return `借 ${labels.length} 项特征，连接探索`;
}

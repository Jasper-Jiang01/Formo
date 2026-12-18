import { ssim } from "ssim.js";
import { converter, parse } from "culori";
import { raster, loadBitmap } from "./pixelEdit.ts";

const toOklab = converter("oklab");

export type QualityReport = {
  ocr: "checked" | "unavailable";
  added: number;
  warnings: string[];
  subjectChange?: number;
  backgroundChange?: number;
  structureSimilarity?: number;
  paletteMatch?: number;
};
function thumbnail(image: HTMLImageElement, edge: number) {
  const factor = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
  return raster(
    image,
    Math.max(1, Math.round(image.naturalWidth * factor)),
    Math.max(1, Math.round(image.naturalHeight * factor)),
  );
}
async function vision(canvas: HTMLCanvasElement, action: "ocr" | "mask", signal?: AbortSignal) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname))
    throw new Error("需使用本机识别服务");
  const body = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("无法读取缩略图"))), "image/png"),
  );
  const timeout = AbortSignal.timeout(action === "mask" ? 8500 : 6000);
  const res = await fetch("/api/vision/" + action, {
    method: "POST",
    body,
    redirect: "error",
    credentials: "omit",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error("本机识别暂不可用");
  return res.json() as Promise<{ lines?: string[]; mask?: string }>;
}

// Find edge-connected background. Quantized edge samples model uneven light;
// disconnected foreground areas with similar colors are left alone.
export function borderMask(p: Uint8ClampedArray, w: number, h: number, tolerance = 42) {
  if (w * h * 4 !== p.length || w < 2 || h < 2) throw new Error("图像太小，无法识别主体");
  const n = w * h,
    groups = new Map<number, number[]>(),
    edge: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i >= w && i < n - w && i % w !== 0 && i % w !== w - 1) continue;
    edge.push(i);
    const j = i * 4,
      key = p[j + 3]! < 32 ? -1 : ((p[j]! >> 5) << 6) + ((p[j + 1]! >> 5) << 3) + (p[j + 2]! >> 5);
    const bin = groups.get(key) ?? [0, 0, 0, 0];
    bin[0]!++;
    for (let c = 0; c < 3; c++) bin[c + 1]! += p[j + c]!;
    groups.set(key, bin);
  }
  const colors = [...groups.entries()]
    .filter(([key, v]) => key >= 0 && v[0]! >= edge.length * 0.03)
    .sort((a, b) => b[1][0]! - a[1][0]!)
    .slice(0, 6)
    .map(([, v]) => v.slice(1).map((ch) => ch / v[0]!));
  const transparent = (groups.get(-1)?.[0] ?? 0) > edge.length * 0.6;
  const visited = new Uint8Array(n),
    queue = new Int32Array(n),
    alpha = new Uint8ClampedArray(n).fill(255);
  let end = 0;
  function check(i: number) {
    if (visited[i]) return;
    visited[i] = 1;
    const j = i * 4;
    if (
      p[j + 3]! < 32 ||
      (!transparent &&
        colors.some(
          (rgb) =>
            (rgb[0]! - p[j]!) ** 2 + (rgb[1]! - p[j + 1]!) ** 2 + (rgb[2]! - p[j + 2]!) ** 2 <=
            3 * tolerance * tolerance,
        ))
    ) {
      alpha[i] = 0;
      queue[end++] = i;
    }
  }
  edge.forEach(check);
  for (let k = 0; k < end; k++) {
    const i = queue[k]!;
    if (i >= w) check(i - w);
    if (i < n - w) check(i + w);
    if (i % w !== 0) check(i - 1);
    if (i % w !== w - 1) check(i + 1);
  }
  for (let i = 0; i < n; i++) if (!p[4 * i + 3]) alpha[i] = 0;
  const area = alpha.reduce((a, b) => a + Number(!!b), 0) / n;
  if (area < 0.002 || area > 0.98) throw new Error("没有可靠的前景边界，请手涂选区");
  return alpha;
}
export async function subjectMask(
  image: HTMLImageElement,
  background: boolean,
  signal: AbortSignal,
  tolerance = 42,
) {
  const small = thumbnail(image, 900),
    { width: w, height: h } = small.canvas;
  let alpha: Uint8ClampedArray,
    method = "主体识别";
  try {
    const result = await vision(small.canvas, "mask", signal);
    if (!result.mask) throw new Error("没有识别到主体");
    const mask = await loadBitmap("data:image/png;base64," + result.mask);
    const pixels = raster(mask, w, h).getImageData(0, 0, w, h).data;
    alpha = Uint8ClampedArray.from({ length: w * h }, (_, i) => pixels[i * 4]!);
    if (!alpha.some((v) => v > 127) || !alpha.some((v) => v < 128)) throw new Error("缺少有效选区");
  } catch {
    signal.throwIfAborted();
    alpha = borderMask(small.getImageData(0, 0, w, h).data, w, h, tolerance);
    method = "边缘估算";
  }
  const buffer = small.createImageData(w, h);
  alpha.forEach((a, i) => {
    const j = i * 4;
    buffer.data[j] = 64;
    buffer.data[j + 1] = 188;
    buffer.data[j + 2] = 232;
    buffer.data[j + 3] = background ? 255 - a : a;
  });
  small.putImageData(buffer, 0, 0);
  return { canvas: small.canvas, method };
}
export function addedText(old: string[], next: string[]) {
  const norm = (text: string) =>
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  const known = old.map(norm);
  return next.map(norm).filter((line) => line.length > 0 && !known.includes(line));
}
const scans = new WeakMap<AbortSignal, Map<string, Promise<string[]>>>();
function scan(url: string, img: HTMLImageElement, signal: AbortSignal) {
  const jobs = scans.get(signal) ?? new Map<string, Promise<string[]>>();
  scans.set(signal, jobs);
  if (!jobs.has(url)) {
    const scaled = thumbnail(img, 960);
    scaled.globalCompositeOperation = "destination-over";
    scaled.fillStyle = "white";
    scaled.fillRect(0, 0, scaled.canvas.width, scaled.canvas.height);
    jobs.set(
      url,
      vision(scaled.canvas, "ocr", signal).then((result) => {
        if (!Array.isArray(result.lines)) throw new Error("文字检测不可用");
        return result.lines;
      }),
    );
  }
  return jobs.get(url)!;
}
export function changeMetrics(
  source: Uint8ClampedArray,
  result: Uint8ClampedArray,
  mask: Uint8ClampedArray,
) {
  let fg = 0,
    bg = 0,
    changedFg = 0,
    changedBg = 0;
  for (let i = 0; i < mask.length; i++) {
    const k = i * 4;
    const diff =
      Math.max(...[0, 1, 2, 3].map((c) => Math.abs(source[k + c]! - result[k + c]!))) > 40;
    if (mask[i]! > 192) {
      fg++;
      if (diff) changedFg++;
    } else if (mask[i]! < 64) {
      bg++;
      if (diff) changedBg++;
    }
  }
  return {
    subjectChange: fg ? Math.round((changedFg * 100) / fg) : undefined,
    backgroundChange: bg ? Math.round((changedBg * 100) / bg) : undefined,
  };
}
// Fully transparent output has no usable subject. Warn about flat colors but
// keep them available for intentionally minimal graphics.
export function flatness(sample: Uint8ClampedArray) {
  let visible = false,
    flat = true;
  for (let i = 0; i < sample.length; i += 4) {
    if (sample[i + 3]) visible = true;
    for (let ch = 0; ch < 4; ch++) if (Math.abs(sample[i + ch]! - sample[ch]!) > 4) flat = false;
    if (visible && !flat) return "detail";
  }
  return visible ? "flat" : "empty";
}
export function meanPixelDelta(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / (len * 255);
}

export function computeStructureSimilarity(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  if (a.length !== width * height * 4 || b.length !== width * height * 4 || width < 8 || height < 8)
    return 1;
  const { mssim } = ssim({ data: a, width, height }, { data: b, width, height });
  return Number.isFinite(mssim) ? Math.max(0, Math.min(1, mssim)) : 1;
}

export function paletteAdherenceScore(
  sample: Uint8ClampedArray,
  targetColors: string[],
): { score: number; meanDistance: number } {
  const targets = targetColors
    .map((hex) => {
      const parsed = parse(hex);
      return parsed ? toOklab(parsed) : undefined;
    })
    .filter((c): c is { mode: "oklab"; l: number; a: number; b: number } =>
      Boolean(c && Number.isFinite(c.l) && Number.isFinite(c.a) && Number.isFinite(c.b)),
    );
  if (!targets.length || sample.length < 4) return { score: 100, meanDistance: 0 };

  let total = 0;
  let matched = 0;
  let distSum = 0;
  // Step by 4 pixels (16 bytes) for <3ms evaluation on 128x128 thumbnails.
  for (let i = 0; i < sample.length; i += 16) {
    if (sample[i + 3]! < 128) continue;
    const lab = toOklab({
      mode: "rgb",
      r: sample[i]! / 255,
      g: sample[i + 1]! / 255,
      b: sample[i + 2]! / 255,
    });
    if (!lab) continue;
    let best = Infinity;
    for (const t of targets) {
      const d = Math.hypot(lab.l - t.l, lab.a - t.a, lab.b - t.b);
      if (d < best) best = d;
    }
    total += 1;
    distSum += best;
    if (best <= 0.19) matched += 1;
  }
  if (!total) return { score: 100, meanDistance: 0 };
  return {
    score: Math.round((matched / total) * 100),
    meanDistance: Number((distSum / total).toFixed(3)),
  };
}

/**
 * Detects near-flat solid/gray placeholder images by measuring RGB luminance standard deviation.
 */
export function isLowVariancePlaceholder(pixels: Uint8ClampedArray): boolean {
  const n = Math.floor(pixels.length / 4);
  if (n < 16) return true;
  let sum = 0;
  let sumSq = 0;
  let opaque = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 16) continue;
    const lum = 0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]!;
    sum += lum;
    sumSq += lum * lum;
    opaque++;
  }
  if (opaque < n * 0.05) return true;
  const mean = sum / opaque;
  const variance = Math.max(0, sumSq / opaque - mean * mean);
  return Math.sqrt(variance) < 5.5;
}

export async function checkQuality(
  output: string,
  source: string | undefined,
  signal: AbortSignal,
  options?: {
    skipOcr?: boolean;
    isPage?: boolean;
    isModel3dSource?: boolean;
    scope?: string;
    styleImages?: string[];
    targetPalette?: string[];
  },
): Promise<QualityReport> {
  const report: QualityReport = { ocr: "unavailable", added: 0, warnings: [] };
  const [image, original] = await Promise.all([
    loadBitmap(output),
    source ? loadBitmap(source) : undefined,
  ]);
  signal.throwIfAborted();
  if (Math.min(image.naturalWidth, image.naturalHeight) < 256)
    report.warnings.push("短边小于 256 像素");
  const sample = (img: HTMLImageElement) => raster(img, 128, 128).getImageData(0, 0, 128, 128).data;
  const after = sample(image);
  const density = flatness(after);
  if (density === "empty") throw new Error("图片完全透明，未生成可用画面");
  if (density === "flat" || isLowVariancePlaceholder(after)) {
    report.warnings.push("疑似空图或单色占位图，请点击重试");
  }
  if (options?.targetPalette?.length) {
    const { score } = paletteAdherenceScore(after, options.targetPalette);
    report.paletteMatch = score;
    if (score < 35) {
      report.warnings.push(`成图色系与目标色板偏差较大（匹配度 ${score}%），建议点击重试`);
    }
  }
  if (original) {
    const before = sample(original);
    const origDelta = meanPixelDelta(before, after);
    const origSsim = computeStructureSimilarity(before, after, 128, 128);
    report.structureSimilarity = Math.round(origSsim * 100);
    if (options?.isModel3dSource) {
      if (before.every((v, i) => after[i] === v)) {
        report.warnings.push("与原白模几乎相同，未完成材质渲染，建议点击重试");
      } else if (origSsim > 0.9 && origDelta < 0.06) {
        report.warnings.push("疑似仍保留灰白模外观，未完成材质渲染，建议点击重试");
      }
    } else {
      try {
        const metrics = changeMetrics(before, after, borderMask(before, 128, 128));
        Object.assign(report, metrics);
        if ((metrics.subjectChange ?? 0) > 78 && options?.scope !== "subject")
          report.warnings.push("主体变化较大");
        if ((metrics.backgroundChange ?? 0) > 65 && options?.scope !== "background")
          report.warnings.push("背景变化较大");
      } catch {
        report.warnings.push("无法可靠区分前景与背景");
      }
      if (origSsim < 0.35 && options?.scope !== "background") {
        report.warnings.push(
          options?.isPage
            ? "原页面结构偏移较大，建议检查排版保留度"
            : "画面结构与原图差异较大，建议核对主体保留度",
        );
      }
      if (before.every((v, i) => after[i] === v)) {
        report.warnings.push("与原图几乎相同");
      } else if (origSsim > 0.985 && origDelta < 0.015) {
        report.warnings.push("整体变化极小，风格迁移偏弱");
      }
    }
    if (options?.styleImages?.length) {
      for (const styleSrc of options.styleImages.slice(0, 3)) {
        try {
          const styleImg = await loadBitmap(styleSrc);
          signal.throwIfAborted();
          const styleSample = sample(styleImg);
          const styleDelta = meanPixelDelta(styleSample, after);
          const styleSsim = computeStructureSimilarity(styleSample, after, 128, 128);
          if (
            (styleSsim > 0.72 && origSsim < styleSsim - 0.18) ||
            (styleDelta < 0.08 && origDelta > styleDelta * 2)
          ) {
            report.warnings.push(
              options?.isPage
                ? "疑似直接复制了情绪板内容，请检查原页面结构"
                : "疑似带入了情绪板原图元素，建议取消情绪板的「构图」勾选后重试",
            );
            break;
          }
        } catch {
          signal.throwIfAborted();
        }
      }
    }
  }
  if (options?.skipOcr) return report;
  if (typeof location !== "undefined" && !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) {
    return report;
  }
  try {
    const [prev, next] = await Promise.all([
      original && source ? scan(source, original, signal) : [],
      scan(output, image, signal),
    ]);
    report.added = addedText(prev, next).length;
    report.ocr = "checked";
    if (report.added) report.warnings.push("疑似新增文字 " + report.added + " 处");
  } catch {
    signal.throwIfAborted();
    report.warnings.push("文字检测不可用，请人工检查");
  }
  return report;
}

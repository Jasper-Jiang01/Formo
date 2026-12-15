import { raster, loadBitmap } from "./pixelEdit.ts";

export type QualityReport = {
  ocr: "checked" | "unavailable";
  added: number;
  warnings: string[];
  subjectChange?: number;
  backgroundChange?: number;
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
  const timeout = AbortSignal.timeout(action === "mask" ? 8500 : 40000);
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
    const scaled = thumbnail(img, 1400);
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
export async function checkQuality(
  output: string,
  source: string | undefined,
  signal: AbortSignal,
  options?: { skipOcr?: boolean },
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
  if (density === "flat") report.warnings.push("画面接近纯色，请检查主体");
  if (original) {
    const before = sample(original);
    try {
      const metrics = changeMetrics(before, after, borderMask(before, 128, 128));
      Object.assign(report, metrics);
      if ((metrics.subjectChange ?? 0) > 78) report.warnings.push("主体变化较大");
      if ((metrics.backgroundChange ?? 0) > 65) report.warnings.push("背景变化较大");
    } catch {
      report.warnings.push("无法可靠区分前景与背景");
    }
    if (before.every((v, i) => after[i] === v)) report.warnings.push("与原图几乎相同");
  }
  if (options?.skipOcr) return report;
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

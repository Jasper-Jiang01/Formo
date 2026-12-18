import { analyzeImageCompositionFromRgba, type QuietZone } from "./smartLayout.ts";
import type { ImageCropStrategy } from "./posterSvg.ts";

export interface AnalyzedImage {
  dataUrl: string;
  name: string;
  width: number;
  height: number;
  colors: string[];
  lockColor: string;
  paletteName: string;
  ratio: string;
  layouts: string[];
  moodTags: string[];
  smartCrop?: ImageCropStrategy;
  quietZone?: QuietZone;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取图片文件"));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("读取失败"));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

/**
 * 轻量级纯前端取色：直接从图片 URL / dataUrl 采样 88x88 缩略像素并通过 OKLab 提取真实 5 色板，
 * 不重编码大图 PNG，适合为模板图或历史未分析节点自动补全真实色板。
 */
export async function extractColorsFromImage(
  src: string,
  count = 5,
): Promise<{ colors: string[]; lockColor: string; width: number; height: number }> {
  const [img, { quantizeRgbaToSwatches }] = await Promise.all([
    loadImage(src),
    import("../features/exploration/imagePalette.ts"),
  ]);
  const sample = document.createElement("canvas");
  sample.width = 88;
  sample.height = 88;
  const sctx = sample.getContext("2d")!;
  sctx.drawImage(img, 0, 0, 88, 88);
  const rgba = sctx.getImageData(0, 0, 88, 88).data;
  const swatches = quantizeRgbaToSwatches(rgba, count);
  const colors = swatches.map((sw) => sw.hex);
  const lockColor = colors[Math.min(2, colors.length - 1)] || colors[0] || "#8C5A3C";
  return {
    colors,
    lockColor,
    width: img.naturalWidth || 800,
    height: img.naturalHeight || 800,
  };
}

/**
 * 纯前端零成本图片解析：
 * 1. 缩放并转为标准 PNG dataURL（确保后续导出 PNG/SVG 时无跨域污染）
 * 2. 调用核心 OKLab 量化器提取 5 色阶与主色
 * 3. 分析明暗、对比度、冷暖与宽高比，输出构图与情绪标签
 */
export async function analyzeImageSource(
  source: File | string,
  fallbackName = "参考图.png",
): Promise<AnalyzedImage> {
  const rawUrl = typeof source === "string" ? source : await fileToDataUrl(source);
  const name = typeof source === "string" ? fallbackName : source.name;
  const [img, { quantizeRgbaToSwatches }] = await Promise.all([
    loadImage(rawUrl), import("../features/exploration/imagePalette.ts"),
  ]);

  // Keep editing detail and alpha. Only the palette sampler needs a thumbnail.
  const maxEdge = 4096;
  const s = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 800) * s));
  const h = Math.max(1, Math.round((img.naturalHeight || 800) * s));

  const mainCanvas = document.createElement("canvas");
  mainCanvas.width = w;
  mainCanvas.height = h;
  const mctx = mainCanvas.getContext("2d")!;
  mctx.drawImage(img, 0, 0, w, h);
  const dataUrl = mainCanvas.toDataURL("image/png");
  if (!dataUrl.startsWith("data:image/png;")) throw new Error("图片解码异常，请缩小后重试");

  // Sample 88x88 for OKLab quantization
  const sample = document.createElement("canvas");
  sample.width = 88;
  sample.height = 88;
  const sctx = sample.getContext("2d")!;
  sctx.drawImage(mainCanvas, 0, 0, 88, 88);
  const rgba = sctx.getImageData(0, 0, 88, 88).data;

  let colors: string[];
  try {
    colors = quantizeRgbaToSwatches(rgba, 5).map((sw) => sw.hex);
  } catch {
    colors = ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"];
  }

  const rgb = colors.map(
    (hex) =>
      [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
      ] as const,
  );

  const lums = rgb.map(([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255);
  const sats = rgb.map(([r, g, b]) => {
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    return mx ? (mx - mn) / mx : 0;
  });

  const avgLum = lums.reduce((a, b) => a + b, 0) / Math.max(1, lums.length);
  const avgSat = sats.reduce((a, b) => a + b, 0) / Math.max(1, sats.length);
  const contrast = Math.max(...lums) - Math.min(...lums);
  const warmCount = rgb.filter(([r, , b]) => r > b + 18).length;
  const coolCount = rgb.filter(([r, , b]) => b > r + 18).length;

  let bestIdx = Math.min(2, colors.length - 1);
  let bestScore = -1;
  sats.forEach((sat, i) => {
    const lum = lums[i] ?? 0.5;
    const score = sat * (lum > 0.18 && lum < 0.88 ? 1.35 : 0.7);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  });

  const paletteName =
    avgLum < 0.36
      ? coolCount >= warmCount
        ? "深邃夜色"
        : "暗调暖光"
      : avgSat > 0.42
        ? warmCount >= coolCount
          ? "炽热撞色"
          : "霓虹冷调"
        : "柔和克制";

  const smart = analyzeImageCompositionFromRgba(rgba, 88, 88);
  const ar = w / h;
  const ratio = ar > 1.25 ? "16:9" : ar > 0.88 ? "1:1" : ar < 0.65 ? "9:16" : "3:4";
  const layoutNameMap = {
    hero: "大图沉浸",
    split: "杂志分栏",
    ticket: "票面分区",
    grid: "模块网格",
  } as const;
  const smartFirst = layoutNameMap[smart.recommendedLayout];
  const baseLayouts =
    ar > 1.2
      ? ["杂志分栏", "大图沉浸"]
      : contrast > 0.48
        ? ["大图沉浸", "票面分区"]
        : ["票面分区", "模块网格"];
  const layouts = [smartFirst, ...baseLayouts.filter((l) => l !== smartFirst)];

  const moodTags = [
    avgLum < 0.38 ? "暗调氛围" : avgLum > 0.68 ? "明亮通透" : "中性平衡",
    contrast > 0.48 ? "高对比光影" : "柔和过渡",
    coolCount > warmCount ? "冷调情绪" : warmCount > coolCount ? "暖色质感" : "极简留白",
  ];

  return {
    dataUrl,
    name,
    width: w,
    height: h,
    colors,
    lockColor: colors[bestIdx] || colors[0] || "#7c62ff",
    paletteName,
    ratio,
    layouts,
    moodTags,
    smartCrop: smart.recommendedCrop,
    quietZone: smart.quietZone,
  };
}

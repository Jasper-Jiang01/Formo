import { getStroke } from "perfect-freehand";
import { requestedColor, protectedIn, splitActions } from "./imageTask.ts";

export interface Adjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  tint?: string;
  strength: number;
}
export function suggestedAdjustments(text: string): Adjustments {
  const clauses = splitActions(text);
  function delta(key: RegExp, step: number, up?: RegExp, down?: RegExp) {
    if (clauses.some((c) => protectedIn(c, key) || (/不要|别|不用/.test(c) && key.test(c))))
      return 0;
    for (const c of clauses) {
      if (up?.test(c)) return step;
      if (down?.test(c)) return -step;
      const m = c.match(key);
      if (!m) continue;
      const modifiers = c.slice(0, m.index).match(/降低|减少|调低|提高|增[加强]|调高/g);
      const how = modifiers?.at(-1) ?? c.slice(m.index! + m[0].length);
      if (/降低|减少|调低|低一点|减弱/.test(how)) return -step;
      if (/提高|增加|增强|调高|高一点|鲜艳/.test(how) || (key.test("鲜艳") && /鲜艳/.test(c)))
        return step;
    }
    return 0;
  }
  return {
    brightness: delta(
      /亮度|亮一点|暗一点|提亮|调亮|调暗|变亮|变暗|增亮|加亮|brighten/i,
      15,
      /提亮|调亮|亮一点|增亮|加亮|变亮|brighten/i,
      /调暗|暗一点|变暗/,
    ),
    contrast: delta(/对比度?/, 15),
    saturation: delta(/饱和度?|鲜艳/, 20),
    tint: requestedColor(text),
    strength: 80,
  };
}
export type Stroke = { erase?: boolean; size: number; points: [number, number][] };
export function paintMask(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  const start = stroke.points[0];
  if (!start) return;
  const outline = getStroke(stroke.points, {
    size: stroke.size,
    thinning: 0,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: false,
  });
  ctx.save();
  ctx.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
  ctx.fillStyle = "#40BCE8";
  if (outline.length < 3) {
    ctx.beginPath();
    ctx.arc(start[0], start[1], stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    const first = outline[0]!;
    ctx.moveTo(first[0], first[1]);
    for (let i = 0; i < outline.length; i++) {
      const p0 = outline[i]!;
      const p1 = outline[(i + 1) % outline.length]!;
      ctx.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// At alpha zero we never write to the pixel, including its transparency.
// Both the local adjustment and a remote candidate use this same compositor.
export function composePixels(
  original: Uint8ClampedArray,
  mask: Uint8ClampedArray | undefined,
  adjust: Adjustments,
  candidate?: Uint8ClampedArray,
  options: { strength?: number; cutout?: boolean; allowNoChange?: boolean } = {},
) {
  if (
    (mask && mask.length !== original.length) ||
    (candidate && candidate.length !== original.length)
  )
    throw new Error("图片或选区尺寸不匹配");
  const pixels = original.slice();
  const tint = adjust.tint
    ?.slice(1)
    .match(/../g)
    ?.map((x) => parseInt(x, 16));
  const gain = 1 + adjust.brightness / 100,
    contrast = 1 + adjust.contrast / 100,
    saturation = 1 + adjust.saturation / 100;
  const mix = tint ? adjust.strength / 100 : 0;
  let changed = false;
  for (let i = 0; i < pixels.length; i += 4) {
    const weight =
      (mask ? mask[i + 3]! / 255 : 1) * Math.min(1, Math.max(0, (options.strength ?? 100) / 100));
    if (options.cutout) {
      if (!mask) throw new Error("请先选中要移除的背景");
      pixels[i + 3] = original[i + 3]! * (1 - weight);
      if (pixels[i + 3] !== original[i + 3]) changed = true;
      continue;
    }
    if (!weight || !original[i + 3]) continue;
    const luma = original[i]! * 0.2126 + original[i + 1]! * 0.7152 + original[i + 2]! * 0.0722;
    for (let j = 0; j < 3; j++) {
      const value = original[i + j]!;
      const tuned = ((luma + (value - luma) * saturation - 128) * contrast + 128) * gain;
      const color = tint
        ? tuned * (1 - mix) + tint[j]! * (0.18 + (0.82 * luma) / 180) * mix
        : tuned;
      const next = candidate ? candidate[i + j]! : color;
      pixels[i + j] = value + (next - value) * weight;
      if (pixels[i + j] !== value) changed = true;
    }
  }
  if (!changed && !options.allowNoChange)
    throw new Error("未检测到画面变化，请检查选区、调节参数或模型结果");
  return pixels;
}

export async function loadBitmap(url: string, timeoutMs = 20000) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.src = url;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      img.decode(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          img.src = "";
          reject(new Error("IMAGE_DECODE_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message === "IMAGE_DECODE_TIMEOUT") {
      throw new Error("图片加载超时，请重新上传本地图片后重试");
    }
    throw new Error("无法读取图片，请检查图片内容、链接或跨域权限");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("图片内容为空");
  return img;
}
export function raster(img: HTMLImageElement, w = img.naturalWidth, h = img.naturalHeight) {
  if (w * h > 16777216 || Math.max(w, h) > 8192) throw new Error("图片过大，请先缩小图片再编辑");
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("浏览器画布不可用");
  ctx.drawImage(img, 0, 0, w, h);
  return ctx;
}
export function renderEdit(
  original: HTMLImageElement,
  paint: HTMLCanvasElement | undefined,
  adjust: Adjustments,
  candidate?: HTMLImageElement,
  options: { strength?: number; cutout?: boolean } = {},
) {
  const w = original.naturalWidth,
    h = original.naturalHeight;
  if (candidate && Math.abs(candidate.naturalWidth / candidate.naturalHeight / (w / h) - 1) > 0.015)
    throw new Error("模型改变了画幅，未合并结果。请更换模型或重新尝试");
  const ctx = raster(original);
  const image = ctx.getImageData(0, 0, w, h);
  const mask = paint?.getContext("2d")?.getImageData(0, 0, w, h).data;
  if (paint && !mask) throw new Error("无法读取选区");
  const next = candidate ? raster(candidate, w, h).getImageData(0, 0, w, h).data : undefined;
  image.data.set(composePixels(image.data, mask, adjust, next, options));
  ctx.putImageData(image, 0, 0);
  const output = ctx.canvas.toDataURL("image/png");
  if (!output.startsWith("data:image/png;")) throw new Error("图片合成失败");
  return output;
}

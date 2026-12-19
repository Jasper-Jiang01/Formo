import { borderMask } from "./borderMask.ts";
import { composePixels, loadBitmap, raster } from "./pixelEdit.ts";
import { applySurface } from "./materialPixels.ts";
import type { MaterialSettings } from "./material.ts";

// A light product can have the same color as its backdrop. Trace changes in
// the contour instead of treating every similar color as background.
export function materialMask(pixels: Uint8ClampedArray, w: number, h: number) {
  const edges = new Uint8ClampedArray(pixels.length);
  const r = Math.max(1, Math.round(Math.max(w, h) / 240));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      edges[k + 3] = 255;
      if (x < r || y < r || x + r >= w || y + r >= h) continue;
      for (let c = k; c < k + 3; c++) {
        if (
          Math.abs(pixels[c - r * 4]! - pixels[c + r * 4]!) > 10 ||
          Math.abs(pixels[c - r * w * 4]! - pixels[c + r * w * 4]!) > 10
        ) {
          edges[k] = 255;
          break;
        }
      }
    }
  }
  const mask = borderMask(edges, w, h);
  // Suppress thin stray edges and feather the silhouette. Summed area
  // sampling keeps this pass linear even for large soft margins.
  const sum = new Uint32Array((w + 1) * (h + 1));
  const stride = w + 1;
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += mask[y * w + x]! ? 1 : 0;
      sum[(y + 1) * stride + x + 1] = row + sum[y * stride + x + 1]!;
    }
  }
  const radius = Math.floor(Math.max(w, h) / 76);
  let area = 0;
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - radius) * stride,
      bottom = Math.min(h, y + radius + 1) * stride;
    for (let x = 0; x < w; x++) {
      const left = Math.max(0, x - radius),
        right = Math.min(w, x + radius + 1);
      const coverage =
        (sum[bottom + right]! - sum[top + right]! - sum[bottom + left]! + sum[top + left]!) /
        (((bottom - top) / stride) * (right - left));
      mask[y * w + x] = (255 * (coverage - 0.53)) / 0.18;
      area += mask[y * w + x]! / 255;
    }
  }
  if (area < 0.015 * w * h || area > 0.88 * w * h) throw new Error("前景轮廓不可靠");
  return mask;
}

export function subjectMask(
  source: HTMLImageElement,
  width: number,
  height: number,
  manual?: HTMLImageElement,
) {
  if (manual) return raster(manual, width, height).canvas;
  const scale = Math.min(1, 480 / Math.max(source.naturalWidth, source.naturalHeight));
  const w = Math.max(1, Math.round(source.naturalWidth * scale));
  const h = Math.max(1, Math.round(source.naturalHeight * scale));
  const small = raster(source, w, h);
  const frame = small.getImageData(0, 0, w, h);
  let clear = 0;
  for (let k = 3; k < frame.data.length; k += 4) if (frame.data[k]! < 16) clear++;
  // Cutouts already carry an accurate (often partially transparent) silhouette.
  const ctx = raster(source, width, height);
  if (clear > 0.02 * w * h) {
    const cutout = ctx.getImageData(0, 0, width, height);
    for (let k = 3; k < cutout.data.length; k += 4) if (cutout.data[k]) cutout.data[k] = 255;
    ctx.putImageData(cutout, 0, 0);
  } else {
    const mask = materialMask(frame.data, w, h);
    for (let i = 0; i < mask.length; i++) frame.data[i * 4 + 3] = mask[i]!;
    small.putImageData(frame, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(small.canvas, 0, 0, width, height);
  }
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#40BCE8"; // Same mask overlay as paintMask.
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
  return ctx.canvas;
}

export async function renderMaterial(
  src: string,
  settings: MaterialSettings,
  maxSide: number,
  signal: AbortSignal,
  selection?: string,
  candidate?: string,
) {
  const [source, manual, generated] = await Promise.all([
    loadBitmap(src),
    selection ? loadBitmap(selection) : undefined,
    candidate ? loadBitmap(candidate) : undefined,
  ]);
  signal.throwIfAborted();
  const scale = Math.min(1, maxSide / Math.max(source.naturalWidth, source.naturalHeight));
  const width = Math.max(1, Math.round(source.naturalWidth * scale));
  const height = Math.max(1, Math.round(source.naturalHeight * scale));
  const ctx = raster(source, width, height);
  const frame = ctx.getImageData(0, 0, width, height);
  if (!frame.data.some((x, i) => i % 4 === 3 && x > 0)) throw new Error("图片完全透明，请更换图片");
  let mask: Uint8ClampedArray | undefined;
  if (settings.subjectOnly) {
    try {
      const canvas = subjectMask(source, width, height, manual);
      mask = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    } catch {
      throw new Error("无法分离主体，请手动涂抹范围或切换全图");
    }
    let covered = false;
    for (let i = 3; i < mask.length; i += 4)
      if (mask[i] && frame.data[i]) {
        covered = true;
        break;
      }
    if (!covered) throw new Error("范围内没有可见内容，请修正范围");
  }
  if (generated) {
    const edited = raster(generated, width, height).getImageData(0, 0, width, height);
    frame.data.set(
      composePixels(
        frame.data,
        mask,
        { brightness: 0, contrast: 0, saturation: 0, strength: 0 },
        edited.data,
        { allowNoChange: true },
      ),
    );
  } else {
    frame.data.set(applySurface(frame.data, width, height, settings, mask));
  }
  ctx.putImageData(frame, 0, 0);
  const image = ctx.canvas.toDataURL("image/png");
  if (!image.startsWith("data:image/png;")) throw new Error("无法生成图片，请降低原图尺寸");
  return { image, size: [width, height] as [number, number] };
}

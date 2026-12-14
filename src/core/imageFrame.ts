import { loadBitmap, raster } from "./pixelEdit.ts";
export type FrameMode = "original" | "crop" | "extend";
const ratios = { "16:9": [16, 9], "9:16": [9, 16], "3:4": [3, 4], "1:1": [1, 1], "4:5": [4, 5] } as const;
export function frameSize(
  w: number,
  h: number,
  ratio?: string,
  mode: FrameMode = "crop",
): [number, number] {
  if (!ratio || mode === "original" || !Object.hasOwn(ratios, ratio)) return [w, h];
  const [x, y] = ratios[ratio as keyof typeof ratios];
  const scale =
    mode === "extend"
      ? Math.ceil(Math.max(w / x, h / y))
      : Math.max(1, Math.floor(Math.min(w / x, h / y)));
  if (mode === "extend" && Math.max(scale * x, scale * y) > 4096)
    throw new Error("扩图后长边超出 4096 像素，请缩小原图");
  return [x * scale, y * scale];
}
export function cropImage(image: HTMLImageElement, ratio?: string) {
  const [w, h] = frameSize(image.naturalWidth, image.naturalHeight, ratio);
  const c = raster(image, w, h);
  c.clearRect(0, 0, w, h);
  c.drawImage(
    image,
    Math.floor((w - image.naturalWidth) / 2),
    Math.floor((h - image.naturalHeight) / 2),
  );
  return c.canvas;
}
// Multipart mask convention: transparent = editable. Invert brush alpha, not its RGB.
export function maskPng(paint: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = paint.width;
  canvas.height = paint.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(paint, 0, 0);
  return canvas.toDataURL("image/png");
}
export async function prepareFrame(src: string, mode: FrameMode, ratio?: string) {
  const img = await loadBitmap(src);
  if (mode === "crop") return { image: cropImage(img, ratio).toDataURL("image/png") };
  const [w, h] = frameSize(img.naturalWidth, img.naturalHeight, ratio, mode);
  const x = Math.floor((w - img.naturalWidth) / 2),
    y = Math.floor((h - img.naturalHeight) / 2);
  if (w === img.naturalWidth && h === img.naturalHeight)
    throw new Error("原图已是目标比例，无需扩图");
  const ctx = raster(img, w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, x, y);
  const image = ctx.canvas.toDataURL("image/png");
  ctx.clearRect(0, 0, w, h);
  ctx.fillRect(x, y, img.naturalWidth, img.naturalHeight);
  return {
    image,
    mask: ctx.canvas.toDataURL("image/png"),
    restore: (candidate: HTMLImageElement) => {
      if (Math.abs(candidate.naturalWidth / candidate.naturalHeight / (w / h) - 1) > 0.015)
        throw new Error("扩图模型返回的比例不匹配");
      const output = raster(candidate, w, h);
      output.clearRect(x, y, img.naturalWidth, img.naturalHeight);
      output.drawImage(img, x, y);
      return output.canvas;
    },
  };
}

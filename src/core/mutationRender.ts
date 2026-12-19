import { CONCEPTS, mutatePoster, type MutationInput, type MutationSlot } from "./mutation.ts";
import { loadBitmap, raster } from "./pixelEdit.ts";
import type { ArtworkSpec } from "./types.ts";

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function noise(x: number, y: number, seed: number) {
  let n = Math.imul(Math.floor(x), 374761393) + Math.imul(Math.floor(y), 668265263) + seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

// Coordinate transforms sample the same source at all resolutions. Texture
// and palette are independent, so either can be switched off for a clean crop.
export function mutatePixels(source: Uint8ClampedArray, w: number, h: number, pick: MutationSlot) {
  const c = CONCEPTS[pick.theme]!,
    palette = c.palette.map(rgb);
  const out = new Uint8ClampedArray(source.length);
  const amount = [0.32, 0.68, 1][pick.level]!;
  const color = pick.axes & 1 ? [0.42, 0.84, 1][pick.level]! : 0;
  const texture = pick.axes & 4 ? amount : 0;
  const frame = pick.axes & 2 ? amount * (1 - 0.04 * (pick.theme % 4)) : 0;
  const side = Math.max(w, h),
    step = 512 / side;
  const sign = pick.theme % 2 ? -1 : 1;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w,
        k = 4 * (y * w + x);
      let sx = u,
        sy = v,
        echo = 0;
      if (frame) {
        switch (c.frame) {
          case "推近":
            sx = mix(u, 0.61, 0.36 * frame);
            sy = mix(v, 0.36, 0.36 * frame);
            break;
          case "偏移":
            sx = mix(u, sign > 0 ? 0.04 : 0.96, 0.31 * frame);
            sy = mix(v, 0.7, 0.31 * frame);
            break;
          case "错层": {
            const edge = u + 0.18 * v;
            const shift = edge < 0.34 ? 1 : edge > 0.82 ? -1 : 0;
            sx = mix(u, 0.5, 0.22 * frame) + shift * 0.078 * frame;
            sy = mix(v, 0.5, 0.25 * frame) + shift * 0.11 * frame;
            break;
          }
          case "切片": {
            const band = Math.floor((v + 0.18 * u) * 8);
            sx = mix(u, 0.5, 0.19 * frame) + Math.sin(band * 2 + pick.theme) * 0.09 * frame;
            sy = mix(v, 0.43, 0.13 * frame);
            break;
          }
          case "回声":
            echo = frame * 0.52;
            break;
          case "分镜":
            sx = mix(u, 0.5, 0.22 * frame);
            sy = mix(v, v < 0.24 ? 0.8 : v > 0.76 ? 0.2 : 0.5, 0.46 * frame);
            break;
        }
      }
      const i =
        4 *
        (Math.min(h - 1, Math.max(0, Math.floor(sy * h))) * w +
          Math.min(w - 1, Math.max(0, Math.floor(sx * w))));
      const alpha = source[i + 3]!;
      if (!alpha) continue;
      const other = echo
        ? 4 * (w * y + Math.floor(clamp(u * 0.64 + (sign > 0 ? 0.02 : 0.34)) * w))
        : i;
      if (!source[other + 3]) echo = 0;
      const r = mix(source[i]!, source[other]!, echo),
        g = mix(source[i + 1]!, source[other + 1]!, echo),
        b = mix(source[i + 2]!, source[other + 2]!, echo);
      const gray = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const pitch = step * (1 + 0.11 * Math.floor(pick.theme / 3));
      const px = x * pitch,
        py = y * pitch;
      let grain = 0;
      if (texture) {
        switch (c.grain) {
          case "银盐":
            grain = 44 * noise(px, py, pick.theme) + 12 * noise(px / 4, py / 4, 1);
            break;
          case "纸纹":
            grain =
              31 * noise(px / 2, py / 2, 31) +
              10 * noise(px / 18, py / 3, 21) +
              (0.5 - ((gray * 7) % 1)) * 31;
            break;
          case "网点":
            grain =
              Math.sin((px + py) * 0.63) * Math.sin((px - py) * 0.63) > 0.68 - 1.25 * (1 - gray)
                ? -50
                : 18;
            break;
          case "线刻":
            grain = 32 * Math.sin((px + py + gray * 15) * 1.38) + 8 * noise(px, py, 2);
            break;
          case "套印":
            grain =
              19 * noise(px, py, 5) +
              35 *
                (gray - source[Math.min(source.length - 4, i + 4 * Math.round(4 / step))]! / 255);
            break;
        }
      }
      const t = clamp((gray - 0.5) * 1.09 + 0.5) * 3;
      const lo = Math.min(2, Math.floor(t)),
        a = palette[lo]!,
        z = palette[lo + 1]!;
      for (let j = 0; j < 3; j++) {
        const tint = mix(a[j]!, z[j]!, t - lo);
        out[k + j] = mix(j === 0 ? r : j === 1 ? g : b, tint, color) + grain * texture;
      }
      out[k + 3] = alpha;
    }
  }
  return out;
}

export async function prepareMutation(input: MutationInput, maxSide: number, signal: AbortSignal) {
  const art = input.artwork;
  if (!art.image && input.poster) return (pick: MutationSlot) => mutatePoster(input, pick);
  let url = art.image;
  if (
    !input.poster &&
    (!art.image || (!art.originalImage && !art.nativeSize && !art.isAiGeneratedImage))
  ) {
    // Some visual directions have SVG effects outside the embedded photo.
    const { renderArtworkSvg } = await import("./posterSvg.ts");
    url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderArtworkSvg(art, null));
  }
  if (!url) throw new Error("请先接入一张图片");
  const img = await loadBitmap(url);
  signal.throwIfAborted();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)),
    h = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = raster(img, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  if (!pixels.some((p, i) => i % 4 === 3 && p)) throw new Error("图片完全透明，请更换原稿");
  return (pick: MutationSlot): ArtworkSpec => {
    signal.throwIfAborted();
    if (input.poster && !(pick.axes & 1)) return mutatePoster(input, pick);
    const data = mutatePixels(pixels, w, h, input.poster ? { ...pick, axes: 1 } : pick);
    const next = ctx.createImageData(w, h);
    next.data.set(data);
    ctx.putImageData(next, 0, 0);
    const image = ctx.canvas.toDataURL("image/png");
    if (!image.startsWith("data:image/png;")) throw new Error("生成图片失败，请尝试缩小原稿");
    return input.poster
      ? mutatePoster(input, pick, image)
      : visualMutation(input, image, [w, h], false);
  };
}

export function visualMutation(
  input: MutationInput,
  image: string,
  size: [number, number] | undefined,
  ai: boolean,
): ArtworkSpec {
  return {
    mode: "visual",
    image,
    originalImage: !ai,
    isAiGeneratedImage: ai,
    nativeSize: size,
    ratio: input.artwork.ratio,
    layout: "hero",
    bg: input.artwork.bg,
    fg: input.artwork.fg,
    accent: input.artwork.accent,
    colors: [],
    title: "",
    sub: "",
    badge: "",
    cta: "",
  };
}

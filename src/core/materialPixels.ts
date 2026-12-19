import type { MaterialId, MaterialSettings } from "./material.ts";

type Stop = [number, number, number, number];
// Studio lighting ramps. The dark band below the key light simulates a reflected horizon.
const ramps: Record<MaterialId, Stop[]> = {
  chrome: [
    [0, 10, 13, 22],
    [0.12, 85, 96, 117],
    [0.24, 249, 251, 255],
    [0.39, 58, 69, 89],
    [0.46, 13, 16, 24],
    [0.475, 23, 29, 41],
    [0.528, 226, 236, 248],
    [0.58, 136, 153, 180],
    [0.75, 247, 248, 251],
    [0.84, 85, 94, 111],
    [0.92, 255, 255, 255],
    [1, 211, 218, 226],
  ],
  gold: [
    [0, 41, 22, 10],
    [0.2, 132, 77, 28],
    [0.35, 248, 194, 110],
    [0.51, 117, 67, 23],
    [0.64, 193, 130, 55],
    [0.82, 255, 228, 166],
    [0.92, 241, 187, 96],
    [1, 255, 252, 226],
  ],
  glass: [
    [0, 8, 42, 63],
    [0.13, 127, 224, 251],
    [0.28, 23, 104, 147],
    [0.46, 61, 152, 179],
    [0.7, 157, 224, 234],
    [0.84, 86, 191, 216],
    [0.94, 233, 255, 255],
    [1, 176, 232, 252],
  ],
  ceramic: [
    [0, 11, 53, 49],
    [0.35, 55, 131, 116],
    [0.65, 139, 202, 178],
    [0.9, 215, 240, 211],
    [1, 249, 255, 241],
  ],
  plush: [
    [0, 65, 20, 53],
    [0.36, 153, 65, 108],
    [0.7, 226, 138, 170],
    [1, 255, 226, 232],
  ],
  wood: [
    [0, 32, 15, 10],
    [0.25, 78, 42, 22],
    [0.6, 146, 82, 43],
    [0.9, 228, 165, 102],
    [1, 255, 215, 156],
  ],
};

const unit = (n: number) => Math.min(1, Math.max(0, n));
function noise(x: number, y: number) {
  let k = Math.imul(Math.floor(x), 374761393) + Math.imul(Math.floor(y), 668265263);
  k = Math.imul(k ^ (k >>> 13), 1274126177);
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296 - 0.5;
}

// All textures are anchored to normalized image coordinates, independent of preview resolution.
function shade(
  id: MaterialId,
  value: number,
  u: number,
  v: number,
  edge: number,
  pixels: Uint8ClampedArray,
  offset: number,
) {
  let t = value;
  let shine = 0;
  const x = u * 640,
    y = v * 640;
  switch (id) {
    case "wood": {
      const grain = x * 0.42 + 4 * Math.sin(y / 80 + x / 31) + 2 * Math.sin(y / 24 + x / 13);
      t += 0.08 * Math.sin(grain) + 0.04 * Math.sin(grain * 3) + 0.19 * noise(grain * 2, y / 8);
      break;
    }
    case "gold":
      t = 0.78 * t + 0.12 + 0.105 * Math.sin(9 * u + 2.5 * v + Math.sin(v * 4));
      t += 0.045 * noise(x / 54, y) + 0.035 * noise(x / 14, y * 2);
      break;
    case "plush": {
      const strand = x + 2.8 * Math.sin(y / 19 + x / 47);
      t += 0.22 * noise(strand, y / 6) + 0.15 * noise(strand * 2, y / 3);
      break;
    }
    case "ceramic":
      shine = 62 * Math.exp(-(((t - 0.87) * 30) ** 2));
      break;
    case "glass":
      shine = 108 * edge + 84 * Math.exp(-(((t - 0.78) * 45) ** 2));
      break;
    case "chrome":
      t = 0.72 * t + 0.12 + 0.125 * Math.sin(u * 8 + v * 5 + 1.4 * Math.sin(v * 5));
      break;
  }
  const ramp = ramps[id];
  t = unit(t);
  let i = 1;
  while (i < ramp.length - 1 && ramp[i]![0] < t) i++;
  const a = ramp[i - 1]!,
    b = ramp[i]!;
  const mix = (t - a[0]) / (b[0] - a[0]);
  for (let c = 0; c < 3; c++) {
    pixels[offset + c] = a[c + 1]! * (1 - mix) + b[c + 1]! * mix + shine;
  }
}

export function applySurface(
  original: Uint8ClampedArray,
  width: number,
  height: number,
  settings: MaterialSettings,
  mask?: Uint8ClampedArray,
) {
  const pixels = original.slice();
  if (settings.strength === 0) return pixels;
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const k = i * 4;
    gray[i] = (0.2126 * original[k]! + 0.7152 * original[k + 1]! + 0.0722 * original[k + 2]!) / 255;
  }
  const step = Math.max(1, Math.round(Math.max(width, height) / 550));
  for (let y = 0; y < height; y++) {
    const above = Math.max(y - step, 0) * width,
      below = Math.min(y + step, height - 1) * width;
    for (let x = 0; x < width; x++) {
      const i = x + width * y,
        k = i * 4;
      if (!original[k + 3] || (mask && !mask[k + 3])) continue;
      const dx =
        gray[width * y + Math.min(width - 1, x + step)]! - gray[width * y + Math.max(0, x - step)]!;
      const dy = gray[below + x]! - gray[above + x]!;
      const light = gray[i]!;
      const relief = Math.min(0.12, Math.max(-0.12, (dx + dy) * 0.36));
      shade(
        settings.preset,
        light + relief,
        x / width,
        y / height,
        unit((Math.abs(dx) + Math.abs(dy)) * 2),
        pixels,
        k,
      );
      const amount = (settings.strength / 100) * (mask ? mask[k + 3]! / 255 : 1);
      const luma = 0.2126 * pixels[k]! + 0.7152 * pixels[k + 1]! + 0.0722 * pixels[k + 2]!;
      for (let c = 0; c < 3; c++) {
        const prior = original[k + c]!;
        const target = settings.keepColor ? luma + prior - light * 255 : pixels[k + c]!;
        pixels[k + c] = prior + (target - prior) * amount;
      }
    }
  }
  return pixels;
}

// Shaded sample ball and a rippled torus for the empty node. No remote assets.
export function materialSample(id: MaterialId, size: number, ring = false) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (2 * (x + 0.5)) / size - 1,
        v = (2 * (y + 0.5)) / size - 1;
      let nx = u,
        ny = v,
        depth = 1 - u * u - v * v;
      if (ring) {
        const angle = Math.atan2(v, u),
          radius = Math.sqrt(u * u + v * v);
        const phase = 5 * angle + 0.55;
        const tube = 0.278 + 0.032 * Math.sin(phase);
        const dist = (radius - 0.624 - 0.083 * Math.cos(phase)) / tube;
        depth = 1 - dist * dist;
        if (depth <= 0) continue;
        const tangent = Math.sin(phase) * 0.65 * dist + 0.35 * Math.cos(phase);
        nx = (u * dist - v * tangent) / radius;
        ny = (v * dist + u * tangent) / radius;
      }
      if (depth <= 0) continue;
      const nz = Math.sqrt(depth);
      const light = (-0.39 * nx - 0.75 * ny + 0.52 * nz) / Math.hypot(nx, ny, nz);
      const k = (x + y * size) * 4;
      shade(id, 0.43 + 0.54 * light, 0.5 + nx * 0.13, 0.5 + ny * 0.13, (1 - nz) ** 3, pixels, k);
      const highlight = Math.max(0, 1 - ((nx + 0.28) ** 2 * 8 + (ny + 0.43) ** 2 * 30));
      const specular = id === "plush" || id === "wood" ? 0 : highlight * 76;
      for (let c = 0; c < 3; c++) pixels[k + c] = pixels[k + c]! + specular + 65 * (1 - nz) ** 4;
      pixels[k + 3] = 255 * unit(depth * size * (ring ? 0.05 : 0.25));
    }
  return pixels;
}

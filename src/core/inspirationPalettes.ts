import { converter, parse } from "culori";
import nicePalettes from "nice-color-palettes/200.json" with { type: "json" };
import type { PalettePreset } from "./paletteTools.ts";

export function getInspirationPalettes(offset = 0, limit = 8): PalettePreset[] {
  const toOklch = converter("oklch");
  const rawList = nicePalettes as string[][];
  const total = rawList.length;
  const start = ((offset % total) + total) % total;
  const result: PalettePreset[] = [];

  for (let i = 0; i < Math.min(limit, total); i++) {
    const idx = (start + i) % total;
    const raw = rawList[idx] || [];
    const sorted = [...raw]
      .map((hex) => hex.toUpperCase())
      .sort((a, b) => (toOklch(parse(a))?.l ?? 0.5) - (toOklch(parse(b))?.l ?? 0.5));
    const mid = sorted[Math.min(2, sorted.length - 1)] || sorted[0] || "#6247EF";
    result.push({
      id: `nice-${idx}`,
      name: `灵感 #${String(idx + 1).padStart(3, "0")}`,
      colors: sorted,
      lockColor: mid,
    });
  }
  return result;
}

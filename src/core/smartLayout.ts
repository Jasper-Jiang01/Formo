import type { ImageCropStrategy } from "./posterSvg.ts";
import type { LayoutVariant, PosterLayout } from "../features/exploration/posterLayouts.ts";

export type QuietZone = "top" | "bottom" | "left" | "right";

export interface SmartCompositionAnalysis {
  /** Normalized energy-weighted focal center (0..1, 0..1) */
  focalPoint: { x: number; y: number };
  /** Cleanest low-energy region ideal for overlaying typography */
  quietZone: QuietZone;
  /** Crop strategy that keeps the focal subject safely framed */
  recommendedCrop: ImageCropStrategy;
  /** Recommended poster layout family matching the image's negative space */
  recommendedLayout: PosterLayout;
  /** Recommended layout variant (e.g. classic vs reverse split) */
  recommendedVariant: LayoutVariant;
  /** Mean luminance (0..1) of the quiet zone for contrast scrim calibration */
  quietZoneLuminance: number;
}

/**
 * Pure-TS content-aware visual saliency & negative-space analyzer.
 * Computes a 3x3 edge-energy + luminance grid from RGBA pixels to locate:
 * 1) The primary visual focal point (for smart non-destructive cropping)
 * 2) The quietest negative-space zone (for unobstructed typography placement)
 */
export function analyzeImageCompositionFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): SmartCompositionAnalysis {
  const safeW = Math.max(3, Math.floor(width));
  const safeH = Math.max(3, Math.floor(height));
  const luma = new Float32Array(safeW * safeH);

  for (let i = 0; i < safeW * safeH; i++) {
    const o = i * 4;
    const r = rgba[o] ?? 0;
    const g = rgba[o + 1] ?? 0;
    const b = rgba[o + 2] ?? 0;
    const a = (rgba[o + 3] ?? 255) / 255;
    luma[i] = ((0.299 * r + 0.587 * g + 0.114 * b) / 255) * a;
  }

  // 3x3 grid accumulators (row 0..2, col 0..2)
  const cellEnergy = new Float64Array(9);
  const cellLuma = new Float64Array(9);
  const cellCount = new Float64Array(9);

  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (let y = 0; y < safeH; y++) {
    const row = Math.min(2, Math.floor((y * 3) / safeH));
    for (let x = 0; x < safeW; x++) {
      const col = Math.min(2, Math.floor((x * 3) / safeW));
      const idx = y * safeW + x;
      const center = luma[idx]!;
      const right = x + 1 < safeW ? luma[idx + 1]! : center;
      const down = y + 1 < safeH ? luma[idx + safeW]! : center;
      const gx = Math.abs(right - center);
      const gy = Math.abs(down - center);
      // Include subtle chroma/saturation energy so vivid subjects stand out even on smooth gradients
      const o = idx * 4;
      const r = (rgba[o] ?? 0) / 255;
      const g = (rgba[o + 1] ?? 0) / 255;
      const b = (rgba[o + 2] ?? 0) / 255;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const energy = gx + gy + sat * 0.25;

      const cell = row * 3 + col;
      cellEnergy[cell] = cellEnergy[cell]! + energy;
      cellLuma[cell] = cellLuma[cell]! + center;
      cellCount[cell] = cellCount[cell]! + 1;

      weightedX += ((x + 0.5) / safeW) * energy;
      weightedY += ((y + 0.5) / safeH) * energy;
      totalWeight += energy;
    }
  }

  const avgEnergy = Array.from({ length: 9 }, (_, i) => cellEnergy[i]! / Math.max(1, cellCount[i]!));
  const avgLuma = Array.from({ length: 9 }, (_, i) => cellLuma[i]! / Math.max(1, cellCount[i]!));

  const focalPoint =
    totalWeight > 1e-6
      ? {
          x: Math.min(1, Math.max(0, weightedX / totalWeight)),
          y: Math.min(1, Math.max(0, weightedY / totalWeight)),
        }
      : { x: 0.5, y: 0.5 };

  // Evaluate the 4 border zones: top (row 0), bottom (row 2), left (col 0), right (col 2)
  const zoneScores: { zone: QuietZone; energy: number; luma: number }[] = [
    {
      zone: "bottom",
      energy: (avgEnergy[6]! + avgEnergy[7]! + avgEnergy[8]!) / 3,
      luma: (avgLuma[6]! + avgLuma[7]! + avgLuma[8]!) / 3,
    },
    {
      zone: "top",
      energy: (avgEnergy[0]! + avgEnergy[1]! + avgEnergy[2]!) / 3,
      luma: (avgLuma[0]! + avgLuma[1]! + avgLuma[2]!) / 3,
    },
    {
      zone: "left",
      energy: (avgEnergy[0]! + avgEnergy[3]! + avgEnergy[6]!) / 3,
      luma: (avgLuma[0]! + avgLuma[3]! + avgLuma[6]!) / 3,
    },
    {
      zone: "right",
      energy: (avgEnergy[2]! + avgEnergy[5]! + avgEnergy[8]!) / 3,
      luma: (avgLuma[2]! + avgLuma[5]! + avgLuma[8]!) / 3,
    },
  ];
  zoneScores.sort((a, b) => a.energy - b.energy);
  const quiet = zoneScores[0]!;

  // Smart crop keeps the focal point inside the frame instead of blindly slicing center
  let recommendedCrop: ImageCropStrategy = "cover";
  const dy = Math.abs(focalPoint.y - 0.5);
  const dx = Math.abs(focalPoint.x - 0.5);
  if (dy >= dx && dy > 0.1) {
    recommendedCrop = focalPoint.y < 0.5 ? "top" : "bottom";
  } else if (dx > dy && dx > 0.1) {
    recommendedCrop = focalPoint.x < 0.5 ? "left" : "right";
  }

  let recommendedLayout: PosterLayout = "hero";
  let recommendedVariant: LayoutVariant = "classic";
  if (quiet.zone === "left") {
    recommendedLayout = "split";
    recommendedVariant = "classic";
  } else if (quiet.zone === "right") {
    recommendedLayout = "split";
    recommendedVariant = "reverse";
  } else if (quiet.zone === "top") {
    recommendedLayout = "hero";
    recommendedVariant = "inset";
  } else {
    recommendedLayout = "hero";
    recommendedVariant = "classic";
  }

  return {
    focalPoint,
    quietZone: quiet.zone,
    recommendedCrop,
    recommendedLayout,
    recommendedVariant,
    quietZoneLuminance: quiet.luma,
  };
}

/**
 * Browser-side helper: decodes a data URL or image URL onto a tiny 64x64 offscreen canvas
 * and runs content-aware composition analysis in < 5ms.
 */
export async function analyzeImageComposition(
  src: string,
): Promise<SmartCompositionAnalysis | null> {
  if (typeof document === "undefined" || !src) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image load failed"));
      el.src = src;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 64, 64);
    const rgba = ctx.getImageData(0, 0, 64, 64).data;
    return analyzeImageCompositionFromRgba(rgba, 64, 64);
  } catch {
    return null;
  }
}

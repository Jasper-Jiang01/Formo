/**
 * 参考图氛围提取与映射引擎 (Reference Image Palette Engine)
 *
 * 1. 基于 quantize (MMCQ 中位切分算法) + OKLab 感知空间去重聚类，从像素数组抽取 5–6 个具代表性的主色；
 * 2. 自动基于同一张参考图生成两套对比鲜明且对比度合格的设计方案：
 *    - 「参考图 · 轻盈浅调」
 *    - 「参考图 · 浓郁深调」
 */

import quantize from 'quantize';
import type { ColorProposal, PaletteSnapshot, ReferenceSwatch } from './types.ts';
import {
  hexToOklch,
  oklabDistance,
  oklchToHex,
  rgbToHex,
} from './colorUtils.ts';
import { mapSnapshotToTheme } from './presets.ts';

/**
 * 从 RGBA 像素数组（如 Canvas ImageData.data）中做 MMCQ 中位切分聚类与 OKLab 感知去重，
 * 产出按视觉权重排序的 5–6 个主色。
 */
export function quantizeRgbaToSwatches(
  rgba: Uint8ClampedArray | number[],
  maxColors = 6
): ReferenceSwatch[] {
  const pixels: [number, number, number][] = [];
  const exactCounts = new Map<string, number>();

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a < 180) continue; // 忽略透明像素
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    pixels.push([r, g, b]);
    const hex = rgbToHex({ r, g, b });
    exactCounts.set(hex, (exactCounts.get(hex) ?? 0) + 1);
  }

  const totalValid = pixels.length;
  if (totalValid === 0) {
    throw new Error('参考图中未提取到有效不透明像素');
  }

  // 极少像素或极少唯一色时直接使用精确计数，避免 MMCQ 在超小样本下过早合并
  let candidates: { hex: string; weight: number; score: number }[];
  if (exactCounts.size <= Math.max(maxColors, 8) || totalValid < 16) {
    candidates = [...exactCounts.entries()].map(([hex, count]) => {
      const weight = count / totalValid;
      const { C } = hexToOklch(hex);
      return { hex, weight, score: weight * (1 + C * 2.4) };
    });
  } else {
    const colorMap = quantize(pixels, Math.min(24, Math.max(maxColors * 3, 12)));
    const boxes = colorMap
      ? colorMap.vboxes.map(({ color, vbox }) => ({
          color,
          count: Math.max(1, vbox.count()),
        }))
      : [];
    const boxTotal = boxes.reduce((sum, entry) => sum + entry.count, 0) || totalValid;
    candidates = boxes.map(({ color, count }) => {
      const hex = rgbToHex({ r: color[0], g: color[1], b: color[2] });
      const weight = count / boxTotal;
      const { C } = hexToOklch(hex);
      return { hex, weight, score: weight * (1 + C * 2.4) };
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  // OKLab 最小距离过滤，确保抽出的色板互不重复
  const picked: ReferenceSwatch[] = [];
  for (const cand of candidates) {
    if (picked.length >= maxColors) break;
    const tooClose = picked.some((p) => oklabDistance(p.hex, cand.hex) < 0.09);
    if (!tooClose) {
      picked.push({
        hex: cand.hex,
        weight: Number(cand.weight.toFixed(3)),
      });
    }
  }

  if (picked.length === 0 && candidates[0]) {
    picked.push({ hex: candidates[0].hex, weight: 1 });
  }

  return picked;
}

/**
 * 基于参考图提取的 swatches，自动构造两套可落地的语义配色方案（一浅一深）
 */
export function buildReferenceImageProposals(
  snapshot: PaletteSnapshot,
  swatches: ReferenceSwatch[],
  imageLabel = '参考图'
): [ColorProposal, ColorProposal] {
  if (swatches.length === 0) {
    throw new Error('参考图色板为空');
  }

  const enriched = swatches.map((s) => ({
    ...s,
    lch: hexToOklch(s.hex),
  }));

  // 找出最具代表性的强调色（高彩度优先）、次强调色、基调色相
  const byChroma = [...enriched].sort((a, b) => b.lch.C - a.lch.C);
  const primaryAccentSrc = byChroma[0]!;
  const secondaryAccentSrc = byChroma[1] ?? primaryAccentSrc;
  const dominantHue = enriched[0]!.lch.H;

  // 1) 轻盈浅调版：用参考图基调色相调出极浅通透纸感底色 + 参考图主强调色
  const lightCanvasBg = oklchToHex({
    L: 0.96,
    C: Math.min(0.018, enriched[0]!.lch.C * 0.25),
    H: dominantHue,
  });
  const lightSurface = '#FFFFFF';
  const lightSurfaceElev = oklchToHex({
    L: 0.92,
    C: Math.min(0.025, enriched[0]!.lch.C * 0.3),
    H: dominantHue,
  });
  const lightAccent = oklchToHex({
    L: Math.max(0.42, Math.min(0.58, primaryAccentSrc.lch.L)),
    C: Math.max(0.11, Math.min(0.22, primaryAccentSrc.lch.C * 1.15)),
    H: primaryAccentSrc.lch.H,
  });
  const lightStroke = oklchToHex({
    L: 0.86,
    C: Math.min(0.02, enriched[0]!.lch.C * 0.25),
    H: dominantHue,
  });
  const lightTextPrimary = oklchToHex({
    L: 0.2,
    C: Math.min(0.03, primaryAccentSrc.lch.C * 0.3),
    H: dominantHue,
  });
  const lightTextSecondary = oklchToHex({
    L: 0.45,
    C: Math.min(0.025, primaryAccentSrc.lch.C * 0.25),
    H: dominantHue,
  });

  // 2) 浓郁深调版：用参考图深色相调出沉稳暗幕底色 + 提亮后的参考图强调色
  const darkBaseHue = primaryAccentSrc.lch.H;
  const darkCanvasBg = oklchToHex({
    L: 0.16,
    C: Math.min(0.035, primaryAccentSrc.lch.C * 0.35),
    H: darkBaseHue,
  });
  const darkSurface = oklchToHex({
    L: 0.22,
    C: Math.min(0.04, primaryAccentSrc.lch.C * 0.4),
    H: darkBaseHue,
  });
  const darkSurfaceElev = oklchToHex({
    L: 0.28,
    C: Math.min(0.042, primaryAccentSrc.lch.C * 0.4),
    H: darkBaseHue,
  });
  const darkAccent = oklchToHex({
    L: Math.max(0.66, Math.min(0.78, primaryAccentSrc.lch.L + 0.14)),
    C: Math.max(0.12, Math.min(0.22, primaryAccentSrc.lch.C * 1.1)),
    H: primaryAccentSrc.lch.H,
  });
  const darkAccent2 = oklchToHex({
    L: 0.72,
    C: Math.max(0.1, Math.min(0.2, secondaryAccentSrc.lch.C)),
    H: secondaryAccentSrc.lch.H,
  });
  const darkStroke = oklchToHex({
    L: 0.34,
    C: Math.min(0.04, primaryAccentSrc.lch.C * 0.35),
    H: darkBaseHue,
  });
  const darkTextPrimary = oklchToHex({ L: 0.96, C: 0.01, H: darkBaseHue });
  const darkTextSecondary = oklchToHex({ L: 0.74, C: 0.02, H: darkBaseHue });

  const lightProposal = mapSnapshotToTheme(snapshot, {
    directionName: `${imageLabel} · 浅调`,
    rationale: `提取「${imageLabel}」主色氛围，构建高可读浅色层次`,
    canvasBg: lightCanvasBg,
    surface: lightSurface,
    surfaceElevated: lightSurfaceElev,
    accent: lightAccent,
    accentSecondary: secondaryAccentSrc.hex,
    stroke: lightStroke,
    textPrimary: lightTextPrimary,
    textSecondary: lightTextSecondary,
    textOnAccent: '#FFFFFF',
  });

  const darkProposal = mapSnapshotToTheme(snapshot, {
    directionName: `${imageLabel} · 深调`,
    rationale: `提取「${imageLabel}」浓郁色相，构建深邃暗色情绪`,
    canvasBg: darkCanvasBg,
    surface: darkSurface,
    surfaceElevated: darkSurfaceElev,
    accent: darkAccent,
    accentSecondary: darkAccent2,
    stroke: darkStroke,
    textPrimary: darkTextPrimary,
    textSecondary: darkTextSecondary,
    textOnAccent: '#111116',
  });

  return [
    { ...lightProposal, source: 'reference' },
    { ...darkProposal, source: 'reference' },
  ];
}

/** 内置 3 组开箱即用的情绪参考图预设（无本地图片也能一键体验参考图迁移） */
export const BUILTIN_MOOD_REFERENCES = [
  {
    id: 'sunset-coast',
    label: '海边日落',
    gradient: 'linear-gradient(135deg, #1E1B4B 0%, #9D174D 45%, #F97316 82%, #FDE68A 100%)',
    swatches: [
      { hex: '#F97316', weight: 0.32 },
      { hex: '#9D174D', weight: 0.26 },
      { hex: '#1E1B4B', weight: 0.24 },
      { hex: '#FDE68A', weight: 0.18 },
    ],
  },
  {
    id: 'kyoto-moss',
    label: '京都苔庭',
    gradient: 'linear-gradient(135deg, #143627 0%, #3F6A4F 48%, #B7C9A8 80%, #F3EFE6 100%)',
    swatches: [
      { hex: '#3F6A4F', weight: 0.34 },
      { hex: '#143627', weight: 0.25 },
      { hex: '#B7C9A8', weight: 0.22 },
      { hex: '#C67D3B', weight: 0.19 },
    ],
  },
  {
    id: 'tokyo-neon',
    label: '雨夜霓虹',
    gradient: 'linear-gradient(135deg, #090D1E 0%, #312E81 42%, #06B6D4 74%, #F43F5E 100%)',
    swatches: [
      { hex: '#06B6D4', weight: 0.31 },
      { hex: '#F43F5E', weight: 0.27 },
      { hex: '#090D1E', weight: 0.24 },
      { hex: '#6366F1', weight: 0.18 },
    ],
  },
];

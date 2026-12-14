/**
 * 色彩工具库（基于 culori 感知色彩空间）
 * 提供 Hex 规范化、WCAG 2.1 对比度计算、OKLab/OKLCH 感知空间转换与自动对比度护栏
 */
import {
  clampChroma,
  converter,
  differenceEuclidean,
  formatHex,
  parse,
  wcagContrast,
  wcagLuminance,
} from 'culori';

export interface RGB {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface OKLab {
  L: number; // 0..1
  a: number;
  b: number;
}

export interface OKLCH {
  L: number; // 0..1
  C: number; // >= 0
  H: number; // 0..360
}

const toRgb = converter('rgb');
const toOklab = converter('oklab');
const toOklch = converter('oklch');
const oklabDiff = differenceEuclidean('oklab');

export function normalizeHex(input: string): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const expanded = trimmed
      .split('')
      .map((c) => c + c)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  return null;
}

function requireHex(hex: string): string {
  const norm = normalizeHex(hex);
  if (!norm) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return norm;
}

export function hexToRgb(hex: string): RGB {
  const norm = requireHex(hex);
  const parsed = toRgb(parse(norm));
  if (!parsed) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return {
    r: Math.round(Math.max(0, Math.min(1, parsed.r)) * 255),
    g: Math.round(Math.max(0, Math.min(1, parsed.g)) * 255),
    b: Math.round(Math.max(0, Math.min(1, parsed.b)) * 255),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clamp01 = (n: number) => Math.max(0, Math.min(255, Math.round(n))) / 255;
  return (
    formatHex({
      mode: 'rgb',
      r: clamp01(r),
      g: clamp01(g),
      b: clamp01(b),
    }) || '#000000'
  ).toUpperCase();
}

/** WCAG 2.1 相对亮度 (0..1) */
export function relativeLuminance(hex: string): number {
  return wcagLuminance(requireHex(hex));
}

/** WCAG 2.1 对比度 (1..21) */
export function contrastRatio(hexA: string, hexB: string): number {
  return wcagContrast(requireHex(hexA), requireHex(hexB));
}

/** sRGB -> OKLab */
export function hexToOklab(hex: string): OKLab {
  const lab = toOklab(requireHex(hex));
  return {
    L: lab?.l ?? 0,
    a: lab?.a ?? 0,
    b: lab?.b ?? 0,
  };
}

export function oklabToHex(lab: OKLab): string {
  const safe = clampChroma(
    { mode: 'oklab', l: Math.max(0, Math.min(1, lab.L)), a: lab.a, b: lab.b },
    'oklab'
  );
  return (formatHex(safe) || '#000000').toUpperCase();
}

export function hexToOklch(hex: string): OKLCH {
  const lch = toOklch(requireHex(hex));
  return {
    L: lch?.l ?? 0,
    C: lch?.c ?? 0,
    H: lch?.h ?? 0,
  };
}

export function oklchToHex({ L, C, H }: OKLCH): string {
  const safe = clampChroma(
    {
      mode: 'oklch',
      l: Math.max(0, Math.min(1, L)),
      c: Math.max(0, C),
      h: ((H % 360) + 360) % 360,
    },
    'oklch'
  );
  return (formatHex(safe) || '#000000').toUpperCase();
}

/** OKLab 欧氏感知距离（通常 > 0.08 即人眼清晰可辨不同方向） */
export function oklabDistance(hexA: string, hexB: string): number {
  return oklabDiff(requireHex(hexA), requireHex(hexB));
}

/** 在 OKLCH 空间中微调亮度（用于构造多级表面阶梯） */
export function shiftLightness(hex: string, deltaL: number): string {
  const lch = hexToOklch(hex);
  return oklchToHex({
    L: Math.max(0.04, Math.min(0.98, lch.L + deltaL)),
    C: lch.C,
    H: lch.H,
  });
}

/**
 * WCAG 对比度自动护栏：
 * 若 fgHex 与 bgHex 对比度不足 minRatio（默认 4.5），
 * 尽量保持原色相 H，沿 OKLCH 亮度轴二分逼近最近的安全可读色。
 */
export function ensureContrast(
  fgHex: string,
  bgHex: string,
  minRatio = 4.5
): { hex: string; adjusted: boolean } {
  const normFg = normalizeHex(fgHex) ?? '#111111';
  const normBg = normalizeHex(bgHex) ?? '#FFFFFF';

  if (contrastRatio(normFg, normBg) >= minRatio) {
    return { hex: normFg, adjusted: false };
  }

  const fgLch = hexToOklch(normFg);
  const contrastWithWhite = contrastRatio('#FFFFFF', normBg);
  const contrastWithBlack = contrastRatio('#000000', normBg);
  const goLighter = contrastWithWhite >= contrastWithBlack;

  // 在目标方向二分查找最近的合格亮度，同时在极端亮度适当收敛彩度避免色域溢出
  let low = goLighter ? fgLch.L : 0.05;
  let high = goLighter ? 0.99 : fgLch.L;
  let bestHex = goLighter ? '#FFFFFF' : '#000000';

  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    const chromaScale = mid > 0.88 || mid < 0.18 ? 0.35 : 0.75;
    const candidate = oklchToHex({
      L: mid,
      C: Math.min(fgLch.C * chromaScale, 0.14),
      H: fgLch.H,
    });
    if (contrastRatio(candidate, normBg) >= minRatio) {
      bestHex = candidate;
      if (goLighter) {
        high = mid; // 尝试离原始亮度更近一点
      } else {
        low = mid;
      }
    } else {
      if (goLighter) {
        low = mid;
      } else {
        high = mid;
      }
    }
  }

  // 最终兜底：极端中灰背景时强制选择黑白中对比度更高者
  if (contrastRatio(bestHex, normBg) < minRatio) {
    bestHex = goLighter ? '#FFFFFF' : '#000000';
  }

  return { hex: bestHex, adjusted: true };
}

/**
 * 色彩工具库（零外部依赖）
 * 提供 Hex 规范化、WCAG 2.1 对比度计算、OKLab/OKLCH 感知空间转换与自动对比度护栏
 */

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

export function hexToRgb(hex: string): RGB {
  const norm = normalizeHex(hex);
  if (!norm) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const value = parseInt(norm.slice(1), 16);
  return {
    r: (value >> 16) & 0xff,
    g: (value >> 8) & 0xff,
    b: value & 0xff,
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function srgbChannelToLinear(c255: number): number {
  const c = c255 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearChannelToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** WCAG 2.1 相对亮度 (0..1) */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const R = srgbChannelToLinear(r);
  const G = srgbChannelToLinear(g);
  const B = srgbChannelToLinear(b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/** WCAG 2.1 对比度 (1..21) */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** sRGB -> OKLab（Björn Ottosson 标准矩阵） */
export function hexToOklab(hex: string): OKLab {
  const { r, g, b } = hexToRgb(hex);
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToHex(lab: OKLab): string {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return rgbToHex({
    r: linearChannelToSrgb(lr),
    g: linearChannelToSrgb(lg),
    b: linearChannelToSrgb(lb),
  });
}

export function hexToOklch(hex: string): OKLCH {
  const { L, a, b } = hexToOklab(hex);
  const C = Math.sqrt(a * a + b * b);
  let H = (Math.atan2(b, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function oklchToHex({ L, C, H }: OKLCH): string {
  const rad = (H * Math.PI) / 180;
  return oklabToHex({
    L: Math.max(0, Math.min(1, L)),
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  });
}

/** OKLab 欧氏感知距离（通常 > 0.08 即人眼清晰可辨不同方向） */
export function oklabDistance(hexA: string, hexB: string): number {
  const a = hexToOklab(hexA);
  const b = hexToOklab(hexB);
  const dL = a.L - b.L;
  const da = a.a - b.a;
  const db = a.b - b.b;
  return Math.sqrt(dL * dL + da * da + db * db);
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

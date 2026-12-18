import { clampChroma, converter, formatHex, parse, wcagContrast } from "culori";

export interface PalettePreset {
  id: string;
  name: string;
  colors: string[];
  lockColor: string;
}

export type PaletteHarmony = "analogous" | "complementary" | "split" | "triadic" | "monochrome";

const toOklch = converter("oklch");
const toRgb = converter("rgb");
const toHsv = converter("hsv");

export const BUILTIN_PALETTES: PalettePreset[] = [
  {
    id: "moon-purple",
    name: "月夜紫",
    colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
    lockColor: "#6247EF",
  },
  {
    id: "sunset-orange",
    name: "落日橙",
    colors: ["#261B17", "#7A341C", "#FF6B3D", "#FFB07A", "#FFF0DB"],
    lockColor: "#FF6B3D",
  },
  {
    id: "pine-green",
    name: "松林绿",
    colors: ["#0E231E", "#194C42", "#14B89A", "#7CEAD5", "#E4FCF7"],
    lockColor: "#14B89A",
  },
  {
    id: "mist-blue",
    name: "雾海蓝",
    colors: ["#101F33", "#18536B", "#5B4CEB", "#7CD6EB", "#EFFAFF"],
    lockColor: "#5B4CEB",
  },
  {
    id: "sand-gold",
    name: "轻砂金",
    colors: ["#19162B", "#464161", "#6247EF", "#C9B79C", "#F6F3EC"],
    lockColor: "#6247EF",
  },
  {
    id: "twilight-violet",
    name: "暮光紫",
    colors: ["#161533", "#403578", "#6247EF", "#D5A6FF", "#FFF0FB"],
    lockColor: "#6247EF",
  },
  {
    id: "espresso-cream",
    name: "焦糖拿铁",
    colors: ["#1C1512", "#59382B", "#B86B43", "#DFB391", "#FAF3EB"],
    lockColor: "#B86B43",
  },
  {
    id: "aurora-cyan",
    name: "极光冰青",
    colors: ["#0B1720", "#133E52", "#00A2C7", "#7CE2FE", "#EDF9FF"],
    lockColor: "#00A2C7",
  },
  {
    id: "sakura-mist",
    name: "樱雾玫瑰",
    colors: ["#26141C", "#6E2B48", "#E5538B", "#F9A8C9", "#FFF1F7"],
    lockColor: "#E5538B",
  },
  {
    id: "editorial-ink",
    name: "刊物朱红",
    colors: ["#141413", "#3B3936", "#D93D26", "#E8A598", "#F7F4EE"],
    lockColor: "#D93D26",
  },
];

export function normalizeHex(raw: string): string | null {
  const clean = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const expanded = clean
      .split("")
      .map((c) => c + c)
      .join("");
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  return null;
}

export function oklchToSafeHex(l: number, c: number, h: number): string {
  const clamped = clampChroma(
    {
      mode: "oklch",
      l: Math.max(0.06, Math.min(0.98, l)),
      c: Math.max(0, Math.min(0.32, c)),
      h: ((h % 360) + 360) % 360,
    },
    "oklch",
  );
  return (formatHex(clamped) || "#6247EF").toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex) || "#6247EF";
  const parsed = toRgb(parse(norm));
  if (!parsed) return { r: 98, g: 71, b: 239 };
  return {
    r: Math.round(Math.max(0, Math.min(1, parsed.r)) * 255),
    g: Math.round(Math.max(0, Math.min(1, parsed.g)) * 255),
    b: Math.round(Math.max(0, Math.min(1, parsed.b)) * 255),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp01 = (n: number) => Math.max(0, Math.min(255, Math.round(n))) / 255;
  return (formatHex({ mode: "rgb", r: clamp01(r), g: clamp01(g), b: clamp01(b) }) || "#000000").toUpperCase();
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const norm = normalizeHex(hex) || "#6247EF";
  const hsv = toHsv(parse(norm));
  return {
    h: Math.round(hsv?.h ?? 0),
    s: Math.round((hsv?.s ?? 0) * 100),
    v: Math.round((hsv?.v ?? 0) * 100),
  };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const val = Math.max(0, Math.min(100, v)) / 100;
  return (formatHex({ mode: "hsv", h: hue, s: sat, v: val }) || "#000000").toUpperCase();
}

export function isLightHex(hex: string): boolean {
  const ok = toOklch(parse(normalizeHex(hex) || "#6247EF"));
  return (ok?.l ?? 0.5) > 0.68;
}

export function getContrastRatio(fg: string, bg: string): number {
  const a = normalizeHex(fg);
  const b = normalizeHex(bg);
  if (!a || !b) return 1;
  return Number(wcagContrast(a, b).toFixed(2));
}

export function generateOklchHarmony(
  anchorHex: string,
  harmony: PaletteHarmony,
  count = 5,
): string[] {
  const ok = toOklch(parse(normalizeHex(anchorHex) || "#6247EF"));
  const h = ok?.h ?? 275;
  const baseC = Math.max(0.08, Math.min(0.24, ok?.c ?? 0.18));

  const hueOffsetsByMode: Record<PaletteHarmony, number[]> = {
    monochrome: [-6, -2, 0, 4, 8],
    analogous: [-26, -12, 0, 18, 30],
    complementary: [-8, 172, 0, 180, 12],
    split: [-12, 150, 0, 210, 18],
    triadic: [-10, 118, 0, 238, 14],
  };

  const lightnessCurve = [0.2, 0.38, 0.58, 0.76, 0.94];
  const chromaCurve = [baseC * 0.45, baseC * 0.78, baseC * 1.05, baseC * 0.65, baseC * 0.18];
  const offsets = hueOffsetsByMode[harmony];

  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const idx = Math.min(4, Math.round(t * 4));
    const l = lightnessCurve[idx]!;
    const c = chromaCurve[idx]!;
    const hue = h + offsets[idx]!;
    out.push(oklchToSafeHex(l, c, hue));
  }
  return out;
}

const HARMONY_CYCLE: PaletteHarmony[] = [
  "analogous",
  "split",
  "complementary",
  "triadic",
  "monochrome",
];

export function shufflePalettePreservingLocks(
  colors: string[],
  lockedColors: string[],
  seedShift = 42,
): string[] {
  if (colors.length === 0) return [...BUILTIN_PALETTES[0]!.colors];
  const lockSet = new Set(lockedColors.map((c) => c.toUpperCase()));
  const anchorHex = lockedColors[0] || colors[Math.floor(colors.length / 2)] || "#6247EF";
  const ok = toOklch(parse(normalizeHex(anchorHex) || "#6247EF"));
  const shiftedAnchor =
    lockedColors.length > 0
      ? anchorHex
      : oklchToSafeHex(0.58, Math.max(0.12, ok?.c ?? 0.18), ((ok?.h ?? 260) + seedShift) % 360);

  const harmony = HARMONY_CYCLE[Math.abs(Math.round(seedShift)) % HARMONY_CYCLE.length]!;
  const generated = generateOklchHarmony(shiftedAnchor, harmony, colors.length);

  return colors.map((c, idx) => {
    const upper = c.toUpperCase();
    if (lockSet.has(upper)) return upper;
    return generated[idx] || upper;
  });
}

export function generatePaletteBranches(
  baseColors: string[],
  lockedColors: string[],
  lockColor?: string,
  instruction = "",
  count = 3,
  seed = 0,
): { name: string; colors: string[]; lockColor: string; lockedColors: string[] }[] {
  const cleanCount = Math.max(1, Math.min(4, count));
  const preserved = [...new Set(lockedColors.map((c) => c.toUpperCase()))];
  const primary = (lockColor || preserved[0] || baseColors[2] || "#6247EF").toUpperCase();
  const restrained = /克制|低饱和|极简|安静|柔和/.test(instruction);
  const diversifyOthers = /其他|别的|换色|更换|替换|不同|撞色|丰富|对比/.test(instruction);
  const warmBias = /暖|阳光|复古|活力|橙|红|黄/.test(instruction);
  const coolBias = /冷|科技|清凉|未来|冰|蓝|青|绿/.test(instruction);
  const promptHueMap: Array<[RegExp, string]> = [
    [/紫|薰衣草|violet|purple/i, "#7C5CFF"],
    [/绿|薄荷|森|emerald|green/i, "#10B981"],
    [/蓝|海|晴空|blue/i, "#3B82F6"],
    [/青|湖蓝|cyan|teal/i, "#14B8A6"],
    [/红|朱红|珊瑚|red|coral/i, "#EF4444"],
    [/粉|玫红|pink|rose/i, "#EC4899"],
    [/黄|金|琥珀|yellow|gold/i, "#F59E0B"],
    [/橙|橘|落日|orange/i, "#FF7749"],
  ];
  const promptAnchor =
    instruction.match(/#[0-9a-f]{6}\b/i)?.[0]?.toUpperCase() ||
    promptHueMap.find(([re]) => re.test(instruction))?.[1];
  const effectivePrimary = (promptAnchor || primary).toUpperCase();

  const source = baseColors.length >= 3 ? baseColors : BUILTIN_PALETTES[0]!.colors;
  const lockSet = new Set(preserved);
  // When user says "保留紫色，其他更换", auto-preserve the primary slot and diversify all other slots!
  if (diversifyOthers && lockSet.size === 0) {
    const keepTarget =
      source.find((c) => c.toUpperCase() === primary) ||
      source[Math.floor(source.length / 2)] ||
      effectivePrimary;
    lockSet.add(keepTarget.toUpperCase());
  }

  const seedOffset = (seed % 6) * 35;

  const specs: {
    name: string;
    harmony: PaletteHarmony;
    chromaScale: number;
    hueNudge: number;
    multiHue?: number[];
  }[] = diversifyOthers
    ? [
        {
          name: restrained ? "多色克制撞色" : "保留主色 · 多彩撞色",
          harmony: "triadic",
          chromaScale: restrained ? 0.65 : 1.0,
          hueNudge: 0,
          multiHue: [145 + seedOffset, 205 + seedOffset, 0, 42 + seedOffset, 310 + seedOffset],
        },
        {
          name: "分裂互补 · 撞色",
          harmony: "split",
          chromaScale: restrained ? 0.62 : 0.96,
          hueNudge: 18 + seedOffset,
          multiHue: [160 + seedOffset, 225 + seedOffset, 0, 58 + seedOffset, 195 + seedOffset],
        },
        {
          name: "冷暖对撞 · 层次",
          harmony: "complementary",
          chromaScale: restrained ? 0.6 : 0.95,
          hueNudge: -18 + seedOffset,
          multiHue: [180 + seedOffset, 120 + seedOffset, 0, 35 + seedOffset, 210 + seedOffset],
        },
        {
          name: "柔和过渡 · 轻撞色",
          harmony: "analogous",
          chromaScale: restrained ? 0.54 : 0.82,
          hueNudge: 28 + seedOffset,
          multiHue: [30 + seedOffset, 75 + seedOffset, 0, 190 + seedOffset, 255 + seedOffset],
        },
      ]
    : [
        {
          name: restrained ? "邻近克制" : warmBias ? "暖调邻近" : "邻近和谐",
          harmony: "analogous",
          chromaScale: restrained ? 0.62 : 0.92,
          hueNudge: (warmBias ? 22 : coolBias ? -22 : 0) + seedOffset,
        },
        {
          name: restrained ? "低饱和撞色" : "分裂互补",
          harmony: "split",
          chromaScale: restrained ? 0.58 : 0.95,
          hueNudge: (warmBias ? 16 : coolBias ? -16 : 0) + seedOffset,
        },
        {
          name: restrained ? "单色秩序" : "三色张力",
          harmony: restrained ? "monochrome" : "triadic",
          chromaScale: restrained ? 0.55 : 0.9,
          hueNudge: seedOffset,
        },
        {
          name: restrained ? "沉静互补" : "高反差互补",
          harmony: "complementary",
          chromaScale: restrained ? 0.56 : 0.94,
          hueNudge: (warmBias ? -14 : coolBias ? 14 : 10) + seedOffset,
        },
      ];

  const primaryOk = toOklch(parse(normalizeHex(effectivePrimary) || "#6247EF"));

  return specs.slice(0, cleanCount).map((spec) => {
    const baseHue = primaryOk?.h ?? 275;
    const baseChroma = Math.max(0.11, Math.min(0.24, (primaryOk?.c ?? 0.18) * spec.chromaScale));
    const candidate = spec.multiHue
      ? source.map((_, i) => {
          const lightnessCurve = [0.24, 0.44, 0.58, 0.72, 0.9];
          const chromaCurve = [
            baseChroma * 0.72,
            baseChroma * 0.95,
            baseChroma,
            baseChroma * 0.88,
            baseChroma * 0.36,
          ];
          const slot = Math.min(4, Math.round((i / Math.max(1, source.length - 1)) * 4));
          const offset = spec.multiHue![slot] ?? 120;
          return oklchToSafeHex(lightnessCurve[slot]!, chromaCurve[slot]!, (baseHue + offset) % 360);
        })
      : generateOklchHarmony(
          oklchToSafeHex(primaryOk?.l ?? 0.58, baseChroma, (baseHue + spec.hueNudge + 360) % 360),
          spec.harmony,
          source.length,
        );
    const nextColors = source.map((c, idx) => {
      const upper = c.toUpperCase();
      if (lockSet.has(upper)) return upper;
      return candidate[idx] || upper;
    });
    return {
      name: spec.name,
      colors: nextColors,
      lockColor: nextColors.includes(primary)
        ? primary
        : nextColors[Math.min(2, nextColors.length - 1)]!,
      lockedColors: preserved.filter((c) => nextColors.includes(c)),
    };
  });
}

export function suggestAddedColor(colors: string[]): string {
  if (colors.length === 0) return "#6247EF";
  const last = toOklch(parse(normalizeHex(colors[colors.length - 1]!) || "#6247EF"));
  const nextL = (last?.l ?? 0.55) > 0.72 ? 0.42 : Math.min(0.86, (last?.l ?? 0.55) + 0.16);
  const nextH = ((last?.h ?? 260) + 28) % 360;
  return oklchToSafeHex(nextL, Math.max(0.09, last?.c ?? 0.14), nextH);
}

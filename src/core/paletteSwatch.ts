export const SWATCH_SCOPE = "目标色板色卡";

const HEX_RE = /^#[0-9a-f]{6}$/i;

export function describeHexColor(hex: string): string {
  const clean = hex.trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (s < 0.12) {
    if (l < 0.18) return "deep charcoal black";
    if (l < 0.42) return "dark slate gray";
    if (l < 0.72) return "neutral warm gray";
    if (l < 0.9) return "soft off-white";
    return "pure bright white";
  }

  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;

  const tone =
    l < 0.2
      ? "deep dark"
      : l < 0.38
        ? "rich dark"
        : l > 0.82
          ? "pale soft"
          : l > 0.68
            ? "bright pastel"
            : s > 0.65
              ? "vibrant"
              : "muted";

  const hueName =
    h < 15 || h >= 345
      ? "crimson red"
      : h < 35
        ? "warm terracotta orange"
        : h < 52
          ? "golden amber"
          : h < 68
            ? "warm yellow"
            : h < 105
              ? "olive lime green"
              : h < 150
                ? "forest pine green"
                : h < 178
                  ? "emerald teal green"
                  : h < 200
                    ? "cyan aqua"
                    : h < 230
                      ? "sky cobalt blue"
                      : h < 258
                        ? "deep royal indigo"
                        : h < 290
                          ? "violet purple"
                          : h < 325
                            ? "magenta orchid"
                            : "rose pink";

  return `${tone} ${hueName}`;
}

export function describePalette(colors: string[]): string[] {
  return [...new Set(colors.filter((c) => HEX_RE.test(c.trim())).slice(0, 6).map(describeHexColor))];
}

/**
 * Renders a pure 256x256 PNG color-swatch reference card (no text, no labels)
 * so multi-image models visually perceive exact target hues instead of relying
 * solely on hex strings. Returns undefined in headless/SSR environments.
 */
export function renderPaletteSwatchImage(colors: string[], accent?: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const valid = colors.filter((c) => HEX_RE.test(c.trim())).slice(0, 6);
  if (valid.length === 0) return undefined;

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;

  const normAccent = accent?.trim().toUpperCase();
  const weights = valid.map((c) => (normAccent && c.trim().toUpperCase() === normAccent ? 1.65 : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  // Render a soft continuous gradient color field instead of hard vertical bars
  // so multi-image models absorb target hues without leaking stripe/swatch-card geometry.
  const grad = ctx.createLinearGradient(0, 0, size, size);
  let cursor = 0;
  for (let i = 0; i < valid.length; i++) {
    const share = weights[i]! / totalWeight;
    const mid = Math.min(1, Math.max(0, cursor + share * 0.5));
    grad.addColorStop(i === 0 ? 0 : i === valid.length - 1 ? 1 : mid, valid[i]!);
    cursor += share;
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const dataUrl = canvas.toDataURL("image/png");
  return dataUrl.startsWith("data:image/png;base64,") ? dataUrl : undefined;
}

export function buildSwatchReference(
  colors: string[],
  accent?: string,
): { image: string; scope: string; required: boolean } | undefined {
  const image = renderPaletteSwatchImage(colors, accent);
  if (!image) return undefined;
  return { image, scope: SWATCH_SCOPE, required: false };
}

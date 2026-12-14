// Pure layout geometry. The renderer owns image markup, text shaping and color.
export type PosterLayout = "hero" | "ticket" | "split" | "grid";
export const variants = ["classic", "center", "reverse", "inset"] as const;
export type LayoutVariant = typeof variants[number];
export const variantNames: Record<LayoutVariant, string> = {
  classic: "经典左排", center: "居中聚焦", reverse: "反向分区", inset: "留白窄栏",
};

// Baselines and image proportions vary by family. Index 0 keeps existing drafts.
const baselines = {
  hero: [0.64, 0.51, 0.7, 0.58],
  ticket: [0.59, 0.64, 0.56, 0.6],
  split: [0.46, 0.55, 0.5, 0.61],
  grid: [0.74, 0.69, 0.72, 0.66],
};

export function posterGeometry(
  width: number, height: number, layout: PosterLayout, variant: LayoutVariant = "classic",
  typography?: "balanced" | "compact" | "display",
) {
  const i = Math.max(0, variants.indexOf(variant));
  const center = variant === "center";
  const reverse = variant === "reverse";
  const inset = variant === "inset";
  const split = layout === "split";
  const round = Math.round;
  const compact = typography === "compact";
  const ctaY = height - 108;
  const baseline = baselines[layout]?.[i] ?? baselines.hero[0]!;
  const titleY = Math.min(ctaY - 84, round(height * (baseline +
    (typography === "display" ? 0.055 : compact ? 0.025 : 0))));
  const ticketH = round(height * [0.36, 0.4, 0.3, 0.32][i]!);
  const gridH = Math.min(round(height * 0.48), titleY - (height < 600 ? 223 : 272));
  const gridW = round(width * [0.54, 0.44, 0.52, 0.6][i]!);
  const gridX = reverse ? width - 44 - gridW : 44;
  const tileX = reverse ? 44 : i === 0 ? round(width * 0.62) : gridX + gridW + 16;
  const tileW = i === 0 ? round(width * 0.32) : width - 104 - gridW;
  const splitW = round(width * [0.46, 0.4, 0.46, 0.43][i]!);
  const splitX = reverse ? 40 : round(width * [0.48, 0.54, 0.48, 0.51][i]!);
  const margin = inset ? round(width * 0.13) : 52;
  const left = split ? (reverse ? splitX + splitW + 24 : 48) : margin;
  const right = split ? (reverse ? width - 48 : splitX - 24) : width - margin;
  const titleX = center ? (left + right) / 2 : reverse ? right : left;
  const anchor = center ? "middle" : reverse ? "end" : "start";
  const textWidth = right - left;
  const ctaW = i === 0
    ? split ? round(width * 0.38) : compact ? round(width * 0.53) : width - 96
    : round(textWidth * (inset ? 0.72 : center ? 0.83 : 0.91));
  const ctaX = center ? titleX - ctaW / 2 : reverse ? right - ctaW : i === 0 ? 48 : left;
  const top = layout === "ticket" ? ticketH + 56 : layout === "grid" ? gridH + 146 : 118;
  return {
    titleX, titleY, textWidth, anchor, top, ctaX, ctaY, ctaW,
    gridX, gridW, gridH, tileX, tileW, ticketH, splitX, splitW,
  };
}

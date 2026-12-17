import type { ArtworkSpec, CanvasNode, CrossMixSlot, DirectionItem } from "./types.ts";
import {
  buildFullLayerColors,
  collectLockedHexes,
  enforceArtworkContrast,
  isHexLocked,
  lockImageAtmosphere,
} from "./artworkQuality.ts";
import {
  meanColorDistance, MIN_DIRECTION_DISTANCE,
} from "../features/exploration/guardrail.ts";

type Layout = ArtworkSpec["layout"];

// Reserve valid model choices before filling gaps. Later valid choices must not be
// displaced by an earlier missing choice. Repeat only once all allowed layouts are used.
export function planLayouts(
  allowed: Layout[],
  count: number,
  proposals?: { layout?: Layout }[] | null,
) {
  const pool = [...new Set(allowed)];
  if (!pool.length) throw new Error("请至少选择一种版式");
  const result: Layout[] = [];
  for (let start = 0; start < count; start += pool.length) {
    const available = new Set(pool);
    const choices = Array.from({ length: Math.min(count - start, pool.length) }, (_, i) => {
      const proposal = proposals?.[start + i]?.layout;
      return proposal && available.delete(proposal) ? proposal : undefined;
    });
    const rest = [...available];
    result.push(...choices.map((choice) => choice ?? rest.shift()!));
  }
  return result;
}

export function captureDirection(node: CanvasNode, idx: number): CrossMixSlot | undefined {
  const dir = node.directions?.[idx];
  if (!dir) return;
  const lockedColors = [...collectLockedHexes(dir.locks?.lockColor, dir.locks?.lockedColors)];
  return {
    ...(lockedColors.length ? { lockedColors } : {}),
    nodeId: node.id,
    directionId: dir.id,
    version: dir.version ?? 1,
    label: dir.label,
    concept: dir.concept,
    artwork: dir.artwork,
  };
}
export function sameDirection(slot: CrossMixSlot | undefined, nodeId: number, dir: DirectionItem) {
  return (
    slot?.nodeId === nodeId && slot.directionId === dir.id && slot.version === (dir.version ?? 1)
  );
}
export function sourceLabel(slot: CrossMixSlot) {
  return "#" + slot.nodeId + " · " + slot.label + " v" + slot.version;
}
function palette(art: ArtworkSpec) {
  return { bg: art.layerColors?.bg || art.bg, accent: art.accent };
}

export function similarPalette(a: ArtworkSpec, b: ArtworkSpec) {
  return meanColorDistance(["bg", "accent"], palette(a), palette(b)) < MIN_DIRECTION_DISTANCE;
}

export function checkArtworkText(art: ArtworkSpec, fixed: (hex: string) => boolean) {
  return enforceArtworkContrast(art, fixed);
}

interface MixPlan {
  artwork: ArtworkSpec;
  note?: string;
  blocked?: string;
}

export function planArtworkMix(layout: CrossMixSlot, color: CrossMixSlot): MixPlan {
  const art = layout.artwork;
  const paint = color.artwork;
  if (layout.nodeId === color.nodeId && layout.directionId === color.directionId &&
      layout.version === color.version) return { artwork: { ...art } };

  // Preserve the layout's locked roles, including colors inherited from defaults.
  const fixed = isHexLocked(collectLockedHexes(undefined, layout.lockedColors));
  let preserved = false;
  const keep = (original: string, replacement: string) => {
    if (!fixed(original)) return replacement;
    preserved = true;
    return original;
  };
  const bg = keep(palette(art).bg, palette(paint).bg);
  const fg = keep(art.fg, paint.fg);
  const accent = keep(art.accent, paint.accent);
  const layerColors = buildFullLayerColors(
    art,
    { bg, fg, accent, layerColors: paint.layerColors },
    keep,
  );
  const colors = [...paint.colors];
  art.colors.forEach((hex, i) => {
    if (fixed(hex)) {
      preserved = true;
      if (i < colors.length) colors[i] = hex;
      else colors.push(hex);
    }
  });
  const mixed = lockImageAtmosphere(
    {
      ...art,
      bg,
      fg,
      accent,
      colors,
      layerColors,
      iconTint: art.iconColorMode ? keep(art.iconTint || art.accent, accent) : art.iconTint,
    },
    art,
  );
  const checked = art.mode === "visual"
    ? { artwork: mixed, conflicts: [], contrastFixes: 0 }
    : enforceArtworkContrast(mixed, fixed);
  if (checked.conflicts.length) {
    return { artwork: checked.artwork, blocked: "锁定文字与背景对比度低于 4.5:1，请换一组配色或版式。" };
  }
  const note = [
    mixed.atmosphereLocked && "已锁图片氛围",
    preserved && "已保留版式锁定色",
    checked.contrastFixes && "已校验对比度",
    similarPalette(art, checked.artwork) && "底色和强调色与原版式接近",
  ].filter(Boolean).join(" · ");
  return { artwork: checked.artwork, note };
}

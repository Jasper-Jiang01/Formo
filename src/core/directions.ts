import type { ArtworkSpec, CanvasNode, CrossMixSlot, DirectionItem } from "./types.ts";
import { normalizeHex } from "../features/exploration/colorUtils.ts";
import {
  meanColorDistance, MIN_DIRECTION_DISTANCE, repairTokenContrast,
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
  const lockedColors = [...new Set([dir.locks?.lockColor, ...(dir.locks?.lockedColors ?? [])]
    .map((hex) => normalizeHex(hex ?? "")).filter((hex): hex is string => !!hex))];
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
  const layers = art.layerColors ?? {};
  const colors: Record<string, string> = { bg: layers.bg || art.bg, fg: art.fg };
  if (layers.title) colors.title = layers.title;
  if (layers.sub) colors.sub = layers.sub;
  const text = Object.keys(colors).filter((id) => id !== "bg");
  const { tokenMap, contrastFixes, conflicts } = repairTokenContrast(
    [{ id: "bg", role: "canvas_bg" }, ...text.map((id) => ({ id, role: "text" as const, on: "bg" }))],
    colors, 4.5, new Set(text.filter((id) => fixed(colors[id]!))),
  );
  const layerColors = { ...layers };
  if (layers.title) layerColors.title = tokenMap.title!;
  if (layers.sub) layerColors.sub = tokenMap.sub!;
  return { artwork: { ...art, fg: tokenMap.fg!, layerColors }, contrastFixes, conflicts };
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
  const locks = new Set(layout.lockedColors);
  const fixed = (hex: string) => locks.has(normalizeHex(hex) ?? "");
  let preserved = false;
  const keep = (original: string, replacement: string) => {
    if (!fixed(original)) return replacement;
    preserved = true;
    return original;
  };
  const bg = keep(palette(art).bg, palette(paint).bg);
  const fg = keep(art.fg, paint.fg);
  const accent = keep(art.accent, paint.accent);
  const layerColors = { ...paint.layerColors };
  if (layerColors.bg) layerColors.bg = bg;
  for (const key of ["title", "sub", "badge", "cta"] as const) {
    const text = key === "title" || key === "sub";
    const original = art.layerColors?.[key] || (text ? art.fg : art.accent);
    if (fixed(original)) {
      preserved = true;
      layerColors[key] = original;
    }
  }
  const colors = [...paint.colors];
  art.colors.forEach((hex, i) => {
    if (fixed(hex)) {
      preserved = true;
      if (i < colors.length) colors[i] = hex;
      else colors.push(hex);
    }
  });
  const mixed = {
    ...art, bg, fg, accent, colors, layerColors,
    iconTint: art.iconColorMode ? keep(art.iconTint || art.accent, accent) : art.iconTint,
  };
  const checked = art.mode === "visual"
    ? { artwork: mixed, conflicts: [], contrastFixes: 0 }
    : checkArtworkText(mixed, fixed);
  if (checked.conflicts.length) {
    return { artwork: checked.artwork, blocked: "锁定文字与背景对比度低于 4.5:1，请换一组配色或版式。" };
  }
  const note = [
    preserved && "已保留版式锁定色",
    checked.contrastFixes && "已调整文字对比度",
    similarPalette(art, checked.artwork) && "底色和强调色与原版式接近",
  ].filter(Boolean).join(" · ");
  return { artwork: checked.artwork, note };
}

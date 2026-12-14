import type { ArtworkSpec, CanvasNode, CrossMixSlot, DirectionItem } from "./types.ts";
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
  return {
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
export function mixArtwork(layout: CrossMixSlot, color: CrossMixSlot): ArtworkSpec {
  const art = layout.artwork,
    paint = color.artwork;
  if (
    layout.nodeId === color.nodeId &&
    layout.directionId === color.directionId &&
    layout.version === color.version
  )
    return { ...art };
  return {
    ...art,
    bg: paint.layerColors?.bg || paint.bg,
    fg: paint.fg,
    accent: paint.accent,
    colors: paint.colors,
    layerColors: { ...paint.layerColors },
    iconTint: art.iconColorMode ? paint.accent : art.iconTint,
  };
}

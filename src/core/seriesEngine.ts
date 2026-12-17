import type { ArtworkSpec } from "./types.ts";
import { ensureContrast } from "../features/exploration/colorUtils.ts";

export type SeriesFormatId = "poster" | "square" | "banner" | "story";

export interface SeriesFormatSpec {
  id: SeriesFormatId;
  label: string;
  ratio: "3:4" | "1:1" | "16:9" | "9:16";
  usage: string;
  adaptLayout: (baseLayout: ArtworkSpec["layout"]) => ArtworkSpec["layout"];
}

export const SERIES_FORMATS: readonly SeriesFormatSpec[] = [
  {
    id: "poster",
    label: "主海报",
    ratio: "3:4",
    usage: "主视觉 · 活动主海报",
    adaptLayout: (base) => base,
  },
  {
    id: "square",
    label: "社媒方图",
    ratio: "1:1",
    usage: "小红书 · 电商主图",
    adaptLayout: (base) => (base === "split" ? "grid" : base === "hero" ? "ticket" : base),
  },
  {
    id: "banner",
    label: "活动横幅",
    ratio: "16:9",
    usage: "网页 Banner · 公众号头图",
    adaptLayout: () => "split",
  },
  {
    id: "story",
    label: "竖版快拍",
    ratio: "9:16",
    usage: "手机海报 · 朋友圈封面",
    adaptLayout: () => "hero",
  },
] as const;

export interface SeriesItem {
  id: SeriesFormatId;
  label: string;
  ratio: "3:4" | "1:1" | "16:9" | "9:16";
  usage: string;
  locked: boolean;
  artwork: ArtworkSpec;
}

export interface SeriesSyncPatch {
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
  palette?: {
    bg: string;
    fg: string;
    accent: string;
    colors: string[];
  };
}

/**
 * Generates a 4-format responsive visual series from a single base ArtworkSpec.
 * Adapts layout geometry per aspect ratio (not blind cropping) and preserves contrast.
 */
export function generateSeriesFromArtwork(base: ArtworkSpec): SeriesItem[] {
  const safeFg = ensureContrast(base.fg, base.bg, 4.5).hex;
  return SERIES_FORMATS.map((fmt) => ({
    id: fmt.id,
    label: fmt.label,
    ratio: fmt.ratio,
    usage: fmt.usage,
    locked: false,
    artwork: {
      ...base,
      fg: safeFg,
      ratio: fmt.ratio,
      layout: fmt.adaptLayout(base.layout),
    },
  }));
}

/**
 * Applies a live-linked update (copy or palette) to all UNLOCKED items in the series.
 * Locked items remain untouched so users can freeze a specific format (e.g. Banner).
 */
export function syncSeriesItems(items: SeriesItem[], patch: SeriesSyncPatch): SeriesItem[] {
  return items.map((item) => {
    if (item.locked) return item;
    const nextBg = patch.palette?.bg ?? item.artwork.bg;
    const rawFg = patch.palette?.fg ?? item.artwork.fg;
    const nextFg = ensureContrast(rawFg, nextBg, 4.5).hex;
    return {
      ...item,
      artwork: {
        ...item.artwork,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.sub !== undefined ? { sub: patch.sub } : {}),
        ...(patch.badge !== undefined ? { badge: patch.badge } : {}),
        ...(patch.cta !== undefined ? { cta: patch.cta } : {}),
        ...(patch.palette
          ? {
              bg: nextBg,
              fg: nextFg,
              accent: patch.palette.accent,
              colors: [...patch.palette.colors],
            }
          : {}),
      },
    };
  });
}

/**
 * Toggles lock state for a single format in the series.
 */
export function toggleSeriesItemLock(items: SeriesItem[], id: SeriesFormatId): SeriesItem[] {
  return items.map((item) => (item.id === id ? { ...item, locked: !item.locked } : item));
}

/**
 * Re-syncs a series when its upstream node (mix / edit / generate) updates.
 * Preserves locked items verbatim and refreshes unlocked items from the new upstream artwork.
 */
export function syncSeriesFromUpstream(
  existing: SeriesItem[] | undefined,
  upstreamBase: ArtworkSpec,
): SeriesItem[] {
  const fresh = generateSeriesFromArtwork(upstreamBase);
  if (!existing?.length) return fresh;
  const byId = new Map(existing.map((item) => [item.id, item]));
  return fresh.map((nextItem) => {
    const prev = byId.get(nextItem.id);
    if (prev?.locked) return prev;
    return nextItem;
  });
}

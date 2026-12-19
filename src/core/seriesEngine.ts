import { fingerprintParts, fnv1aHash } from "./inputSignature.ts";
import type { ArtworkSpec, CanvasNode, CanvasEdge } from "./types.ts";
import { ensureContrast } from "../features/exploration/colorUtils.ts";

export type SeriesFormatId = "poster" | "square" | "banner" | "story";
export type SeriesExtendMode = "poster" | "visual";

export type SeriesLayoutPriority = "title" | "visual" | "balanced";

export interface SeriesPaletteTheme {
  id: string;
  label: string;
  dot: string;
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
}

export const SERIES_PALETTE_THEMES: readonly SeriesPaletteTheme[] = [
  {
    id: "sunset",
    label: "日落",
    dot: "#FF6B4A",
    bg: "#261421",
    fg: "#FFF4E8",
    accent: "#FF6B4A",
    colors: ["#261421", "#5B213A", "#FF6B4A", "#FFBE5C", "#FFF4E8"],
  },
  {
    id: "deepsea",
    label: "深海",
    dot: "#5B8DEF",
    bg: "#0A1B47",
    fg: "#F0F6FF",
    accent: "#5B8DEF",
    colors: ["#0A1B47", "#193678", "#5B8DEF", "#7AD3F6", "#F0F6FF"],
  },
  {
    id: "lime",
    label: "青柠",
    dot: "#B8F142",
    bg: "#121B12",
    fg: "#F4FFE0",
    accent: "#B8F142",
    colors: ["#121B12", "#22361F", "#B8F142", "#6EE7B7", "#F4FFE0"],
  },
] as const;

export const SERIES_LAYOUT_PRIORITIES: readonly {
  id: SeriesLayoutPriority;
  label: string;
  typography: "display" | "compact" | "balanced";
}[] = [
  { id: "title", label: "标题优先", typography: "display" },
  { id: "visual", label: "视觉优先", typography: "compact" },
  { id: "balanced", label: "信息平衡", typography: "balanced" },
] as const;

export interface SeriesFormatSpec {
  id: SeriesFormatId;
  label: string;
  ratio: "3:4" | "1:1" | "16:9" | "9:16";
  usage: string;
  adaptLayout: (
    baseLayout: ArtworkSpec["layout"],
    priority?: SeriesLayoutPriority,
  ) => ArtworkSpec["layout"];
}

export const SERIES_FORMATS: readonly SeriesFormatSpec[] = [
  {
    id: "poster",
    label: "主海报",
    ratio: "3:4",
    usage: "主视觉 · 活动主海报",
    adaptLayout: (base, priority) => {
      if (priority === "title") return "split";
      if (priority === "visual") return "hero";
      if (priority === "balanced") return "ticket";
      return base;
    },
  },
  {
    id: "square",
    label: "方形封面",
    ratio: "1:1",
    usage: "社媒封面 · 电商主图",
    adaptLayout: (base, priority) => {
      if (priority === "title") return "grid";
      if (priority === "visual") return "hero";
      if (priority === "balanced") return "ticket";
      return base === "split" ? "grid" : base === "hero" ? "ticket" : base;
    },
  },
  {
    id: "banner",
    label: "活动横幅",
    ratio: "16:9",
    usage: "网页 Banner · 活动横幅",
    adaptLayout: () => "split",
  },
  {
    id: "story",
    label: "竖版快拍",
    ratio: "9:16",
    usage: "手机海报 · 朋友圈封面",
    adaptLayout: (_base, priority) => (priority === "title" ? "split" : "hero"),
  },
] as const;

export interface SeriesItem {
  id: SeriesFormatId;
  label: string;
  ratio: "3:4" | "1:1" | "16:9" | "9:16";
  usage: string;
  /** Full lock: freezes copy, palette, and layout for this format */
  locked: boolean;
  /** Dimension lock: freezes only this format's palette while still syncing copy & layout */
  lockedPalette?: boolean;
  artwork: ArtworkSpec;
}

export interface SeriesSyncPatch {
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
  layoutPriority?: SeriesLayoutPriority;
  palette?: {
    bg: string;
    fg: string;
    accent: string;
    colors: string[];
  };
}

/**
 * Generates a 4-format responsive campaign series from a single base ArtworkSpec.
 * - `mode: "poster"` (default): promotes into structured poster mode with WCAG 4.5:1 contrast.
 * - `mode: "visual"`: strictly preserves pure visual mode (NEVER overlays title/sub/badge/cta).
 */
export function generateSeriesFromArtwork(
  base: ArtworkSpec,
  options?: { mode?: SeriesExtendMode },
): SeriesItem[] {
  const extendMode: SeriesExtendMode = options?.mode ?? "poster";
  const safeFg = ensureContrast(base.fg, base.bg, 4.5).hex;
  const { nativeSize: _dropNativeSize, ...structuredBase } = base;

  if (extendMode === "visual") {
    return SERIES_FORMATS.map((fmt) => ({
      id: fmt.id,
      label: fmt.label,
      ratio: fmt.ratio,
      usage: fmt.usage,
      locked: false,
      lockedPalette: false,
      artwork: {
        ...structuredBase,
        mode: "visual",
        fg: safeFg,
        ratio: fmt.ratio,
        layout: "hero",
        imageCrop: structuredBase.imageCrop ?? "cover",
        title: "",
        sub: "",
        badge: "",
        cta: "",
      },
    }));
  }

  return SERIES_FORMATS.map((fmt) => ({
    id: fmt.id,
    label: fmt.label,
    ratio: fmt.ratio,
    usage: fmt.usage,
    locked: false,
    lockedPalette: false,
    artwork: {
      ...structuredBase,
      mode: "poster",
      fg: safeFg,
      ratio: fmt.ratio,
      layout: fmt.adaptLayout(base.layout),
    },
  }));
}

/**
 * Applies a live-linked update (copy, layout priority, or palette) to all UNLOCKED items.
 * - Full-locked items (`locked: true`) remain completely untouched.
 * - Palette-locked items (`lockedPalette: true`) keep their own palette while still syncing copy/layout.
 */
export function syncSeriesItems(items: SeriesItem[], patch: SeriesSyncPatch): SeriesItem[] {
  const fmtById = new Map(SERIES_FORMATS.map((f) => [f.id, f]));
  const priorityMeta = patch.layoutPriority
    ? SERIES_LAYOUT_PRIORITIES.find((p) => p.id === patch.layoutPriority)
    : undefined;

  return items.map((item) => {
    if (item.locked) return item;
    const applyPalette = Boolean(patch.palette && !item.lockedPalette);
    const nextBg = applyPalette ? patch.palette!.bg : item.artwork.bg;
    const rawFg = applyPalette ? patch.palette!.fg : item.artwork.fg;
    const nextFg = ensureContrast(rawFg, nextBg, 4.5).hex;
    const fmt = fmtById.get(item.id);

    const isVisualOnly = item.artwork.mode === "visual";
    return {
      ...item,
      artwork: {
        ...item.artwork,
        mode: isVisualOnly ? "visual" : "poster",
        ...(!isVisualOnly && patch.title !== undefined ? { title: patch.title } : {}),
        ...(!isVisualOnly && patch.sub !== undefined ? { sub: patch.sub } : {}),
        ...(!isVisualOnly && patch.badge !== undefined ? { badge: patch.badge } : {}),
        ...(!isVisualOnly && patch.cta !== undefined ? { cta: patch.cta } : {}),
        ...(!isVisualOnly && patch.layoutPriority && fmt
          ? {
              layout: fmt.adaptLayout(item.artwork.layout, patch.layoutPriority),
              typography: priorityMeta?.typography ?? item.artwork.typography,
            }
          : {}),
        ...(applyPalette && patch.palette
          ? {
              bg: nextBg,
              fg: nextFg,
              accent: patch.palette.accent,
              colors: [...patch.palette.colors],
              layerColors: undefined,
            }
          : {}),
      },
    };
  });
}

/**
 * Toggles full lock state for a single format in the series.
 */
export function toggleSeriesItemLock(items: SeriesItem[], id: SeriesFormatId): SeriesItem[] {
  return items.map((item) => (item.id === id ? { ...item, locked: !item.locked } : item));
}

/**
 * Toggles dimension-level palette lock for a single format (e.g. "锁定横幅配色").
 */
export function toggleSeriesItemPaletteLock(items: SeriesItem[], id: SeriesFormatId): SeriesItem[] {
  return items.map((item) =>
    item.id === id ? { ...item, lockedPalette: !item.lockedPalette } : item,
  );
}

/**
 * Re-syncs a series when its upstream node (mix / edit / generate) updates.
 * Preserves full-locked items verbatim, and preserves palette on palette-locked items.
 */
export function syncSeriesFromUpstream(
  existing: SeriesItem[] | undefined,
  upstreamBase: ArtworkSpec,
  options?: { mode?: SeriesExtendMode },
): SeriesItem[] {
  const inferredMode: SeriesExtendMode =
    options?.mode ??
    (existing?.length && existing.every((i) => i.artwork.mode === "visual") ? "visual" : "poster");
  const fresh = generateSeriesFromArtwork(upstreamBase, { mode: inferredMode });
  if (!existing?.length) return fresh;
  const byId = new Map(existing.map((item) => [item.id, item]));
  return fresh.map((nextItem) => {
    const prev = byId.get(nextItem.id);
    if (!prev) return nextItem;
    if (prev.locked) return prev;
    if (prev.lockedPalette) {
      return {
        ...nextItem,
        lockedPalette: true,
        artwork: {
          ...nextItem.artwork,
          bg: prev.artwork.bg,
          fg: ensureContrast(prev.artwork.fg, prev.artwork.bg, 4.5).hex,
          accent: prev.artwork.accent,
          colors: [...prev.artwork.colors],
          layerColors: prev.artwork.layerColors ? { ...prev.artwork.layerColors } : undefined,
        },
      };
    }
    return nextItem;
  });
}

// Memoize immutable artwork so panning and unrelated edits never re-hash image data.
const artworkStamps = new WeakMap<ArtworkSpec, string>();
export function artworkStamp(art: ArtworkSpec): string {
  const cached = artworkStamps.get(art);
  if (cached) return cached;
  const { image, ...layers } = art;
  const stamp = fingerprintParts([fnv1aHash(image ?? ""), JSON.stringify(layers)]);
  artworkStamps.set(art, stamp);
  return stamp;
}

export function seriesSource(node: CanvasNode, nodes: CanvasNode[], edges: CanvasEdge[]) {
  const incoming = edges.filter((edge) => edge.to === node.id);
  if (incoming.length !== 1) return;
  const src = nodes.find((n) => n.id === incoming[0]?.from);
  if (!src || src.disabled || src.stale || src.status === "running" || src.status === "error") return;
  const dir = src.directions?.[src.keepIdx ?? 0];
  const artwork = src.artwork ?? (dir?.error ? undefined : dir?.artwork);
  if (!artwork) return;
  return { src, artwork, stamp: fingerprintParts([src.id, dir?.id, dir?.version, artworkStamp(artwork)]) };
}

// Both the card and downstream mockups consume the same persisted set of sizes.
export function syncSeriesInputs(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  if (!nodes.some((n) => n.kind === "series")) return nodes;
  let changed = false;
  const next = nodes.map((n): CanvasNode => {
    if (n.kind !== "series" || n.disabled) return n;
    const source = seriesSource(n, nodes, edges);
    if (!source) {
      if (!n.seriesItems?.length || n.stale || (!n.seriesSourceStamp && !edges.some((edge) => edge.to === n.id))) return n;
      changed = true;
      return { ...n, stale: true, status: "stale" };
    }
    if (n.seriesSourceStamp === source.stamp && n.seriesItems?.length && !n.stale) return n;
    changed = true;
    const keep = n.seriesItems?.length && (n.seriesSourceStamp === source.stamp || (!n.seriesSourceStamp && !n.stale));
    return {
      ...n, seriesSourceStamp: source.stamp, stale: false, status: "ready",
      seriesItems: keep ? n.seriesItems : syncSeriesFromUpstream(n.seriesItems, source.artwork, {
        mode: source.artwork.mode === "visual" ? "visual" : "poster",
      }),
    };
  });
  return changed ? next : nodes;
}

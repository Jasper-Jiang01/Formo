import type { ArtworkSpec, CanvasEdge, CanvasNode } from "./types.ts";
import {
  buildSwatchReference,
  describeHexColor,
  describePalette,
  SWATCH_SCOPE,
} from "./paletteSwatch.ts";
export { describeHexColor } from "./paletteSwatch.ts";

export interface MixCandidate {
  key: string;
  nodeId: number;
  kind: "generate" | "palette" | "asset" | "style" | "edit";
  label: string;
  shortLabel: string;
  artwork?: ArtworkSpec;
  bg?: string;
  fg?: string;
  accent?: string;
  colors?: string[];
  moodTags?: string[];
  image?: string;
  extraImages?: string[];
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
  idea?: string;
}

export interface ResolvedMixPicks {
  layout?: string;
  palette?: string;
  image?: string;
  copy?: string;
}

export interface MixGenerationSpec {
  sourceImage?: string;
  styleImages: { image: string; scope: string; required: boolean }[];
  ratio: string;
  isVisual: boolean;
  prompt: string;
  reason: string;
  resolved: ResolvedMixPicks;
  fallbackArtwork?: ArtworkSpec;
}

function contrastInkFor(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#F5F7FF";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.62 ? "#18181B" : "#F5F7FF";
}

function assetVisualArtwork(src: CanvasNode): ArtworkSpec {
  const colors = src.analyzedColors ?? [];
  const bg = colors[0] || "#161615";
  return {
    mode: "visual",
    layout: "hero",
    ratio: src.analyzedRatio || "1:1",
    bg,
    fg: contrastInkFor(bg),
    accent: src.analyzedLock || colors[2] || "#8B74FF",
    colors,
    image: src.image,
    nativeSize: src.analyzedSize,
    title: "",
    sub: "",
    badge: "",
    cta: "",
  };
}

export function collectMixCandidates(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  mixNodeId: number,
): MixCandidate[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const result: MixCandidate[] = [];
  for (const edge of edges) {
    if (edge.to !== mixNodeId) continue;
    const src = byId.get(edge.from);
    if (!src || src.disabled) continue;

    if (src.kind === "generate" && src.directions?.length) {
      for (const dir of src.directions) {
        if (!dir.artwork) continue;
        result.push({
          key: `gen:${src.id}:${dir.id}`,
          nodeId: src.id,
          kind: "generate",
          label: `${dir.label} · ${dir.concept}`,
          shortLabel: `${dir.label} ${dir.concept}`,
          artwork: dir.artwork,
          bg: dir.artwork.bg,
          fg: dir.artwork.fg,
          accent: dir.artwork.accent,
          colors: dir.artwork.colors,
          image: dir.artwork.image,
          title: dir.artwork.title,
          sub: dir.artwork.sub,
          badge: dir.artwork.badge,
          cta: dir.artwork.cta,
          idea: dir.artwork.idea,
        });
      }
    } else if (src.kind === "palette" && src.colors?.length) {
      const bg = src.colors[0] || "#12162E";
      result.push({
        key: `pal:${src.id}`,
        nodeId: src.id,
        kind: "palette",
        label: `配色 · ${src.name || "自定色板"}`,
        shortLabel: src.name || "色板",
        bg,
        fg: contrastInkFor(bg),
        accent: src.lockColor || src.colors[2] || src.colors[0] || "#8B74FF",
        colors: src.colors,
      });
    } else if (src.kind === "asset" && src.image) {
      const bg = src.analyzedColors?.[0];
      result.push({
        key: `asset:${src.id}`,
        nodeId: src.id,
        kind: "asset",
        label: `参考 · ${src.name || "参考图"}`,
        shortLabel: src.name || "参考图",
        artwork: assetVisualArtwork(src),
        image: src.image,
        bg,
        fg: bg ? contrastInkFor(bg) : undefined,
        accent: src.analyzedLock || src.analyzedColors?.[2],
        colors: src.analyzedColors,
        moodTags: src.analyzedMoodTags,
      });
    } else if (src.kind === "style" && (src.images?.length || src.tags?.length)) {
      const firstImg = src.images?.[0];
      result.push({
        key: `style:${src.id}`,
        nodeId: src.id,
        kind: "style",
        label: `情绪板 · ${src.name || "风格组"}`,
        shortLabel: src.name || "情绪板",
        image: firstImg,
        extraImages: src.images?.slice(0, 3),
        moodTags: src.tags,
      });
    } else if (src.kind === "edit" && src.artwork) {
      result.push({
        key: `edit:${src.id}`,
        nodeId: src.id,
        kind: "edit",
        label: `编辑 · ${src.artwork.title || "精修稿"}`,
        shortLabel: src.artwork.title || "精修稿",
        artwork: src.artwork,
        bg: src.artwork.bg,
        fg: src.artwork.fg,
        accent: src.artwork.accent,
        colors: src.artwork.colors,
        image: src.artwork.image,
        title: src.artwork.title,
        sub: src.artwork.sub,
        badge: src.artwork.badge,
        cta: src.artwork.cta,
        idea: src.artwork.idea,
      });
    }
  }
  return result;
}

export function resolveMixPicks(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
): ResolvedMixPicks {
  const layoutPool = candidates.filter((c) => Boolean(c.artwork));
  const palettePool = candidates.filter((c) => Boolean(c.colors?.length || c.bg || c.moodTags?.length));
  const imagePool = candidates.filter((c) => Boolean(c.image));
  const copyPool = candidates.filter(
    (c) => c.artwork && c.artwork.mode !== "visual" && Boolean(c.title || c.sub || c.cta),
  );

  const valid = (pool: MixCandidate[], key?: string) =>
    key && pool.some((c) => c.key === key) ? key : undefined;

  // Prefer generate/edit artwork for layout if available; otherwise use asset visual base.
  const structuredLayouts = layoutPool.filter((c) => c.kind === "generate" || c.kind === "edit");
  const defaultLayout = (
    structuredLayouts.length >= 2
      ? structuredLayouts[1]
      : structuredLayouts[0] ?? layoutPool[0]
  )?.key;
  const layout = valid(layoutPool, picks?.layout) ?? defaultLayout;

  const explicitPalette =
    palettePool.find((c) => c.kind === "palette") ??
    palettePool.find((c) => c.kind === "style");
  const distinctColor =
    palettePool.find((c) => c.key !== layout) ?? palettePool[0];
  const palette =
    valid(palettePool, picks?.palette) ?? explicitPalette?.key ?? distinctColor?.key;

  const layoutHasImage = imagePool.find((c) => c.key === layout);
  const explicitAsset = imagePool.find((c) => c.kind === "asset" && c.key !== layout);
  const image =
    valid(imagePool, picks?.image) ?? layoutHasImage?.key ?? explicitAsset?.key ?? imagePool[0]?.key;

  const layoutHasCopy = copyPool.find((c) => c.key === layout);
  const copy = valid(copyPool, picks?.copy) ?? layoutHasCopy?.key ?? copyPool[0]?.key;

  return { layout, palette, image, copy };
}

export function composeMixedArtwork(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
): { artwork?: ArtworkSpec; reason: string; resolved: ResolvedMixPicks } {
  const resolved = resolveMixPicks(candidates, picks);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;
  const copySrc = resolved.copy ? byKey.get(resolved.copy) : undefined;

  if (!layoutSrc?.artwork) {
    return {
      artwork: undefined,
      reason: candidates.length
        ? "请连入至少一张「参考图」或已生成结果的「探索 / 编辑」节点作为构图底稿"
        : "把 2～4 个「参考图 / 探索 / 配色 / 情绪板」连进来，点「生成融合新图」合成 1 张终稿",
      resolved,
    };
  }

  const base = layoutSrc.artwork;
  const isVisual = base.mode === "visual";
  const colorChanged = Boolean(paletteSrc && paletteSrc.key !== layoutSrc.key && paletteSrc.accent);

  const artwork: ArtworkSpec = {
    ...base,
    ...(paletteSrc
      ? {
          bg: paletteSrc.bg ?? base.bg,
          fg: paletteSrc.fg ?? base.fg,
          accent: paletteSrc.accent ?? base.accent,
          colors: paletteSrc.colors?.length ? paletteSrc.colors : base.colors,
        }
      : {}),
    ...(imageSrc?.image ? { image: imageSrc.image } : {}),
    // In local visual mode with an external palette/style, preview the target tint cleanly
    ...(isVisual && colorChanged && !base.isAiGeneratedImage
      ? {
          iconColorMode: "recolor" as const,
          iconTint: paletteSrc?.accent,
        }
      : {}),
    ...(!isVisual && copySrc
      ? {
          title: copySrc.title ?? base.title,
          sub: copySrc.sub ?? base.sub,
          badge: copySrc.badge ?? base.badge,
          cta: copySrc.cta ?? base.cta,
          idea: copySrc.idea ?? base.idea,
        }
      : {}),
    layerColors: {},
  };

  const parts: string[] = [];
  if (paletteSrc && paletteSrc.key !== layoutSrc.key) {
    parts.push(`借「${paletteSrc.shortLabel}」配色/风格`);
  }
  parts.push(`留「${layoutSrc.shortLabel}」构图`);
  if (imageSrc && imageSrc.key !== layoutSrc.key) {
    parts.push(`用「${imageSrc.shortLabel}」画面`);
  }
  if (!isVisual && copySrc && copySrc.key !== layoutSrc.key) {
    parts.push(`取「${copySrc.shortLabel}」文案`);
  }

  return {
    artwork,
    reason: parts.join(" · "),
    resolved,
  };
}

export function buildMixGenerationSpec(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
  note?: string,
): MixGenerationSpec {
  const { artwork, reason, resolved } = composeMixedArtwork(candidates, picks);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;

  const sourceImage = imageSrc?.image || layoutSrc?.image;
  const styleImages: { image: string; scope: string; required: boolean }[] = [];
  const seen = new Set<string>(sourceImage ? [sourceImage] : []);

  const pushStyleImg = (img: string | undefined, scope: string) => {
    if (!img || seen.has(img) || styleImages.length >= 3) return;
    seen.add(img);
    styleImages.push({ image: img, scope, required: false });
  };

  if (paletteSrc && paletteSrc.key !== imageSrc?.key) {
    pushStyleImg(paletteSrc.image, "配色与风格参考");
    for (const extra of paletteSrc.extraImages ?? []) {
      pushStyleImg(extra, "情绪板风格参考");
    }
  }
  if (layoutSrc && layoutSrc.key !== imageSrc?.key) {
    pushStyleImg(layoutSrc.image, "构图结构参考");
  }
  for (const c of candidates) {
    if (c.kind === "style") {
      for (const extra of c.extraImages ?? []) {
        pushStyleImg(extra, "情绪板风格参考");
      }
    }
  }

  const colors = paletteSrc?.colors?.length ? paletteSrc.colors : artwork?.colors ?? [];
  const accent = paletteSrc?.accent || artwork?.accent;
  const colorDescriptions = describePalette(colors);
  const accentDesc = accent ? describeHexColor(accent) : undefined;
  const hasExplicitPaletteTransfer = Boolean(
    paletteSrc && (paletteSrc.kind === "palette" || paletteSrc.key !== layoutSrc?.key) && colors.length > 0,
  );
  // Inject a rendered 256x256 color-swatch reference image so multi-image models visually see exact hues.
  let swatchImageIndex: number | undefined;
  if (hasExplicitPaletteTransfer && styleImages.length < 3) {
    const swatch = buildSwatchReference(colors, accent);
    if (swatch) {
      swatchImageIndex = styleImages.length + 2;
      styleImages.push(swatch);
    }
  }
  const moodTags = [
    ...(paletteSrc?.moodTags ?? []),
    ...candidates.filter((c) => c.kind === "style").flatMap((c) => c.moodTags ?? []),
  ].slice(0, 6);
  const isVisual = (artwork?.mode ?? "visual") === "visual";

  const segments: string[] = [];
  if (sourceImage && hasExplicitPaletteTransfer) {
    segments.push(
      `Recolor and re-light the scene from Image 1 into a completely new ${accentDesc || colorDescriptions[0]} color scheme (${paletteSrc?.shortLabel || "custom palette"}). Keep ONLY the physical subject shape, placement, and composition from Image 1, while dramatically transforming the entire color grading, ambient lighting, backdrop, surfaces, shadows, and reflections to match the target palette.`,
    );
  } else if (sourceImage) {
    segments.push(
      "Fuse the provided references into one cohesive, high-craft design. Preserve the core subject silhouette and layout structure from the primary image (Image 1).",
    );
  } else {
    segments.push("Create one cohesive, high-craft visual design combining the specified design genes.");
  }
  const nonSwatchStyles = styleImages
    .map((ref, idx) => ({ ref, num: idx + 2 }))
    .filter(({ ref }) => ref.scope !== SWATCH_SCOPE);
  if (nonSwatchStyles.length > 0) {
    segments.push(
      `Transfer the color harmony, lighting, material texture, and visual atmosphere from the additional reference image(s) (${nonSwatchStyles.map((s) => `Image ${s.num}`).join(", ")}) seamlessly onto the primary subject/scene.`,
    );
  }
  if (swatchImageIndex !== undefined) {
    segments.push(
      `Image ${swatchImageIndex} is a pure color-swatch card (NOT a layout) showing the exact target hues — strictly match Image ${swatchImageIndex}'s exact colors across lighting, backdrop, surfaces, and reflections without copying its rectangular bars.`,
    );
  }
  if (colors.length > 0) {
    segments.push(
      `Dominant target color palette MUST be: ${colorDescriptions.join(", ")} (hex references: ${colors.slice(0, 5).join(", ")})${accentDesc ? `, led by ${accentDesc} (${accent}) as the hero accent color` : ""}. Completely replace any conflicting original color cast with this target palette.`,
    );
  }
  if (moodTags.length > 0) {
    segments.push(`Target visual mood and texture keywords: ${moodTags.join(", ")}.`);
  }
  if (note?.trim()) {
    segments.push(`Additional user direction: ${note.trim()}.`);
  }
  if (isVisual) {
    segments.push("Do not add any text, letters, numbers, labels, or watermarks.");
  }

  return {
    sourceImage,
    styleImages,
    ratio: artwork?.ratio || "1:1",
    isVisual,
    prompt: segments.join(" "),
    reason,
    resolved,
    fallbackArtwork: artwork,
  };
}

function sameArtwork(a?: ArtworkSpec, b?: ArtworkSpec): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.mode === b.mode &&
    a.layout === b.layout &&
    a.ratio === b.ratio &&
    a.bg === b.bg &&
    a.fg === b.fg &&
    a.accent === b.accent &&
    a.image === b.image &&
    a.iconColorMode === b.iconColorMode &&
    a.iconTint === b.iconTint &&
    a.title === b.title &&
    a.sub === b.sub &&
    a.badge === b.badge &&
    a.cta === b.cta &&
    a.idea === b.idea &&
    a.colors.length === b.colors.length &&
    a.colors.every((c, i) => c === b.colors[i])
  );
}

export function syncMixNodes(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  if (!nodes.some((n) => n.kind === "mix")) return nodes;
  let changed = false;
  const next = nodes.map((n) => {
    if (n.kind !== "mix") return n;
    if (n.status === "running") return n;
    if (n.disabled) {
      const reason = "混搭节点已暂停";
      if (n.reason === reason) return n;
      changed = true;
      return { ...n, reason };
    }
    const candidates = collectMixCandidates(nodes, edges, n.id);
    const { artwork, reason } = composeMixedArtwork(candidates, n.mixPicks);
    // Preserve an AI-generated fused result unless all upstream sources were removed.
    if (n.artwork?.isAiGeneratedImage && artwork) {
      if (n.reason === reason) return n;
      changed = true;
      return { ...n, reason, stale: true };
    }
    const status = artwork ? ("ready" as const) : ("idle" as const);
    if (n.status === status && n.reason === reason && sameArtwork(n.artwork, artwork)) {
      return n;
    }
    changed = true;
    return { ...n, artwork, reason, status, stale: false };
  });
  return changed ? next : nodes;
}

import type { ArtworkSpec, BorrowDimension, CanvasEdge, CanvasNode, DesignDecomposition } from "./types.ts";
import { buildDecompositionPromptDirectives } from "./designDeconstruct.ts";
import {
  buildFullLayerColors,
  enforceArtworkContrast,
  lockImageAtmosphere,
} from "./artworkQuality.ts";
import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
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
  dimensions?: BorrowDimension[];
  decomposition?: DesignDecomposition;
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
  inputSignature: string;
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
        dimensions: src.dimensions,
        decomposition: src.decomposition,
      });
    } else if (src.kind === "style") {
      const memberNodes = nodes.filter(
        (m) => !m.disabled && m.kind === "asset" && m.groupId === src.id,
      );
      const wiredNodes = edges
        .filter((e) => e.to === src.id)
        .map((e) => byId.get(e.from))
        .filter(
          (m): m is CanvasNode =>
            Boolean(m && !m.disabled && (m.kind === "asset" || m.kind === "edit")),
        );
      const seenImages = new Set<string>();
      const collectedImages: string[] = [];
      const addImage = (img?: string) => {
        if (!img || seenImages.has(img)) return;
        seenImages.add(img);
        collectedImages.push(img);
      };
      for (const img of src.images ?? []) addImage(img);
      for (const m of [...memberNodes, ...wiredNodes]) {
        addImage(m.kind === "edit" ? m.artwork?.image || m.image : m.image);
      }
      const moodTags = [
        ...new Set(
          [
            ...(src.tags ?? []),
            ...memberNodes.flatMap((m) => m.analyzedMoodTags ?? []),
            ...wiredNodes.flatMap((m) => m.analyzedMoodTags ?? []),
          ].filter((t) => t.trim()),
        ),
      ].slice(0, 6);
      if (collectedImages.length || moodTags.length) {
        result.push({
          key: `style:${src.id}`,
          nodeId: src.id,
          kind: "style",
          label: `情绪板 · ${src.name || "风格组"}`,
          shortLabel: src.name || "情绪板",
          image: collectedImages[0],
          extraImages: collectedImages.slice(0, 3),
          moodTags,
        });
      }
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

function findLast<T>(items: T[], pred: (item: T) => boolean): T | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    if (pred(items[i]!)) return items[i];
  }
  return undefined;
}

/**
 * Last-connected-wins dimension binding: when a user connects (or edits) an upstream
 * source into a Mix node, that source immediately takes over its primary dimension(s)
 * without clobbering unrelated explicit dimensions (e.g. connecting a generate node
 * keeps an already-connected palette).
 */
export function mixPicksForNewSource(
  fromNode: CanvasNode,
  currentPicks?: CanvasNode["mixPicks"],
): CanvasNode["mixPicks"] | null {
  if (fromNode.kind === "palette") {
    return { ...currentPicks, palette: `pal:${fromNode.id}` };
  }
  if (fromNode.kind === "style") {
    return { ...currentPicks, palette: `style:${fromNode.id}` };
  }
  if (fromNode.kind === "asset") {
    const key = `asset:${fromNode.id}`;
    const hasStructuredLayout =
      currentPicks?.layout?.startsWith("gen:") || currentPicks?.layout?.startsWith("edit:");
    return {
      ...currentPicks,
      image: key,
      ...(hasStructuredLayout ? {} : { layout: key }),
    };
  }
  if (fromNode.kind === "edit") {
    const key = `edit:${fromNode.id}`;
    return { ...currentPicks, layout: key, image: key };
  }
  if (fromNode.kind === "generate" && fromNode.directions?.length) {
    const withArt = fromNode.directions.filter((d) => Boolean(d.artwork));
    const preferred = withArt.length >= 2 ? withArt[1] : withArt[0];
    if (!preferred) return null;
    const key = `gen:${fromNode.id}:${preferred.id}`;
    return { ...currentPicks, layout: key, image: key };
  }
  return null;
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

  // Prefer the most recently connected generate/edit artwork for layout; otherwise newest asset.
  const structuredLayouts = layoutPool.filter((c) => c.kind === "generate" || c.kind === "edit");
  const latestStructuredNodeId = structuredLayouts[structuredLayouts.length - 1]?.nodeId;
  const latestGroup = structuredLayouts.filter((c) => c.nodeId === latestStructuredNodeId);
  const defaultLayout = (
    latestGroup.length >= 2
      ? latestGroup[1]
      : latestGroup[0] ?? layoutPool[layoutPool.length - 1]
  )?.key;
  const layout = valid(layoutPool, picks?.layout) ?? defaultLayout;

  // Prefer the most recently connected explicit palette, then style moodboard, then distinct direction.
  const explicitPalette =
    findLast(palettePool, (c) => c.kind === "palette") ??
    findLast(palettePool, (c) => c.kind === "style");
  const distinctColor =
    findLast(palettePool, (c) => c.key !== layout) ?? palettePool[palettePool.length - 1];
  const palette =
    valid(palettePool, picks?.palette) ?? explicitPalette?.key ?? distinctColor?.key;

  const layoutHasImage = imagePool.find((c) => c.key === layout);
  const explicitAsset = findLast(imagePool, (c) => c.kind === "asset" && c.key !== layout);
  const image =
    valid(imagePool, picks?.image) ??
    layoutHasImage?.key ??
    explicitAsset?.key ??
    imagePool[imagePool.length - 1]?.key;

  const layoutHasCopy = copyPool.find((c) => c.key === layout);
  const copy =
    valid(copyPool, picks?.copy) ?? layoutHasCopy?.key ?? copyPool[copyPool.length - 1]?.key;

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

  const nextBg = paletteSrc?.bg ?? base.bg;
  const nextFg = paletteSrc?.fg ?? base.fg;
  const nextAccent = paletteSrc?.accent ?? base.accent;
  const nextColors = paletteSrc?.colors?.length ? paletteSrc.colors : base.colors;
  const paletteLayerColors = paletteSrc?.artwork?.layerColors;

  const nextLayerColors: NonNullable<ArtworkSpec["layerColors"]> = isVisual
    ? {}
    : paletteSrc
      ? buildFullLayerColors(base, {
          bg: nextBg,
          fg: nextFg,
          accent: nextAccent,
          layerColors: paletteLayerColors,
        })
      : { ...(base.layerColors ?? {}) };

  const rawArtwork = lockImageAtmosphere(
    {
      ...base,
      bg: nextBg,
      fg: nextFg,
      accent: nextAccent,
      colors: nextColors,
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
      layerColors: nextLayerColors,
    },
    base,
    Boolean(imageSrc?.image),
  );

  // Quality gatekeeper: auto-verify WCAG 4.5:1 text & >= 3.0:1 UI contrast on every poster mix.
  const checked = isVisual
    ? { artwork: rawArtwork, contrastFixes: 0 }
    : enforceArtworkContrast(rawArtwork);
  const artwork = checked.artwork;

  const parts: string[] = [];
  if (isVisual) {
    parts.push(`保留「${layoutSrc.shortLabel}」画面`);
    if (paletteSrc && paletteSrc.key !== layoutSrc.key) {
      parts.push(`换成「${paletteSrc.shortLabel}」配色`);
    }
  } else {
    if (paletteSrc && paletteSrc.key !== layoutSrc.key) {
      parts.push(`用「${paletteSrc.shortLabel}」配色`);
    }
    parts.push(`用「${layoutSrc.shortLabel}」排版`);
    if (imageSrc && imageSrc.key !== layoutSrc.key) {
      parts.push(`用「${imageSrc.shortLabel}」配图`);
    }
    if (copySrc && copySrc.key !== layoutSrc.key) {
      parts.push(`用「${copySrc.shortLabel}」文案`);
    }
    if (checked.contrastFixes > 0) {
      parts.push("已自动校验对比度");
    }
  }

  return {
    artwork,
    reason: parts.join(" · "),
    resolved,
  };
}

export interface BuildMixSpecOptions {
  multiImageSupported?: boolean;
}

export function buildMixGenerationSpec(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
  note?: string,
  options?: BuildMixSpecOptions,
): MixGenerationSpec {
  const { artwork, reason, resolved } = composeMixedArtwork(candidates, picks);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;

  const colors = paletteSrc?.colors?.length ? paletteSrc.colors : artwork?.colors ?? [];
  const accent = paletteSrc?.accent || artwork?.accent;
  const colorDescriptions = describePalette(colors);
  const accentDesc = accent ? describeHexColor(accent) : undefined;
  const hasExplicitPaletteTransfer = Boolean(
    paletteSrc && (paletteSrc.kind === "palette" || paletteSrc.key !== layoutSrc?.key) && colors.length > 0,
  );
  const multiImageSupported = options?.multiImageSupported !== false;
  const swatch =
    hasExplicitPaletteTransfer && multiImageSupported
      ? buildSwatchReference(colors, accent)
      : undefined;
  const maxNonSwatchRefs = swatch ? 2 : 3;

  const sourceImage = imageSrc?.image || layoutSrc?.image;
  const styleImages: { image: string; scope: string; required: boolean }[] = [];
  const seen = new Set<string>(sourceImage ? [sourceImage] : []);

  const pushStyleImg = (img: string | undefined, scope: string) => {
    if (!img || seen.has(img) || styleImages.length >= maxNonSwatchRefs) return;
    seen.add(img);
    styleImages.push({ image: img, scope, required: false });
  };

  const explicitPaletteNode = paletteSrc?.kind === "palette";
  if (paletteSrc && paletteSrc.key !== imageSrc?.key) {
    pushStyleImg(paletteSrc.image, "配色与风格参考");
    for (const extra of paletteSrc.extraImages ?? []) {
      pushStyleImg(extra, "情绪板风格参考");
    }
  }
  // When an explicit palette node is driving a recolor on an existing sourceImage,
  // avoid sending a second full-color layout photo (which reinforces the old color cast).
  if (layoutSrc && layoutSrc.key !== imageSrc?.key && !(explicitPaletteNode && sourceImage)) {
    pushStyleImg(layoutSrc.image, "构图结构参考");
  }
  for (const c of candidates) {
    if (c.kind === "style") {
      for (const extra of c.extraImages ?? []) {
        pushStyleImg(extra, "情绪板风格参考");
      }
    }
  }

  // Inject a rendered 256x256 color-swatch reference image so multi-image models visually see exact hues.
  let swatchImageIndex: number | undefined;
  if (swatch) {
    swatchImageIndex = styleImages.length + 2;
    styleImages.push(swatch);
  }
  const moodTags = [
    ...(paletteSrc?.moodTags ?? []),
    ...candidates.filter((c) => c.kind === "style").flatMap((c) => c.moodTags ?? []),
  ].slice(0, 6);
  const isVisual = (artwork?.mode ?? "visual") === "visual";

  const segments: string[] = [];
  if (sourceImage && hasExplicitPaletteTransfer) {
    const paletteTitle = paletteSrc?.shortLabel || "custom palette";
    const leadTone = accentDesc || colorDescriptions[0] || accent || colors[0];
    segments.push(
      `HARD COLOR-GRADING OVERRIDE: Completely recolor and re-light the entire scene from Image 1 into the "${paletteTitle}" palette (${leadTone}). Keep ONLY the physical subject silhouette, product geometry, and camera composition from Image 1. You MUST repaint the background wall, backdrop, studio lighting, tabletop/pedestal surfaces, water/reflections, and ambient shadows into ${colorDescriptions.join(", ")} — completely eliminating all original conflicting warm/orange/amber/brown color casts from Image 1.`,
    );
  } else if (sourceImage) {
    segments.push(
      "Fuse the provided references into one cohesive, high-craft design. Preserve the core subject silhouette and layout structure from the primary image (Image 1).",
    );
  } else {
    segments.push("Create one cohesive, high-craft visual design combining the specified design genes.");
  }

  if (multiImageSupported) {
    const indexedStyles = styleImages.map((ref, idx) => ({ ref, num: idx + 2 }));
    const layoutRefs = indexedStyles.filter(({ ref }) => ref.scope === "构图结构参考");
    const nonLayoutStyleRefs = indexedStyles.filter(
      ({ ref }) => ref.scope !== SWATCH_SCOPE && ref.scope !== "构图结构参考",
    );

    if (layoutRefs.length > 0) {
      const nums = layoutRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        hasExplicitPaletteTransfer
          ? `Use ${nums} ONLY for composition, framing, and spatial layout structure — DO NOT copy its original colors, warm/cool cast, or lighting.`
          : `Follow the composition, framing, and spatial layout structure from ${nums}.`,
      );
    }
    if (nonLayoutStyleRefs.length > 0) {
      const nums = nonLayoutStyleRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        paletteSrc?.kind === "palette"
          ? `Adopt only the material texture, surface finish, and visual atmosphere from ${nums}, while strictly overriding all hues and lighting with the target palette below.`
          : `Transfer the color harmony, lighting, material texture, and visual atmosphere from the additional reference image(s) (${nums}) seamlessly onto the primary subject/scene.`,
      );
    }
    if (swatchImageIndex !== undefined) {
      segments.push(
        `Image ${swatchImageIndex} is a pure color-swatch card (NOT a layout) showing the exact target hues — strictly match Image ${swatchImageIndex}'s exact colors across lighting, backdrop, surfaces, and reflections without copying its rectangular bars.`,
      );
    }
  }
  if (colors.length > 0) {
    segments.push(
      `Dominant target color palette MUST be: ${colorDescriptions.join(", ")} (hex references: ${colors.slice(0, 5).join(", ")})${accentDesc ? `, led by ${accentDesc} (${accent}) as the hero accent color` : ""}. Completely replace any conflicting original color cast with this target palette.`,
    );
  }
  if (moodTags.length > 0) {
    segments.push(`Target visual mood and texture keywords: ${moodTags.join(", ")}.`);
  }
  const decompDirectives: string[] = [];
  for (const c of candidates) {
    if (c.kind === "asset" && c.decomposition) {
      decompDirectives.push(
        ...buildDecompositionPromptDirectives(c.decomposition, c.dimensions, { isVisual }),
      );
    }
  }
  if (decompDirectives.length > 0) {
    segments.push(...decompDirectives.slice(0, 4));
  }
  if (note?.trim()) {
    segments.push(`Additional user direction: ${note.trim()}.`);
  }
  if (isVisual) {
    segments.push("Do not add any text, letters, numbers, labels, or watermarks.");
  }

  return {
    sourceImage,
    styleImages: multiImageSupported ? styleImages : [],
    ratio: artwork?.ratio || "1:1",
    isVisual,
    prompt: segments.join(" "),
    reason,
    resolved,
    inputSignature: computeMixInputSignature(candidates, resolved, note),
    fallbackArtwork: artwork,
  };
}

export function computeMixInputSignature(
  candidates: MixCandidate[],
  resolved: ResolvedMixPicks,
  note?: string,
): string {
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;
  const copySrc = resolved.copy ? byKey.get(resolved.copy) : undefined;
  const styleExtras = candidates
    .filter((c) => c.kind === "style")
    .flatMap((c) => [
      ...(c.moodTags ?? []),
      ...(c.extraImages ?? []).map((img) => imageFingerprint(img)),
    ]);

  const decompSigs = candidates
    .filter((c) => c.kind === "asset" && c.decomposition)
    .map((c) =>
      [
        c.key,
        c.dimensions?.join(",") ?? "",
        c.decomposition?.layout.skeleton,
        c.decomposition?.layout.focalPoint,
        c.decomposition?.texture.lighting,
        c.decomposition?.texture.material,
        c.decomposition?.typography.style,
      ].join(":"),
    );

  return fingerprintParts([
    "mix:v1",
    resolved.layout,
    layoutSrc?.artwork?.layout,
    layoutSrc?.artwork?.ratio,
    imageFingerprint(layoutSrc?.image),
    resolved.palette,
    paletteSrc?.bg,
    paletteSrc?.accent,
    paletteSrc?.colors?.join(","),
    paletteSrc?.moodTags?.join(","),
    imageFingerprint(paletteSrc?.image),
    resolved.image,
    imageFingerprint(imageSrc?.image),
    resolved.copy,
    copySrc?.title,
    copySrc?.sub,
    copySrc?.badge,
    copySrc?.cta,
    styleExtras.join("|"),
    decompSigs.join("|"),
    note?.trim() ?? "",
  ]);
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
    a.atmosphereLocked === b.atmosphereLocked &&
    a.layerColors?.bg === b.layerColors?.bg &&
    a.layerColors?.title === b.layerColors?.title &&
    a.layerColors?.sub === b.layerColors?.sub &&
    a.layerColors?.badge === b.layerColors?.badge &&
    a.layerColors?.cta === b.layerColors?.cta &&
    a.colors.length === b.colors.length &&
    a.colors.every((c, i) => c === b.colors[i])
  );
}

function samePalette(a: ArtworkSpec, b: ArtworkSpec): boolean {
  return (
    a.bg === b.bg &&
    a.accent === b.accent &&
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
    const { artwork, reason, resolved } = composeMixedArtwork(candidates, n.mixPicks);
    // Preserve an AI-generated fused result unless all upstream sources were removed.
    if (n.artwork?.isAiGeneratedImage && artwork) {
      const currentSig = computeMixInputSignature(candidates, resolved, n.note);
      const inputsChanged = n.lastRunInputSignature
        ? n.lastRunInputSignature !== currentSig
        : n.reason !== reason || !samePalette(n.artwork, artwork);
      if (!inputsChanged) {
        if (n.reason === reason && !n.stale) return n;
        changed = true;
        return { ...n, reason, stale: false };
      }
      if (n.reason === reason && n.stale) return n;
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

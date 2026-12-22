import { materialAsset } from "./material.ts";
import {
  DNA_DIMENSION_META,
  type ArtworkSpec,
  type BorrowDimension,
  type CanvasEdge,
  type CanvasNode,
  type DesignDecomposition,
  type DnaDimension,
} from "./types.ts";
import {
  buildDecompositionPromptDirectives,
  buildDnaDimensionDirective,
  dnaFontPersonality,
  scopedDna,
  buildLocalDecomposition,
} from "./designDeconstruct.ts";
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
import {
  resolveProductPolicy,
  type ProductProtectionMode,
  type ResolvedProductPolicy,
} from "./productProtection.ts";
import {
  resolveGeneBindings,
  type GeneBinding,
  type ResolvedGeneState,
} from "./geneBindings.ts";
import {
  BREED_DIMENSION_ORDER,
  breedStepToRatioB,
  buildInterpolatedTheme,
  buildMixWeightDirective,
  formatBreedRatio,
  hasActiveBreedWeights,
  type BreedConfig,
  type BreedParent,
} from "./breedEngine.ts";
import { boardItems } from "./references.ts";
export { describeHexColor } from "./paletteSwatch.ts";

export type MixStrategy = "product_swap" | "visual_remix";

export interface MixCandidate {
  key: string;
  nodeId: number;
  kind: "generate" | "palette" | "dna" | "asset" | "style" | "edit" | "model3d";
  label: string;
  shortLabel: string;
  assetRole?: string;
  subjectProtection?: boolean;
  productProtectionMode?: ProductProtectionMode;
  productMaskVersion?: string;
  artwork?: ArtworkSpec;
  bg?: string;
  fg?: string;
  accent?: string;
  colors?: string[];
  moodTags?: string[];
  dimensions?: BorrowDimension[];
  /** When connected via a typed Design DNA wire, restricts this candidate strictly to that single dimension. */
  edgeDimension?: DnaDimension;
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
  strategy: MixStrategy;
  productPolicy: ResolvedProductPolicy;
  geneState: ResolvedGeneState;
  outboundManifest: string[];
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
    const input = byId.get(edge.from);
    if (!input || input.disabled) continue;
    if ((input.kind === "edit" || input.kind === "generate") &&
        (input.stale || input.status === "running" || input.status === "error")) continue;
    if(input.kind==="mutation" && (input.stale || !input.mutationResult || !input.artwork))continue;
    const src = input.kind==="mutation" ? {...input,kind:"edit" as const} : materialAsset(input);

    if (src.kind === "generate" && src.directions?.length) {
      for (const dir of src.directions) {
        if (!dir.artwork || dir.error) continue;
        result.push({
          key: `gen:${src.id}:${dir.id}`,
          nodeId: src.id,
          kind: "generate",
          label: dir.concept ? `${dir.label} · ${dir.concept}` : `方向 ${dir.label}`,
          shortLabel: dir.concept ? `${dir.label} ${dir.concept}` : `方向 ${dir.label}`,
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
    } else if (src.kind === "dna") {
      if (edge.dimension && src.dnaActiveDims && !src.dnaActiveDims.includes(edge.dimension)) continue;
      if (!src.decomposition) continue;
      const decomp = edge.dimension ? scopedDna(src.decomposition, [edge.dimension]) : src.decomposition;
      if (edge.dimension && !buildDnaDimensionDirective(decomp, edge.dimension)) continue;
      const colors = edge.dimension && edge.dimension !== "palette" ? [] : src.colors?.length
        ? src.colors
        : src.analyzedColors?.length
          ? src.analyzedColors
          : decomp.palette.colors;
      const bg = colors[0];
      const dim = edge.dimension;
      const dimLabel = dim ? DNA_DIMENSION_META[dim].label : undefined;
      result.push({
        key: dim ? `dna:${src.id}:dna:${dim}` : `dna:${src.id}`,
        nodeId: src.id,
        kind: "dna",
        label: dimLabel
          ? `${dimLabel} · ${src.name || decomp.palette.name || "风格拆解"}`
          : `风格拆解 · ${src.name || decomp.palette.name || "参考图"}`,
        shortLabel: src.name || decomp.palette.name || "参考图",
        image: dim ? undefined : src.image,
        bg,
        fg: bg ? contrastInkFor(bg) : undefined,
        accent: colors.length ? src.lockColor || src.analyzedLock || decomp.palette.lockColor || colors[2] : undefined,
        colors,
        moodTags: dim && dim !== "mood" ? undefined : src.tags?.length ? src.tags : src.analyzedMoodTags ?? decomp.texture.moodTags,
        dimensions: src.dimensions,
        edgeDimension: dim,
        decomposition: decomp,
      });
    } else if (src.kind === "asset" && src.image) {
      const bg = src.analyzedColors?.[0];
      const dim = edge.dimension;
      const dimLabel = dim ? DNA_DIMENSION_META[dim].label : undefined;
      result.push({
        key: dim ? `asset:${src.id}:dna:${dim}` : `asset:${src.id}`,
        nodeId: src.id,
        kind: "asset",
        label: dimLabel
          ? `${dimLabel} · ${src.name || "参考图"}`
          : `参考 · ${src.name || "参考图"}`,
        shortLabel: src.name || "参考图",
        assetRole: src.role,
        subjectProtection: src.subjectProtection,
        productProtectionMode: src.productProtectionMode,
        productMaskVersion: src.productMaskVersion,
        artwork: assetVisualArtwork(src),
        image: src.image,
        bg,
        fg: bg ? contrastInkFor(bg) : undefined,
        accent: src.analyzedLock || src.analyzedColors?.[2],
        colors: src.analyzedColors,
        moodTags: src.analyzedMoodTags,
        dimensions: src.dimensions,
        edgeDimension: dim,
        decomposition: dim ? (src.decomposition ?? buildLocalDecomposition(src)) : src.decomposition,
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
            Boolean(m && !m.disabled && !m.stale && (m.kind === "asset" || m.kind === "edit")),
        );
      const standaloneItems = boardItems(src);
      if (edge.dimension) {
        const member = memberNodes[0] ?? wiredNodes[0];
        const first = standaloneItems[0];
        const image = first?.image ?? member?.artwork?.image ?? member?.image;
        const colors = first?.analyzedColors ?? src.analyzedColors ?? member?.analyzedColors ?? member?.artwork?.colors;
        const source = { ...src, image, analyzedColors: colors };
        const dim = edge.dimension;
        result.push({
          key: `style:${src.id}:dna:${dim}`, nodeId: src.id, kind: "dna", edgeDimension: dim,
          label: DNA_DIMENSION_META[dim].label + " · " + (src.name || "参考"),
          shortLabel: src.name || "参考",
          image: dim === "palette" || dim === "typography" ? undefined : image,
          artwork: dim === "composition" && image ? assetVisualArtwork(source) : undefined,
          colors: dim === "palette" ? colors : undefined,
          bg: dim === "palette" ? colors?.[0] : undefined,
          accent: dim === "palette" ? first?.analyzedLock ?? src.analyzedLock ?? colors?.[2] : undefined,
          moodTags: dim === "mood" ? src.tags ?? first?.analyzedMoodTags : undefined,
          decomposition: src.decomposition ?? member?.decomposition ?? buildLocalDecomposition(source),
        });
        continue;
      }
      const seenImages = new Set<string>();
      const collectedImages: string[] = [];
      const dimSet = new Set<BorrowDimension>();
      const addImage = (img?: string) => {
        if (!img || seenImages.has(img)) return;
        seenImages.add(img);
        collectedImages.push(img);
      };
      for (const item of standaloneItems) {
        const dims = item.dimensions ?? [];
        for (const d of dims) dimSet.add(d);
        if (dims.some((d) => d !== "palette")) addImage(item.image);
      }
      for (const m of [...memberNodes, ...wiredNodes]) {
        const dims = m.dimensions;
        if (dims) {
          for (const d of dims) dimSet.add(d);
        }
        const allowVisual = !dims || dims.some((d) => d !== "palette");
        if (allowVisual) addImage(m.kind === "edit" ? m.artwork?.image || m.image : m.image);
      }
      const colors =
        standaloneItems.find(
          (item) => item.dimensions?.includes("palette") && item.analyzedColors?.length,
        )?.analyzedColors ??
        memberNodes.find(
          (m) => (!m.dimensions || m.dimensions.includes("palette")) && m.analyzedColors?.length,
        )?.analyzedColors ??
        (dimSet.has("palette") || dimSet.size === 0 ? src.analyzedColors : undefined);
      const bg = colors?.[0];
      const accent =
        standaloneItems.find((item) => item.dimensions?.includes("palette") && item.analyzedLock)
          ?.analyzedLock ??
        (dimSet.has("palette") || dimSet.size === 0 ? src.analyzedLock : undefined) ??
        colors?.[2];
      const allowMood = dimSet.size === 0 || dimSet.has("mood");
      const moodTags = allowMood
        ? [
            ...new Set(
              [
                ...(src.tags ?? []),
                ...standaloneItems
                  .filter((item) => item.dimensions?.includes("mood"))
                  .flatMap((item) => item.analyzedMoodTags ?? []),
                ...memberNodes
                  .filter((m) => !m.dimensions || m.dimensions.includes("mood"))
                  .flatMap((m) => m.analyzedMoodTags ?? []),
                ...wiredNodes
                  .filter((m) => !m.dimensions || m.dimensions.includes("mood"))
                  .flatMap((m) => m.analyzedMoodTags ?? []),
              ].filter((t) => t.trim()),
            ),
          ].slice(0, 6)
        : [];
      const dimensions = [...dimSet];
      if (collectedImages.length || moodTags.length || colors?.length) {
        result.push({
          key: `style:${src.id}`,
          nodeId: src.id,
          kind: "style",
          label: `参考 · ${src.name || "风格组"}`,
          shortLabel: src.name || "参考",
          image: collectedImages[0],
          extraImages: collectedImages.slice(0, 3),
          bg,
          fg: bg ? contrastInkFor(bg) : undefined,
          accent,
          colors,
          moodTags,
          dimensions: dimensions.length ? dimensions : undefined,
          decomposition: src.decomposition,
        });
      }
    } else if (src.kind === "model3d" && src.image) {
      result.push({
        key: `model3d:${src.id}`,
        nodeId: src.id,
        kind: "model3d",
        label: `3D 白模 · ${src.model3d?.fileName || src.name || "白模"}`,
        shortLabel: src.model3d?.fileName || src.name || "3D 白模",
        assetRole: "作为主图",
        artwork: assetVisualArtwork(src),
        image: src.image,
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
  dimension?: DnaDimension,
  selectedIds: string[] = [],
): CanvasNode["mixPicks"] | null {
  if ((fromNode.kind === "asset" || fromNode.kind === "dna" || fromNode.kind === "style") && dimension) {
    const prefix = fromNode.kind;
    const key = `${prefix}:${fromNode.id}:dna:${dimension}`;
    if (dimension === "palette") {
      return { ...currentPicks, palette: key };
    }
    if (dimension === "composition") {
      return { ...currentPicks, layout: key };
    }
    // lighting / material / typography / mood ride via typed edges without clobbering subject/layout/palette
    return null;
  }
  if (fromNode.kind === "dna") {
    if (!fromNode.colors?.length && !fromNode.analyzedColors?.length && !fromNode.decomposition?.palette.colors.length) return null;
    return { ...currentPicks, palette: `dna:${fromNode.id}` };
  }
  if (fromNode.kind === "palette") {
    return { ...currentPicks, palette: `pal:${fromNode.id}` };
  }
  if (fromNode.kind === "style") {
    return { ...currentPicks, palette: `style:${fromNode.id}` };
  }
  if (fromNode.kind === "model3d") {
    const key = `model3d:${fromNode.id}`;
    return { ...currentPicks, image: key, layout: key };
  }
  if (fromNode.kind === "asset" || fromNode.kind === "material") {
    if (fromNode.kind === "asset" && fromNode.role === "只作参考") return null;
    const key = `asset:${fromNode.id}`;
    const hasStructuredLayout =
      currentPicks?.layout?.startsWith("gen:") || currentPicks?.layout?.startsWith("edit:");
    return {
      ...currentPicks,
      image: key,
      ...(hasStructuredLayout ? {} : { layout: key }),
    };
  }
  if (fromNode.kind === "edit" || fromNode.kind === "mutation") {
    const key = `edit:${fromNode.id}`;
    return { ...currentPicks, layout: key, image: key };
  }
  if (fromNode.kind === "generate" && fromNode.directions?.length) {
    const withArt = fromNode.directions.filter((d) => d.artwork && !d.error);
    const selected = selectedIds.map((id) => withArt.find((d) => d.id === id));
    const preferred = selected[0] ?? withArt[1] ?? withArt[0];
    if (!preferred) return null;
    const key = `gen:${fromNode.id}:${preferred.id}`;
    return {
      ...currentPicks, layout: key, image: key,
      ...(!currentPicks?.palette && selected[1] && { palette: `gen:${fromNode.id}:${selected[1].id}` }),
    };
  }
  return null;
}

// References are allowed as a standalone starting point, but must not displace
// a real subject. Typed wires can never supply a base image.
export function mixBasePool(candidates: MixCandidate[]) {
  const full = candidates.filter((c) => c.artwork && !c.edgeDimension);
  const subjects = full.filter((c) => c.assetRole !== "只作参考");
  return subjects.length ? subjects : full;
}

export function mixPalettePool(candidates: MixCandidate[]) {
  return candidates.filter(
    (c) =>
      !(c.assetRole === "只作参考" && !c.edgeDimension && c.dimensions?.length && !c.dimensions.includes("palette")) &&
      Boolean(c.colors?.length || c.bg || (c.kind !== "dna" && c.moodTags?.length)) &&
      (!c.edgeDimension || c.edgeDimension === "palette"),
  );
}

export function resolveMixPicks(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
): ResolvedMixPicks {
  // Typed DNA edges (e.g. lighting/palette/material) must never hijack the primary subject image slot.
  const bases = mixBasePool(candidates);
  const layoutPool = bases.length
    ? candidates.filter((c) => bases.includes(c) || (c.artwork && c.edgeDimension === "composition"))
    : [];
  const palettePool = mixPalettePool(candidates);
  const imagePool = bases.filter((c) => c.image);
  const copyPool = candidates.filter(
    (c) =>
      c.artwork &&
      c.artwork.mode !== "visual" &&
      !c.edgeDimension &&
      Boolean(c.title || c.sub || c.cta),
  );

  const valid = (pool: MixCandidate[], key?: string) =>
    key && pool.some((c) => c.key === key) ? key : undefined;

  // Prefer the most recently connected generate/edit artwork for layout; otherwise explicit composition DNA or newest asset.
  const structuredLayouts = layoutPool.filter((c) => c.kind === "generate" || c.kind === "edit");
  const latestStructuredNodeId = structuredLayouts[structuredLayouts.length - 1]?.nodeId;
  const latestGroup = structuredLayouts.filter((c) => c.nodeId === latestStructuredNodeId);
  const explicitCompositionDna = findLast(layoutPool, (c) => c.edgeDimension === "composition");
  const defaultLayout = (
    explicitCompositionDna ??
    (latestGroup.length >= 2
      ? latestGroup[1]
      : latestGroup[0] ?? layoutPool[layoutPool.length - 1])
  )?.key;
  const layout = valid(layoutPool, picks?.layout) ?? defaultLayout;

  // Prefer the most recently connected explicit palette (node or palette DNA wire), then style moodboard, then distinct direction.
  const explicitPalette =
    findLast(palettePool, (c) => c.kind === "palette" || c.edgeDimension === "palette") ??
    findLast(palettePool, (c) => c.kind === "style");
  const distinctColor =
    findLast(palettePool, (c) => c.key !== layout && c.key !== picks?.image) ??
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

function resolveMixBreedPair(
  candidates: MixCandidate[],
  layoutSrc: MixCandidate | undefined,
  paletteSrc: MixCandidate | undefined,
  breedConfig?: BreedConfig,
): { parentA?: BreedParent; parentB?: BreedParent } {
  const uniqueByNode = new Map<number, MixCandidate>();
  for (const c of candidates) {
    if (c.edgeDimension) continue;
    if (!uniqueByNode.has(c.nodeId)) uniqueByNode.set(c.nodeId, c);
  }
  const pool = [...uniqueByNode.values()];
  if (pool.length < 2) return {};
  const toParent = (c: MixCandidate): BreedParent => ({
    nodeId: c.nodeId,
    kind: c.kind,
    label: c.shortLabel || c.label,
    image: c.image,
    colors: c.colors?.length
      ? c.colors
      : c.artwork?.colors?.length
        ? c.artwork.colors
        : [c.bg, c.accent, c.fg].filter((x): x is string => Boolean(x)),
    accent: c.accent ?? c.artwork?.accent,
    layout: c.artwork?.layout,
    typography: c.artwork?.typography,
    lighting: c.decomposition?.texture?.lighting,
    material: c.decomposition?.texture?.material,
    moodTags: c.moodTags ?? c.decomposition?.texture?.moodTags ?? [],
  });
  const srcA =
    (breedConfig?.parentAId ? uniqueByNode.get(breedConfig.parentAId) : undefined) ??
    (layoutSrc?.edgeDimension ? undefined : layoutSrc) ??
    pool[0]!;
  const srcB =
    (breedConfig?.parentBId && breedConfig.parentBId !== srcA.nodeId
      ? uniqueByNode.get(breedConfig.parentBId)
      : undefined) ??
    (paletteSrc && !paletteSrc.edgeDimension && paletteSrc.nodeId !== srcA.nodeId ? paletteSrc : undefined) ??
    pool.find((c) => c.nodeId !== srcA.nodeId);
  if (!srcB) return {};
  return { parentA: toParent(srcA), parentB: toParent(srcB) };
}

export function composeMixedArtwork(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
  breedConfig?: BreedConfig,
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
        ? "还缺底图，请接入一张主图、可用的探索方向或编辑稿"
        : "先接入底图，再接入配色、参考图或风格拆解，合成一张新图",
      resolved,
    };
  }

  const base = layoutSrc.artwork;
  const isVisual = base.mode === "visual";
  const typeSource = !isVisual && (candidates.find((c) => c.edgeDimension === "typography") ??
    candidates.find((c) => c.kind === "dna" && !c.edgeDimension));
  const font = typeSource && typeSource.decomposition && dnaFontPersonality(typeSource.decomposition);
  const colorChanged = Boolean(paletteSrc && paletteSrc.key !== layoutSrc.key && paletteSrc.accent);

  const breedPair = resolveMixBreedPair(candidates, layoutSrc, paletteSrc, breedConfig);
  const paletteWeightStep = breedConfig?.weights?.palette;
  const interpolatedTheme =
    paletteWeightStep !== undefined &&
    paletteWeightStep !== 2 &&
    breedPair.parentA &&
    breedPair.parentB &&
    (breedPair.parentA.colors.length > 0 || breedPair.parentB.colors.length > 0)
      ? buildInterpolatedTheme(
          breedPair.parentA,
          breedPair.parentB,
          breedStepToRatioB(paletteWeightStep),
        )
      : undefined;

  const nextBg = interpolatedTheme?.bg ?? paletteSrc?.bg ?? base.bg;
  const nextFg = interpolatedTheme?.fg ?? paletteSrc?.fg ?? base.fg;
  const nextAccent = interpolatedTheme?.accent ?? paletteSrc?.accent ?? base.accent;
  const nextColors =
    interpolatedTheme?.colors ?? (paletteSrc?.colors?.length ? paletteSrc.colors : base.colors);
  const paletteLayerColors = interpolatedTheme ? undefined : paletteSrc?.artwork?.layerColors;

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
      // An AI upstream is still only a preview here. Reserve this flag for
      // the result of this node's own fusion, while preserving full-bleed rendering.
      isAiGeneratedImage: false,
      originalImage: base.originalImage || base.isAiGeneratedImage,
      bg: nextBg,
      fg: nextFg,
      accent: nextAccent,
      colors: nextColors,
      ...(imageSrc?.image ? { image: imageSrc.image } : {}),
      ...(isVisual && imageSrc?.artwork && imageSrc !== layoutSrc
        ? { nativeSize: imageSrc.artwork.nativeSize, ratio: imageSrc.artwork.ratio }
        : {}),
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
    : enforceArtworkContrast(font ? { ...rawArtwork, fontPersonality: font } : rawArtwork);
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

  const dnaParts = candidates
    .filter((c): c is MixCandidate & { edgeDimension: DnaDimension } => Boolean(c.edgeDimension))
    .filter((c) => !isVisual || c.edgeDimension !== "typography")
    .map((c) => `移植「${DNA_DIMENSION_META[c.edgeDimension].label}」`);

  return {
    artwork,
    reason: [...parts, ...dnaParts].join(" · "),
    resolved,
  };
}

export interface BuildMixSpecOptions {
  multiImageSupported?: boolean;
  approvedReferences?: string[];
  backgroundOnly?: boolean;
  strategy?: MixStrategy;
  explicitProtectionMode?: ProductProtectionMode;
  explicitSubjectProtection?: boolean;
  geneBindings?: GeneBinding[];
  breedConfig?: BreedConfig;
}

function candidatesToUpstreamStubs(candidates: MixCandidate[]): CanvasNode[] {
  const byNodeId = new Map<number, CanvasNode>();
  for (const c of candidates) {
    if (byNodeId.has(c.nodeId)) continue;
    byNodeId.set(c.nodeId, {
      id: c.nodeId,
      kind: c.kind,
      x: 0,
      y: 0,
      width: 240,
      name: c.shortLabel,
      role: c.assetRole,
      image: c.image,
      colors: c.kind === "palette" ? c.colors : undefined,
      lockColor: c.kind === "palette" ? c.accent : undefined,
      analyzedColors: c.kind === "asset" || c.kind === "dna" ? c.colors : undefined,
      analyzedLock: c.kind === "asset" || c.kind === "dna" ? c.accent : undefined,
      analyzedMoodTags: c.kind === "asset" || c.kind === "dna" ? c.moodTags : undefined,
      tags: c.kind === "style" ? c.moodTags : undefined,
      dimensions: c.dimensions,
      decomposition: c.decomposition,
      artwork: c.artwork,
      subjectProtection: c.subjectProtection,
      productProtectionMode: c.productProtectionMode,
      productMaskVersion: c.productMaskVersion,
    });
  }
  return [...byNodeId.values()];
}

export function resolveMixGeneState(
  candidates: MixCandidate[],
  geneBindings: GeneBinding[] | undefined,
  protectProduct: boolean,
): ResolvedGeneState {
  return resolveGeneBindings(geneBindings, candidatesToUpstreamStubs(candidates), {
    protectProduct,
  });
}

function findPrimaryProductCandidates(candidates: MixCandidate[]): MixCandidate[] {
  const seenNodes = new Set<number>();
  const primaries: MixCandidate[] = [];
  for (const c of candidates) {
    if (
      c.kind === "asset" &&
      !c.edgeDimension &&
      (c.assetRole === "作为主图" || c.assetRole === "已有原稿") &&
      c.image &&
      !seenNodes.has(c.nodeId)
    ) {
      seenNodes.add(c.nodeId);
      primaries.push(c);
    }
  }
  return primaries;
}

export function resolveMixProductPolicy(
  candidates: MixCandidate[],
  resolved: ResolvedMixPicks,
  note?: string,
  options?: Pick<BuildMixSpecOptions, "explicitProtectionMode" | "explicitSubjectProtection">,
): ResolvedProductPolicy {
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const primaryAssets = findPrimaryProductCandidates(candidates);
  const primaryAsset = primaryAssets.find((c) => c.key === resolved.image);
  const hasSceneReference = candidates.some(
    (c) =>
      c.kind === "asset" &&
      c.assetRole === "只作参考" &&
      (!c.dimensions?.length || !c.dimensions.includes("palette")),
  );
  const hasExplicitPaletteNode =
    paletteSrc?.kind === "palette" || paletteSrc?.edgeDimension === "palette";

  return resolveProductPolicy({
    mainAsset: primaryAsset
      ? {
          id: primaryAsset.nodeId,
          name: primaryAsset.shortLabel,
          role: primaryAsset.assetRole,
          image: primaryAsset.image,
          subjectProtection: primaryAsset.subjectProtection,
          productProtectionMode: primaryAsset.productProtectionMode,
          productMaskVersion: primaryAsset.productMaskVersion,
        }
      : undefined,
    explicitMode: options?.explicitProtectionMode,
    explicitSubjectProtection: options?.explicitSubjectProtection,
    task: "mix",
    instruction: note,
    hasSceneReference,
    hasExplicitPaletteNode,
    hasMultiplePrimaryAssets: primaryAssets.length > 1,
  });
}

/**
 * Classifies a mix operation into two distinct generation strategies:
 * - "product_swap": protects product identity, packaging, blank/existing labels,
 *   logos, and original product colors; redraws only the background scene and contact shadows.
 * - "visual_remix": allows redesigning product materials, finishes, and overall color grading.
 */
export function resolveMixStrategy(
  candidates: MixCandidate[],
  resolved: ResolvedMixPicks,
  note?: string,
  explicitStrategy?: MixStrategy,
  options?: Pick<BuildMixSpecOptions, "explicitProtectionMode" | "explicitSubjectProtection">,
): MixStrategy {
  if (explicitStrategy) return explicitStrategy;
  return resolveMixProductPolicy(candidates, resolved, note, options).mixStrategy;
}

export function buildMixGenerationSpec(
  candidates: MixCandidate[],
  picks?: CanvasNode["mixPicks"],
  note?: string,
  options?: BuildMixSpecOptions,
): MixGenerationSpec {
  const { artwork, reason, resolved } = composeMixedArtwork(candidates, picks, options?.breedConfig);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;
  const isModel3dSource = layoutSrc?.kind === "model3d" || imageSrc?.kind === "model3d";
  const productPolicy = resolveMixProductPolicy(candidates, resolved, note, options);
  const strategy = isModel3dSource ? "visual_remix" : (options?.strategy ?? productPolicy.mixStrategy);
  const isProductSwap = !isModel3dSource && strategy === "product_swap";
  const geneState = resolveMixGeneState(
    candidates,
    options?.geneBindings,
    productPolicy.protectProductSubject,
  );

  const explicitPalGene =
    geneState.entries.palette?.explicit &&
    geneState.entries.palette.status !== "source_missing" &&
    geneState.entries.palette.binding.key === "palette"
      ? geneState.entries.palette.binding
      : undefined;

  const colors = explicitPalGene?.value.colors.length
    ? explicitPalGene.value.colors
    : paletteSrc?.colors?.length
      ? paletteSrc.colors
      : artwork?.colors ?? [];
  const accent = explicitPalGene?.value.accent || paletteSrc?.accent || artwork?.accent;
  const colorDescriptions = describePalette(colors);
  const accentDesc = accent ? describeHexColor(accent) : undefined;
  const explicitPaletteNode =
    Boolean(explicitPalGene) ||
    paletteSrc?.kind === "palette" ||
    paletteSrc?.edgeDimension === "palette";
  // The selected subject stays Image 1 even if another asset has a mask.
  const sourceImage = options?.backgroundOnly
    ? undefined
    : imageSrc?.image || (!layoutSrc?.edgeDimension ? layoutSrc?.image : undefined);
  const styleImages: { image: string; scope: string; required: boolean }[] = [];
  const seen = new Set<string>(sourceImage ? [sourceImage] : []);

  const approved = (img: string) =>
    !options?.approvedReferences || options.approvedReferences.includes(img);
  const multiImageSupported = options?.multiImageSupported !== false && Boolean(sourceImage);
  // A generated bitmap's theme metadata may be a placeholder. When borrowing
  // color from another direction, the visible pixels are the source of truth.
  const borrowDirectionColors = Boolean(
    paletteSrc?.kind === "generate" && paletteSrc.image && paletteSrc.key !== imageSrc?.key &&
    paletteSrc.artwork?.isAiGeneratedImage && !explicitPalGene &&
    multiImageSupported && approved(paletteSrc.image),
  );
  const hasExplicitPaletteTransfer = Boolean(
    !isProductSwap && !borrowDirectionColors &&
      (explicitPalGene ||
        (paletteSrc && (explicitPaletteNode || paletteSrc.key !== layoutSrc?.key))) &&
      colors.length > 0,
  );
  const hasProtectedEnvPalette = Boolean(
    isProductSwap && explicitPalGene && colors.length > 0,
  );

  const swatch =
    (hasExplicitPaletteTransfer || hasProtectedEnvPalette) && multiImageSupported
      ? buildSwatchReference(colors, accent)
      : undefined;
  const maxNonSwatchRefs = swatch ? 2 : 3;

  const pushStyleImg = (img: string | undefined, scope: string) => {
    if (!multiImageSupported || !img || !approved(img)) return;
    if (seen.has(img) || styleImages.length >= maxNonSwatchRefs) return;
    seen.add(img);
    styleImages.push({ image: img, scope, required: false });
  };

  const paletteOnly = (c: MixCandidate) =>
    c.edgeDimension === "palette" ||
    (!c.edgeDimension && c.dimensions?.length === 1 && c.dimensions[0] === "palette");

  if (isProductSwap) {
    // Pass scene/background reference assets as Image 2+ for environment & lighting transfer only.
    for (const c of candidates) {
      if (
        c.kind === "asset" &&
        c.image &&
        c.image !== sourceImage &&
        !paletteOnly(c) &&
        c.edgeDimension !== "typography"
      ) {
        const scope =
          c.edgeDimension === "lighting"
            ? "光影参考"
            : c.edgeDimension === "material"
              ? "材质参考"
              : c.edgeDimension === "composition"
                ? "构图结构参考"
                : "场景构图与布光参考";
        pushStyleImg(c.image, scope);
      }
    }
    if (
      layoutSrc &&
      layoutSrc.image &&
      layoutSrc.image !== sourceImage &&
      !paletteOnly(layoutSrc)
    ) {
      pushStyleImg(layoutSrc.image, "场景构图与布光参考");
    }
  } else {
    // Never send the full-color original photo for a palette-only DNA wire — its OKLab swatch card carries the hues cleanly.
    if (paletteSrc && !explicitPalGene && paletteSrc.key !== imageSrc?.key && !paletteOnly(paletteSrc)) {
      pushStyleImg(paletteSrc.image, borrowDirectionColors ? "方向配色" : "配色与风格参考");
      for (const extra of paletteSrc.extraImages ?? []) {
        pushStyleImg(extra, "风格参考图");
      }
    }
    // When an explicit palette node is driving a recolor on an existing sourceImage,
    // avoid sending a second full-color layout photo (which reinforces the old color cast).
    if (layoutSrc && layoutSrc.key !== imageSrc?.key && !paletteOnly(layoutSrc) && !(explicitPaletteNode && sourceImage)) {
      pushStyleImg(layoutSrc.image, "构图结构参考");
    }
    // Push typed DNA visual references (lighting / material / mood) with strict single-dimension scopes
    for (const c of candidates) {
      if ((c.kind === "asset" || c.kind === "dna") && c.edgeDimension && c.image && c.image !== sourceImage) {
        if (c.edgeDimension === "lighting") pushStyleImg(c.image, "光影参考");
        else if (c.edgeDimension === "material") pushStyleImg(c.image, "材质参考");
      }
    }
  }
  for (const c of candidates) {
    if (c.kind === "style" && !paletteOnly(c)) {
      for (const extra of c.extraImages ?? []) {
        pushStyleImg(extra, "风格参考图");
      }
    }
  }

  // A reference can have no sampled palette (e.g. an uploaded image still
  // being analysed). Include its pixels independently of palette resolution.
  // Never add unselected directions from an exploration or a color-only wire.
  for (const c of candidates) {
    if (c.edgeDimension || (c.kind !== "asset" && c.kind !== "edit" && c.kind !== "model3d")) continue;
    if (explicitPaletteNode && sourceImage &&
        (c.key === layoutSrc?.key || c.assetRole !== "只作参考")) continue;
    if (paletteOnly(c)) continue;
    pushStyleImg(c.image, isProductSwap ? "场景构图与布光参考" : "风格参考图");
  }

  // Inject a rendered 256x256 color-swatch reference image so multi-image models visually see exact hues.
  let swatchImageIndex: number | undefined;
  if (swatch && approved(swatch.image)) {
    swatchImageIndex = styleImages.length + 2;
    styleImages.push(swatch);
  }
  const moodTags = [
    ...(paletteSrc?.edgeDimension ? [] : paletteSrc?.moodTags ?? []),
    ...candidates.filter((c) => c.kind === "style").flatMap((c) => c.moodTags ?? []),
  ].slice(0, 6);
  const isVisual = (artwork?.mode ?? "visual") === "visual";

  const hasComposition = candidates.some((c) => c.edgeDimension === "composition");
  const segments: string[] = [];
  if (isModel3dSource && sourceImage) {
    segments.push(
      "CRITICAL — 3D CLAY-TO-RENDER MATERIALIZATION: Image 1 is ONLY an untextured grey/white 3D clay proxy mesh defining the exact 3D silhouette, proportions, and camera perspective. COMPLETELY REPLACE its raw white/grey clay surface and plain neutral viewport background with photorealistic physical materials, surface micro-texture, specular reflections, ambient occlusion, and grounded contact shadows inside a cohesive lit environment. NEVER leave the object as flat white clay and NEVER paste it as a cutout onto a reference photo.",
    );
  } else if (isProductSwap && sourceImage) {
    segments.push(
      "STRICT PRODUCT PRESERVATION & SCENE REPLACEMENT: Preserve the exact product from Image 1 pixel-faithfully — lock its original geometry, proportions, material finish, packaging, cap, logo, and original product colors (do NOT recolor, tint, or bleach the product's own hues).",
    );
    segments.push(
      "CRITICAL LABEL & PACKAGING INTEGRITY: If the product in Image 1 has NO label or a blank unbranded surface, keep it 100% BLANK and UNBRANDED — NEVER invent, paint, or hallucinate any fictional brand label, logo, sticker, or text onto the product. If Image 1 already has a real label or logo, preserve it verbatim with zero distortion.",
    );
    segments.push(
      "Prioritize redrawing ONLY the surrounding background environment, tabletop/pedestal surface, ambient scene lighting, realistic reflections, and physically grounded contact shadows around the product.",
    );
    if (hasProtectedEnvPalette) {
      const envPaletteTitle = explicitPalGene?.value.name || explicitPalGene?.source.label || "selected palette";
      segments.push(
        `ENVIRONMENT PALETTE ONLY (${envPaletteTitle}): Apply ${colorDescriptions.join(", ")} ONLY to the background backdrop, tabletop surface, and ambient lighting. NEVER recolor or tint the protected product itself.${swatchImageIndex ? ` Follow the exact hues in swatch card Image ${swatchImageIndex} for the environment only.` : ""}`,
      );
    }
  } else if (sourceImage && hasExplicitPaletteTransfer) {
    const paletteTitle = paletteSrc?.shortLabel || "custom palette";
    const leadTone = accentDesc || colorDescriptions[0] || accent || colors[0];
    segments.push(
      `HARD COLOR-GRADING OVERRIDE: Completely recolor and re-light the entire scene from Image 1 into the "${paletteTitle}" palette (${leadTone}). Keep ONLY the physical subject silhouette, product geometry${hasComposition ? "" : ", and camera composition"} from Image 1. You MUST repaint the background wall, backdrop, studio lighting, tabletop/pedestal surfaces, water/reflections, and ambient shadows into ${colorDescriptions.join(", ")} while removing conflicting color casts from Image 1.`,
    );
  } else if (sourceImage) {
    segments.push(
      hasComposition
        ? "Recompose the primary subject from Image 1 according to the specified composition, preserving its identity."
        : "Fuse the provided references into one cohesive, high-craft design. Preserve the core subject silhouette and layout structure from the primary image (Image 1).",
    );
  } else {
    segments.push("Create one cohesive, high-craft visual design combining the specified design genes.");
  }

  if (multiImageSupported) {
    const indexedStyles = styleImages.map((ref, idx) => ({ ref, num: idx + 2 }));
    const colorRef = indexedStyles.find(({ ref }) => ref.scope === "方向配色");
    if (colorRef) {
      segments.push(`Borrow ONLY the visible color palette and color balance of Image ${colorRef.num}. Keep the subject and composition from Image 1. Do not copy objects, lettering, or layout from the color reference.`);
    }
    const sceneRefs = indexedStyles.filter(({ ref }) => ref.scope === "场景构图与布光参考");
    const layoutRefs = indexedStyles.filter(({ ref }) => ref.scope === "构图结构参考");
    const lightingRefs = indexedStyles.filter(({ ref }) => ref.scope === "光影参考");
    const materialRefs = indexedStyles.filter(({ ref }) => ref.scope === "材质参考");
    const nonLayoutStyleRefs = indexedStyles.filter(
      ({ ref }) =>
        ref.scope !== SWATCH_SCOPE &&
        ref.scope !== "方向配色" &&
        ref.scope !== "构图结构参考" &&
        ref.scope !== "场景构图与布光参考" &&
        ref.scope !== "光影参考" &&
        ref.scope !== "材质参考",
    );

    if (sceneRefs.length > 0) {
      const nums = sceneRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        `Use ${nums} ONLY as the target background environment, composition framing, surface pedestal, and studio lighting reference — DO NOT copy the original product from ${nums} and DO NOT alter the product pixels, packaging, or color from Image 1.`,
      );
    }
    if (layoutRefs.length > 0) {
      const nums = layoutRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        hasExplicitPaletteTransfer
          ? `Use ${nums} ONLY for composition, framing, and spatial layout structure — DO NOT copy its original colors, warm/cool cast, or lighting.`
          : `Follow the composition, framing, and spatial layout structure from ${nums}.`,
      );
    }
    if (lightingRefs.length > 0) {
      const nums = lightingRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        `Use ${nums} STRICTLY for lighting direction, rim/key contrast, shadow falloff, and light temperature — DO NOT copy any objects, buildings, people, or backgrounds from ${nums}.`,
      );
    }
    if (materialRefs.length > 0) {
      const nums = materialRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        `Use ${nums} STRICTLY for surface material finish, micro-texture, and specular reflectance — DO NOT copy the original subject geometry or unrelated objects from ${nums}.`,
      );
    }
    if (nonLayoutStyleRefs.length > 0) {
      const nums = nonLayoutStyleRefs.map((s) => `Image ${s.num}`).join(", ");
      segments.push(
        isModel3dSource
          ? `Extract the color palette, physical material language, surface finish, specular reflections, and lighting atmosphere from ${nums} to FULLY RENDER both the 3D clay object's surface and a cohesive physically grounded environment with realistic contact shadows — NEVER paste the raw clay model as a cutout onto ${nums}'s original photo.`
          : isProductSwap
            ? `Apply visual atmosphere and ambient lighting cues from ${nums} ONLY to the background scene while keeping the product in Image 1 completely untouched.`
            : paletteSrc?.kind === "palette"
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
  if (colors.length > 0 && (!sourceImage || hasExplicitPaletteTransfer || explicitPaletteNode)) {
    if (isProductSwap) {
      if (explicitPaletteNode) {
        segments.push(
          `Apply the target color palette (${colorDescriptions.join(", ")}; hex references: ${colors.slice(0, 5).join(", ")}) ONLY to the background backdrop, pedestal surface, and ambient lighting — keep the product's own original color, material, and packaging 100% untouched.`,
        );
      }
    } else {
      segments.push(
        `Dominant target color palette MUST be: ${colorDescriptions.join(", ")} (hex references: ${colors.slice(0, 5).join(", ")})${accentDesc ? `, led by ${accentDesc} (${accent}) as the hero accent color` : ""}. Completely replace any conflicting original color cast with this target palette.`,
      );
    }
  }
  if (moodTags.length > 0) {
    segments.push(`Target visual mood and texture keywords: ${moodTags.join(", ")}.`);
  }
  const hasExplicitLightingGene = Boolean(
    geneState.entries.lighting?.explicit &&
      geneState.entries.lighting.status !== "source_missing",
  );
  const hasExplicitCompositionGene = Boolean(
    geneState.entries.composition?.explicit &&
      geneState.entries.composition.status !== "source_missing",
  );
  const explicitDirectives: string[] = [];
  const decompDirectives: string[] = [];
  for (const c of candidates) {
    if ((c.kind === "asset" || c.kind === "dna") && c.decomposition) {
      if (c.edgeDimension) {
        const single = buildDnaDimensionDirective(c.decomposition, c.edgeDimension, {
          isVisual,
          sourceLabel: c.kind === "dna" ? undefined : c.shortLabel,
        });
        if (single && (c.edgeDimension !== "palette" || (!explicitPalGene && (!paletteSrc || paletteSrc === c)))) {
          explicitDirectives.push(single);
        }
      } else {
        // An analyzed base must not override traits wired separately by the user.
        if (c === imageSrc && candidates.some((other) => other.edgeDimension)) continue;
        const baseDims: BorrowDimension[] = c.dimensions ?? [
          "palette",
          "composition",
          "texture",
          "mood",
        ];
        const filteredDims = baseDims.filter((d) => {
          if (hasExplicitLightingGene && (d === "texture" || d === "mood")) return false;
          if (hasExplicitCompositionGene && d === "composition") return false;
          return true;
        });
        if (filteredDims.length > 0) {
          decompDirectives.push(
            ...buildDecompositionPromptDirectives(c.decomposition, filteredDims, { isVisual }),
          );
        }
      }
    }
  }
  segments.push(...explicitDirectives, ...decompDirectives.slice(0, 6 - explicitDirectives.length));
  if (note?.trim()) {
    segments.push(`Additional user direction: ${note.trim()}.`);
  }
  if (isVisual) {
    segments.push(
      isProductSwap
        ? "Do not add any fictional brand labels, stickers, text, letters, numbers, or watermarks onto the product or background."
        : "Do not add any text, letters, numbers, fictional brand labels, or watermarks.",
    );
  }

  const explicitLightGene =
    geneState.entries.lighting?.explicit &&
    geneState.entries.lighting.status !== "source_missing" &&
    geneState.entries.lighting.binding.key === "lighting"
      ? geneState.entries.lighting.binding
      : undefined;
  if (explicitLightGene) {
    const scopeHint =
      explicitLightGene.scope === "background"
        ? "Apply strictly to scene lighting and cast shadows; do NOT alter the product's own material or surface texture."
        : "Apply lighting direction and mood without implicitly substituting surface material.";
    segments.push(`[LIGHTING ONLY]: ${explicitLightGene.value.description}. ${scopeHint}`);
  }

  const explicitCompGene =
    geneState.entries.composition?.explicit &&
    geneState.entries.composition.status !== "source_missing" &&
    geneState.entries.composition.binding.key === "composition"
      ? geneState.entries.composition.binding
      : undefined;
  if (explicitCompGene) {
    const parts = [
      explicitCompGene.value.skeleton ? `skeleton=${explicitCompGene.value.skeleton}` : "",
      explicitCompGene.value.focalPoint ? `focal=${explicitCompGene.value.focalPoint}` : "",
      explicitCompGene.value.whitespace ? `whitespace=${explicitCompGene.value.whitespace}` : "",
    ].filter(Boolean);
    if (parts.length) {
      segments.push(`[COMPOSITION REFERENCE]: ${parts.join(", ")}.`);
    }
  }

  const breedPair = resolveMixBreedPair(candidates, layoutSrc, paletteSrc, options?.breedConfig);
  const mixWeightDirective =
    breedPair.parentA && breedPair.parentB && hasActiveBreedWeights(options?.breedConfig?.weights)
      ? buildMixWeightDirective(breedPair.parentA, breedPair.parentB, options?.breedConfig?.weights)
      : undefined;
  if (mixWeightDirective) {
    segments.push(`[DESIGN CONTROL WEIGHTS]: ${mixWeightDirective}`);
  }

  const weightSummary =
    breedPair.parentA && breedPair.parentB && hasActiveBreedWeights(options?.breedConfig?.weights)
      ? [
          `基因权重：${BREED_DIMENSION_ORDER.filter(
            (d) => options?.breedConfig?.weights?.[d] !== undefined && options.breedConfig.weights[d] !== 2,
          )
            .map((d) => `${d} ${formatBreedRatio(breedStepToRatioB(options?.breedConfig?.weights?.[d]))}`)
            .join(" / ")}`,
        ]
      : [];

  const outboundManifest = [
    ...productPolicy.outboundSummary,
    ...geneState.outboundManifest,
    ...weightSummary,
  ];

  return {
    strategy,
    productPolicy,
    geneState,
    outboundManifest,
    sourceImage,
    styleImages: multiImageSupported ? styleImages : [],
    ratio: artwork?.ratio || "1:1",
    isVisual,
    prompt: segments.join(" "),
    reason,
    resolved,
    inputSignature: computeMixInputSignature(candidates, resolved, note, options),
    fallbackArtwork: artwork,
  };
}

export function computeMixInputSignature(
  candidates: MixCandidate[],
  resolved: ResolvedMixPicks,
  note?: string,
  options?: Pick<
    BuildMixSpecOptions,
    "explicitProtectionMode" | "explicitSubjectProtection" | "geneBindings" | "breedConfig"
  >,
): string {
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const layoutSrc = resolved.layout ? byKey.get(resolved.layout) : undefined;
  const paletteSrc = resolved.palette ? byKey.get(resolved.palette) : undefined;
  const imageSrc = resolved.image ? byKey.get(resolved.image) : undefined;
  const copySrc = resolved.copy ? byKey.get(resolved.copy) : undefined;
  const primaryAssets = findPrimaryProductCandidates(candidates);
  const primarySubjectAsset = primaryAssets.find((c) => c.key === resolved.image);
  const productPolicy = resolveMixProductPolicy(candidates, resolved, note, options);
  const geneState = resolveMixGeneState(
    candidates,
    options?.geneBindings,
    productPolicy.protectProductSubject,
  );
  const styleExtras = candidates
    .filter((c) => c.kind === "style")
    .flatMap((c) => [
      ...(c.moodTags ?? []),
      ...(c.extraImages ?? []).map((img) => imageFingerprint(img)),
    ]);

  const decompSigs = candidates
    .filter((c) => (c.kind === "asset" || c.kind === "dna") && c.decomposition)
    .map((c) => {
      if (c.edgeDimension && c.decomposition) {
        return [c.key, buildDnaDimensionDirective(c.decomposition, c.edgeDimension),
          c.edgeDimension === "palette" ? "" : imageFingerprint(c.image)].join(":");
      }
      return [
        c.key,
        JSON.stringify(c.decomposition?.dnaTraits),
        c.decomposition?.texture.moodTags.join(","),
        c.decomposition?.layout.summary,
        c.dimensions?.join(",") ?? "",
        c.decomposition?.layout.skeleton,
        c.decomposition?.layout.focalPoint,
        c.decomposition?.texture.lighting,
        c.decomposition?.texture.material,
        c.decomposition?.typography.style,
      ].join(":");
    });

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
    ...candidates.filter((c) => !c.edgeDimension && c.key !== resolved.image &&
        (c.kind === "asset" || c.kind === "edit" || c.kind === "model3d"))
      .map((c) => [c.key, c.assetRole, c.dimensions?.join(","), imageFingerprint(c.image)].join(":")),
    decompSigs.join("|"),
    primarySubjectAsset?.key,
    primarySubjectAsset?.assetRole,
    imageFingerprint(primarySubjectAsset?.image),
    productPolicy.signaturePart,
    geneState.signaturePart,
    options?.breedConfig
      ? [
          options.breedConfig.parentAId ?? "",
          options.breedConfig.parentBId ?? "",
          ...BREED_DIMENSION_ORDER.map((d) => `${d}:${options.breedConfig?.weights?.[d] ?? 2}`),
        ].join(",")
      : "",
    note?.trim() ?? "",
  ]);
}

/** Compare pending approvals and in-flight renders against the same inputs as the final AI result. */
export function mixInputStamp(node: CanvasNode, nodes: CanvasNode[], edges: CanvasEdge[]) {
  const candidates = collectMixCandidates(nodes, edges, node.id);
  return computeMixInputSignature(candidates, resolveMixPicks(candidates, node.mixPicks), node.note, {
    explicitProtectionMode: node.productProtectionMode,
    explicitSubjectProtection: node.subjectProtection,
    geneBindings: node.geneBindings,
    breedConfig: node.breedConfig,
  });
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
    !!a.isAiGeneratedImage === !!b.isAiGeneratedImage &&
    !!a.originalImage === !!b.originalImage &&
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
    const { artwork, reason, resolved } = composeMixedArtwork(candidates, n.mixPicks, n.breedConfig);
    // Preserve an AI-generated fused result unless all upstream sources were removed.
    // Older previews could inherit the AI flag from their upstream direction.
    const inherited = !n.lastRunInputSignature && n.lastRunMeta?.engine !== "ai" &&
      candidates.some((c) => c.image && c.image === n.artwork?.image);
    const fused = n.artwork?.isAiGeneratedImage && !inherited ? n.artwork : undefined;
    if (fused && !artwork && edges.some((edge) => edge.to === n.id)) {
      if (n.stale && n.reason === reason) return n;
      changed = true;
      return { ...n, reason, stale: true };
    }
    if (fused && artwork) {
      const currentSig = computeMixInputSignature(candidates, resolved, n.note, {
        explicitProtectionMode: n.productProtectionMode,
        explicitSubjectProtection: n.subjectProtection,
        geneBindings: n.geneBindings,
        breedConfig: n.breedConfig,
      });
      const inputsChanged = n.lastRunInputSignature
        ? n.lastRunInputSignature !== currentSig
        : n.reason !== reason || !samePalette(fused, artwork);
      if (!inputsChanged) {
        if (n.reason === reason && !n.stale && n.status !== "stale") return n;
        changed = true;
        return { ...n, reason, stale: false, status: n.status === "stale" ? "ready" : n.status } satisfies CanvasNode;
      }
      if (n.reason === reason && n.stale) return n;
      changed = true;
      return { ...n, reason, stale: true };
    }
    const status = !artwork ? "idle" : n.status === "error" ? "error" : "ready";
    if (!n.stale && n.status === status && n.reason === reason && sameArtwork(n.artwork, artwork)) {
      return n;
    }
    changed = true;
    return { ...n, artwork, reason, status, stale: false, lastRunInputSignature: undefined } satisfies CanvasNode;
  });
  return changed ? next : nodes;
}

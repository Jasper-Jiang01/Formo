import {
  ensureContrast,
  hexToOklab,
  normalizeHex,
  oklabToHex,
  relativeLuminance,
} from "../features/exploration/colorUtils.ts";
import { pickUpstreamDirection } from "./imageTask.ts";
import type { ArtworkSpec } from "./posterSvg.ts";
import type { CanvasNode } from "./types.ts";

export type BreedDimension = "palette" | "composition" | "material" | "lighting" | "mood";

export const BREED_DIMENSION_ORDER: readonly BreedDimension[] = [
  "palette",
  "composition",
  "material",
  "lighting",
  "mood",
] as const;

export const BREED_DIMENSION_META: Record<
  BreedDimension,
  { label: string; short: string; controlMode: "oklab" | "weight" }
> = {
  palette: { label: "配色", short: "配色", controlMode: "oklab" },
  composition: { label: "构图", short: "构图", controlMode: "weight" },
  material: { label: "材质", short: "材质", controlMode: "weight" },
  lighting: { label: "光影", short: "光影", controlMode: "weight" },
  mood: { label: "氛围", short: "氛围", controlMode: "weight" },
};

/**
 * 5 discrete design-control weight steps between Parent A (0) and Parent B (4):
 * 0 -> 90:10 (偏 A)
 * 1 -> 70:30 (略偏 A)
 * 2 -> 50:50 (均衡)
 * 3 -> 30:70 (略偏 B)
 * 4 -> 10:90 (偏 B)
 */
export type BreedStep = 0 | 1 | 2 | 3 | 4;

export const BREED_STEPS: readonly {
  step: BreedStep;
  ratioB: number;
  ratioLabel: string;
  label: string;
  shortLabel: string;
}[] = [
  { step: 0, ratioB: 0.1, ratioLabel: "90:10", label: "偏 A", shortLabel: "90:10" },
  { step: 1, ratioB: 0.3, ratioLabel: "70:30", label: "略偏 A", shortLabel: "70:30" },
  { step: 2, ratioB: 0.5, ratioLabel: "50:50", label: "均衡", shortLabel: "50:50" },
  { step: 3, ratioB: 0.7, ratioLabel: "30:70", label: "略偏 B", shortLabel: "30:70" },
  { step: 4, ratioB: 0.9, ratioLabel: "10:90", label: "偏 B", shortLabel: "10:90" },
] as const;

export type BreedWeights = Partial<Record<BreedDimension, BreedStep>>;

export interface BreedConfig {
  /** Optional explicit Parent A upstream node ID */
  parentAId?: number;
  /** Optional explicit Parent B upstream node ID */
  parentBId?: number;
  /** Per-dimension A <-> B control weight overrides (0..4, default 2 = 50:50) */
  weights?: BreedWeights;
}

export interface BreedParent {
  nodeId: number;
  kind: CanvasNode["kind"];
  label: string;
  image?: string;
  colors: string[];
  accent?: string;
  layout?: ArtworkSpec["layout"];
  typography?: ArtworkSpec["typography"];
  lighting?: string;
  material?: string;
  moodTags: string[];
  directionLabel?: string;
}

export interface BreedPairResolution {
  candidates: BreedParent[];
  parentA?: BreedParent;
  parentB?: BreedParent;
  ready: boolean;
}

export interface BreedTheme {
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

export function breedStepToRatioB(step?: BreedStep): number {
  const found = BREED_STEPS.find((s) => s.step === step);
  return found ? found.ratioB : 0.5;
}

export function ratioBToBreedStep(ratioB: number): BreedStep {
  const clamped = clamp01(ratioB);
  if (clamped <= 0.2) return 0;
  if (clamped <= 0.4) return 1;
  if (clamped <= 0.6) return 2;
  if (clamped <= 0.8) return 3;
  return 4;
}

export function formatBreedRatio(ratioB: number): string {
  const bPct = Math.round(clamp01(ratioB) * 100);
  const aPct = 100 - bPct;
  return `${aPct}:${bPct}`;
}

export function describeRatioBias(ratioB: number, labelA = "A", labelB = "B"): string {
  const step = ratioBToBreedStep(ratioB);
  switch (step) {
    case 0:
      return `强偏「${labelA}」(${formatBreedRatio(ratioB)})`;
    case 1:
      return `略偏「${labelA}」(${formatBreedRatio(ratioB)})`;
    case 2:
      return `均衡融合 (${formatBreedRatio(ratioB)})`;
    case 3:
      return `略偏「${labelB}」(${formatBreedRatio(ratioB)})`;
    case 4:
      return `强偏「${labelB}」(${formatBreedRatio(ratioB)})`;
  }
}

export function divergenceToMutationRate(divergence?: CanvasNode["divergence"]): {
  percent: number;
  label: string;
  promptHint: string;
} {
  if (divergence === "faithful") {
    return {
      percent: 5,
      label: "5% 低突变",
      promptHint: "Mutation rate ~5% (low): stay closely anchored to Parent A and Parent B visual traits with minimal unexpected variation.",
    };
  }
  if (divergence === "bold") {
    return {
      percent: 35,
      label: "35% 高突变",
      promptHint: "Mutation rate ~35% (high): introduce bold emergent details, surprising lighting or surface nuances while keeping the Parent A/B blend recognizable.",
    };
  }
  return {
    percent: 15,
    label: "15% 适度突变",
    promptHint: "Mutation rate ~15% (moderate): allow tasteful organic creative variation beyond strict interpolation while preserving the A/B blend character.",
  };
}

/**
 * Generates evenly distributed B-ratios across `count` offspring slots.
 * For count=5, produces the canonical 90:10, 70:30, 50:50, 30:70, 10:90 spectrum.
 */
export function computeBreedSpectrumRatios(count: number): number[] {
  const n = Math.max(1, Math.floor(count));
  if (n === 1) return [0.5];
  if (n === 2) return [0.3, 0.7];
  if (n === 3) return [0.3, 0.5, 0.7];
  if (n === 4) return [0.1, 0.35, 0.65, 0.9];
  if (n === 5) return [0.1, 0.3, 0.5, 0.7, 0.9];
  return Array.from({ length: n }, (_, i) => Number((0.1 + (0.8 * i) / (n - 1)).toFixed(2)));
}

/**
 * Perceptually smooth color interpolation in OKLab space.
 * t = 0 returns normalized hexA; t = 1 returns normalized hexB.
 */
export function interpolateHexOklab(hexA: string, hexB: string, t: number): string {
  const a = normalizeHex(hexA) ?? "#191918";
  const b = normalizeHex(hexB) ?? "#EDE7DC";
  const ratio = clamp01(t);
  if (ratio <= 0.001) return a;
  if (ratio >= 0.999) return b;
  const labA = hexToOklab(a);
  const labB = hexToOklab(b);
  return oklabToHex({
    L: labA.L + (labB.L - labA.L) * ratio,
    a: labA.a + (labB.a - labA.a) * ratio,
    b: labA.b + (labB.b - labA.b) * ratio,
  });
}

function sanitizeColors(colors?: string[]): string[] {
  if (!colors?.length) return [];
  const out: string[] = [];
  for (const c of colors) {
    const norm = normalizeHex(c);
    if (norm && !out.includes(norm)) out.push(norm);
  }
  return out;
}

/**
 * Interpolates two color palettes swatch-by-swatch in OKLab space.
 */
export function interpolatePaletteOklab(
  colorsA: string[],
  colorsB: string[],
  ratioB: number,
  targetLength = 4,
): string[] {
  const a = sanitizeColors(colorsA);
  const b = sanitizeColors(colorsB);
  if (!a.length && !b.length) return ["#191918", "#3A3733", "#D9A86C", "#EDE7DC"].slice(0, targetLength);
  if (!a.length) return b.slice(0, targetLength);
  if (!b.length) return a.slice(0, targetLength);
  const len = Math.max(1, Math.min(targetLength, Math.max(a.length, b.length)));
  return Array.from({ length: len }, (_, i) => {
    const hexA = a[i % a.length]!;
    const hexB = b[i % b.length]!;
    return interpolateHexOklab(hexA, hexB, ratioB);
  });
}

/**
 * Builds a WCAG-safe poster/visual theme by interpolating Parent A and Parent B palettes in OKLab.
 */
export function buildInterpolatedTheme(
  parentA: Pick<BreedParent, "colors" | "accent">,
  parentB: Pick<BreedParent, "colors" | "accent">,
  ratioB: number,
): BreedTheme {
  const colors = interpolatePaletteOklab(parentA.colors, parentB.colors, ratioB, 4);
  const bg = colors[0] ?? "#191918";
  const rawAccent =
    parentA.accent && parentB.accent
      ? interpolateHexOklab(parentA.accent, parentB.accent, ratioB)
      : colors[2] ?? colors[1] ?? "#D9A86C";
  const darkBg = relativeLuminance(bg) < 0.35;
  const preferredFg = darkBg ? "#F5F2EB" : "#181817";
  const fg = ensureContrast(preferredFg, bg, 4.5).hex;
  const accent = ensureContrast(rawAccent, bg, 3.0).hex;
  return { bg, fg, accent, colors };
}

function mapLayoutNameToSpec(name?: string): ArtworkSpec["layout"] | undefined {
  if (!name) return undefined;
  const lower = name.toLowerCase();
  if (lower === "hero" || name.includes("大图")) return "hero";
  if (lower === "ticket" || name.includes("票面")) return "ticket";
  if (lower === "split" || name.includes("分栏")) return "split";
  if (lower === "grid" || name.includes("网格")) return "grid";
  return undefined;
}

function nodeToBreedParent(
  node: CanvasNode,
  upstream: CanvasNode[],
  upstreamDirectionLabel?: string,
): BreedParent | null {
  if (node.disabled) return null;
  if (node.kind === "asset") {
    const colors = sanitizeColors(
      node.analyzedColors?.length
        ? node.analyzedColors
        : node.decomposition?.palette?.colors,
    );
    if (!node.image && !colors.length) return null;
    return {
      nodeId: node.id,
      kind: node.kind,
      label: node.name?.trim() || `参考 #${node.id}`,
      image: node.image,
      colors,
      accent: normalizeHex(node.analyzedLock || node.decomposition?.palette?.lockColor || "") ?? colors[2] ?? colors[0],
      layout: mapLayoutNameToSpec(node.analyzedLayouts?.[0] ?? node.decomposition?.layout?.skeleton),
      lighting: node.decomposition?.texture?.lighting,
      material: node.decomposition?.texture?.material,
      moodTags: node.analyzedMoodTags ?? node.decomposition?.texture?.moodTags ?? [],
    };
  }
  if (node.kind === "generate") {
    const picked = pickUpstreamDirection(node, upstreamDirectionLabel) ?? node.directions?.[0];
    if (!picked?.artwork) return null;
    const colors = sanitizeColors(picked.artwork.colors);
    return {
      nodeId: node.id,
      kind: node.kind,
      label: `探索 #${node.id} · ${picked.label}`,
      image: picked.artwork.image,
      colors: colors.length ? colors : sanitizeColors([picked.artwork.bg, picked.artwork.accent, picked.artwork.fg]),
      accent: normalizeHex(picked.artwork.accent) ?? colors[2],
      layout: picked.artwork.layout,
      typography: picked.artwork.typography,
      moodTags: picked.concept ? [picked.concept] : [],
      directionLabel: picked.label,
    };
  }
  if (node.kind === "edit" || node.kind === "mix") {
    const art = node.artwork;
    const img = art?.image || node.image;
    const colors = sanitizeColors(
      art?.colors?.length ? art.colors : [art?.bg ?? "", art?.accent ?? "", art?.fg ?? ""],
    );
    if (!img && !colors.length) return null;
    return {
      nodeId: node.id,
      kind: node.kind,
      label:
        node.kind === "edit"
          ? node.editLink?.label
            ? `编辑 · ${node.editLink.label}`
            : `编辑 #${node.id}`
          : `混搭 #${node.id}`,
      image: img,
      colors,
      accent: normalizeHex(art?.accent ?? "") ?? colors[2],
      layout: art?.layout,
      typography: art?.typography,
      moodTags: [],
    };
  }
  if (node.kind === "style") {
    const memberAssets = upstream.filter(
      (n) => !n.disabled && n.kind === "asset" && n.groupId === node.id,
    );
    const firstImg = node.images?.[0] ?? memberAssets.find((a) => a.image)?.image;
    const firstSettings = node.imageSettings?.[0];
    const memberColors = memberAssets.flatMap((a) => a.analyzedColors ?? []);
    const colors = sanitizeColors(
      firstSettings?.analyzedColors?.length ? firstSettings.analyzedColors : memberColors,
    );
    if (!firstImg && !colors.length && !node.tags?.length) return null;
    return {
      nodeId: node.id,
      kind: node.kind,
      label: node.name?.trim() || `参考 #${node.id}`,
      image: firstImg,
      colors,
      accent:
        normalizeHex(firstSettings?.analyzedLock ?? memberAssets[0]?.analyzedLock ?? "") ??
        colors[2],
      layout: mapLayoutNameToSpec(
        firstSettings?.analyzedLayouts?.[0] ?? memberAssets[0]?.analyzedLayouts?.[0],
      ),
      moodTags:
        node.tags?.length
          ? node.tags
          : (firstSettings?.analyzedMoodTags ?? memberAssets[0]?.analyzedMoodTags ?? []),
    };
  }
  return null;
}

/**
 * Strictly reads ONLY connected `upstream` nodes (WYSIWYG) and resolves eligible visual Breed parents.
 */
export function collectBreedParents(
  upstream: CanvasNode[],
  config?: BreedConfig,
  upstreamDirectionLabel?: string,
): BreedPairResolution {
  const styleIds = new Set(upstream.filter((n) => !n.disabled && n.kind === "style").map((n) => n.id));
  const seen = new Set<number>();
  const candidates: BreedParent[] = [];
  for (const node of upstream) {
    if (seen.has(node.id) || node.role === "Logo" || node.stale || node.status === "stale" ||
        node.status === "error" || node.status === "running") continue;
    // A single-dimension wire must never become a full-image parent.
    if ((node.kind === "asset" || node.kind === "style") && node.dnaActiveDims?.length) continue;
    // Avoid duplicating child assets that already belong to a connected style moodboard container
    if (node.kind === "asset" && node.groupId && styleIds.has(node.groupId)) continue;
    const parent = nodeToBreedParent(node, upstream, upstreamDirectionLabel);
    if (parent && !(parent.image && candidates.some((c) => c.image === parent.image))) {
      seen.add(node.id);
      candidates.push(parent);
    }
  }
  if (candidates.length < 2) {
    return {
      candidates,
      parentA: candidates[0],
      parentB: undefined,
      ready: false,
    };
  }
  const explicitA = config?.parentAId
    ? candidates.find((c) => c.nodeId === config.parentAId)
    : undefined;
  const parentA = explicitA ?? candidates[0]!;
  const explicitB = config?.parentBId
    ? candidates.find((c) => c.nodeId === config.parentBId && c.nodeId !== parentA.nodeId)
    : undefined;
  const parentB = explicitB ?? candidates.find((c) => c.nodeId !== parentA.nodeId);
  return {
    candidates,
    parentA,
    parentB,
    ready: Boolean(parentA && parentB),
  };
}

/**
 * Combines a spectrum slot ratio (e.g. 0.3 for 70:30) with an optional per-dimension weight bias.
 * If the dimension weight is unset or neutral (step 2 = 0.5), returns the slot ratio directly.
 * Otherwise nudges the effective dimension ratio toward the user's bias while keeping it in [0.05, 0.95].
 */
export function effectiveDimensionRatioB(
  slotRatioB: number,
  weights: BreedWeights | undefined,
  dimension: BreedDimension,
): number {
  const step = weights?.[dimension];
  if (step === undefined || step === 2) return clamp01(slotRatioB);
  const bias = breedStepToRatioB(step) - 0.5; // -0.4 .. +0.4
  return Math.max(0.05, Math.min(0.95, Number((clamp01(slotRatioB) + bias * 0.75).toFixed(2))));
}

/**
 * Builds an honest, model-friendly design-control-weight directive for a single Breed offspring slot.
 */
export function buildBreedSlotDirective(params: {
  parentA: BreedParent;
  parentB: BreedParent;
  slotRatioB: number;
  weights?: BreedWeights;
  divergence?: CanvasNode["divergence"];
}): string {
  const { parentA, parentB, slotRatioB, weights, divergence } = params;
  const ratioLabel = formatBreedRatio(slotRatioB);
  const paletteRatio = effectiveDimensionRatioB(slotRatioB, weights, "palette");
  const compRatio = effectiveDimensionRatioB(slotRatioB, weights, "composition");
  const matRatio = effectiveDimensionRatioB(slotRatioB, weights, "material");
  const lightRatio = effectiveDimensionRatioB(slotRatioB, weights, "lighting");
  const moodRatio = effectiveDimensionRatioB(slotRatioB, weights, "mood");
  const blendedPalette = interpolatePaletteOklab(parentA.colors, parentB.colors, paletteRatio, 4);
  const mutation = divergenceToMutationRate(divergence);

  const lines = [
    `Visual Breeding Spectrum (${ratioLabel} design control weight between Parent A "${parentA.label}" and Parent B "${parentB.label}"):`,
    `- Treat these ratios as directional design control weights (not literal pixel percentages).`,
    `- Palette (${formatBreedRatio(paletteRatio)}): target OKLab-interpolated palette ${blendedPalette.join(", ")}.`,
    `- Composition (${formatBreedRatio(compRatio)}): ${compRatio < 0.45 ? `favor Parent A "${parentA.label}" framing & spatial balance` : compRatio > 0.55 ? `favor Parent B "${parentB.label}" framing & spatial balance` : "harmonize Parent A and Parent B spatial framing equally"}.`,
    `- Material (${formatBreedRatio(matRatio)}): ${matRatio < 0.45 ? `lean toward Parent A surface & tactile finish${parentA.material ? ` (${parentA.material})` : ""}` : matRatio > 0.55 ? `lean toward Parent B surface & tactile finish${parentB.material ? ` (${parentB.material})` : ""}` : "blend Parent A and Parent B surface textures"}.`,
    `- Lighting (${formatBreedRatio(lightRatio)}): ${lightRatio < 0.45 ? `lean toward Parent A lighting${parentA.lighting ? ` (${parentA.lighting})` : ""}` : lightRatio > 0.55 ? `lean toward Parent B lighting${parentB.lighting ? ` (${parentB.lighting})` : ""}` : "balance Parent A and Parent B lighting mood"}.`,
    `- Atmosphere (${formatBreedRatio(moodRatio)}): ${moodRatio < 0.45 ? `lean toward Parent A mood${parentA.moodTags.length ? ` (${parentA.moodTags.slice(0, 3).join(", ")})` : ""}` : moodRatio > 0.55 ? `lean toward Parent B mood${parentB.moodTags.length ? ` (${parentB.moodTags.slice(0, 3).join(", ")})` : ""}` : "merge Parent A and Parent B atmosphere"}.`,
    `- ${mutation.promptHint}`,
  ];
  return lines.join("\n");
}

/**
 * Checks whether a BreedWeights object has any non-neutral (step !== 2) dimension override.
 */
export function hasActiveBreedWeights(weights?: BreedWeights): boolean {
  if (!weights) return false;
  return BREED_DIMENSION_ORDER.some((dim) => weights[dim] !== undefined && weights[dim] !== 2);
}

/**
 * Builds a concise prompt block for MixNode when per-dimension A<->B weights are configured.
 */
export function buildMixWeightDirective(
  parentA: BreedParent,
  parentB: BreedParent,
  weights?: BreedWeights,
): string | undefined {
  if (!weights || !hasActiveBreedWeights(weights)) return undefined;
  const parts: string[] = [
    `Per-dimension design control weights between Source A ("${parentA.label}") and Source B ("${parentB.label}"):`,
  ];
  for (const dim of BREED_DIMENSION_ORDER) {
    const step = weights[dim];
    if (step === undefined || step === 2) continue;
    const ratioB = breedStepToRatioB(step);
    const meta = BREED_DIMENSION_META[dim];
    if (dim === "palette") {
      const blended = interpolatePaletteOklab(parentA.colors, parentB.colors, ratioB, 4);
      parts.push(
        `- ${meta.label} (${formatBreedRatio(ratioB)}): OKLab target swatches ${blended.join(", ")}`,
      );
    } else {
      parts.push(`- ${meta.label} (${formatBreedRatio(ratioB)}): ${describeRatioBias(ratioB, parentA.label, parentB.label)}`);
    }
  }
  return parts.join("\n");
}

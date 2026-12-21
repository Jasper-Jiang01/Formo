import type { ArtworkSpec } from "./posterSvg.ts";
import { ensureContrast, normalizeHex } from "../features/exploration/colorUtils.ts";
import { repairTokenContrast } from "../features/exploration/guardrail.ts";

/**
 * Single source of truth for artwork quality invariants:
 * 1. Locked palette hex normalization & strict enforcement
 * 2. Full-layer (bg / title / sub / badge / cta) palette inheritance
 * 3. Image atmosphere locking across remixes
 * 4. WCAG 4.5:1 text + >= 3.0:1 UI contrast gatekeeper
 */

export function collectLockedHexes(
  lockColor?: string,
  lockedColors?: string[],
): Set<string> {
  const out = new Set<string>();
  for (const raw of [lockColor, ...(lockedColors ?? [])]) {
    const hex = raw ? normalizeHex(raw) : null;
    if (hex) out.add(hex);
  }
  return out;
}

export function isHexLocked(locked: ReadonlySet<string>): (hex: string) => boolean {
  return (hex: string) => {
    const norm = normalizeHex(hex);
    return Boolean(norm && locked.has(norm));
  };
}

export function enforceArtworkContrast(
  art: ArtworkSpec,
  fixed: (hex: string) => boolean = () => false,
) {
  const layers = art.layerColors ?? {};
  const bg = normalizeHex(layers.bg || art.bg) || art.bg;
  const colors: Record<string, string> = { bg, fg: art.fg };
  if (layers.title) colors.title = layers.title;
  if (layers.sub) colors.sub = layers.sub;
  const textKeys = Object.keys(colors).filter((id) => id !== "bg");
  const { tokenMap, contrastFixes: textFixes, conflicts } = repairTokenContrast(
    [
      { id: "bg", role: "canvas_bg" },
      ...textKeys.map((id) => ({ id, role: "text" as const, on: "bg" })),
    ],
    colors,
    4.5,
    new Set(textKeys.filter((id) => fixed(colors[id]!))),
  );

  let contrastFixes = textFixes;
  const layerColors = { ...layers };
  if (layers.title) layerColors.title = tokenMap.title!;
  if (layers.sub) layerColors.sub = tokenMap.sub!;

  // Ensure accent, badge, and CTA fills remain clearly legible (>= 3.0:1 UI contrast) against bg.
  let accent = art.accent;
  if (!fixed(accent)) {
    const res = ensureContrast(accent, bg, 3.0);
    if (res.adjusted) {
      accent = res.hex;
      contrastFixes++;
    }
  }
  for (const key of ["badge", "cta"] as const) {
    const raw = layerColors[key];
    if (!raw || fixed(raw)) continue;
    const res = ensureContrast(raw, bg, 3.0);
    if (res.adjusted) {
      layerColors[key] = res.hex;
      contrastFixes++;
    }
  }

  return {
    artwork: { ...art, fg: tokenMap.fg!, accent, layerColors },
    contrastFixes,
    conflicts,
  };
}

export function buildFullLayerColors(
  base: ArtworkSpec,
  palette: {
    bg: string;
    fg: string;
    accent: string;
    layerColors?: ArtworkSpec["layerColors"];
  },
  keep: (original: string, replacement: string) => string = (_, replacement) => replacement,
): NonNullable<ArtworkSpec["layerColors"]> {
  return {
    bg: palette.bg,
    title: keep(base.layerColors?.title || base.fg, palette.layerColors?.title || palette.fg),
    sub: keep(base.layerColors?.sub || base.fg, palette.layerColors?.sub || palette.fg),
    badge: keep(
      base.layerColors?.badge || base.accent,
      palette.layerColors?.badge || palette.accent,
    ),
    cta: keep(base.layerColors?.cta || base.accent, palette.layerColors?.cta || palette.accent),
  };
}

export function lockImageAtmosphere(
  target: ArtworkSpec,
  source: ArtworkSpec,
  hasImageOverride = false,
): ArtworkSpec {
  return {
    ...target,
    visualMotif: source.visualMotif,
    texture: source.texture,
    visualTreatment: source.visualTreatment,
    imageCrop: source.imageCrop,
    fontPersonality: source.fontPersonality,
    atmosphereLocked: Boolean(hasImageOverride || source.image || source.visualMotif),
  };
}

export interface PaletteLockSpec {
  lockColor?: string;
  lockedColors?: string[];
  paletteColors?: string[];
}

export interface PaletteComplianceAudit {
  hasLocks: boolean;
  compliant: boolean;
  lockedAccent?: string;
  actualAccent: string;
  lockedBg?: string;
  actualBg: string;
  bgLocked: boolean;
  bgCompliant: boolean;
  missingHexes: string[];
}

/**
 * Post-generation color audit: verifies whether an artwork's ACTUALLY RENDERED
 * layer roles (bg / fg / accent / layerColors) honor locked primary accent,
 * locked background role, and locked palette colors.
 * Never trusts metadata-only `art.colors` to avoid self-verifying false positives.
 */
export function auditArtworkPaletteCompliance(
  art: ArtworkSpec,
  locks?: PaletteLockSpec,
): PaletteComplianceAudit {
  const actualAccent = normalizeHex(art.layerColors?.cta || art.accent) || art.accent;
  const actualBg = normalizeHex(art.layerColors?.bg || art.bg) || art.bg;
  if (!locks || art.mode === "visual") {
    return {
      hasLocks: false,
      compliant: true,
      actualAccent,
      actualBg,
      bgLocked: false,
      bgCompliant: true,
      missingHexes: [],
    };
  }
  const locked = collectLockedHexes(locks.lockColor, locks.lockedColors);
  const lockedAccent = locks.lockColor ? normalizeHex(locks.lockColor) || undefined : undefined;
  const firstPaletteHex = locks.paletteColors?.[0] ? normalizeHex(locks.paletteColors[0]) : null;
  const lockedBg = firstPaletteHex && locked.has(firstPaletteHex) ? firstPaletteHex : undefined;

  if (!locked.size && !lockedAccent) {
    return {
      hasLocks: false,
      compliant: true,
      actualAccent,
      actualBg,
      bgLocked: false,
      bgCompliant: true,
      missingHexes: [],
    };
  }

  // Only inspect actually rendered color slots — never `art.colors` metadata array.
  const renderedHexes = new Set<string>();
  const addHex = (raw?: string) => {
    const h = raw ? normalizeHex(raw) : null;
    if (h) renderedHexes.add(h);
  };
  addHex(art.bg);
  addHex(art.fg);
  addHex(art.accent);
  if (art.layerColors) {
    for (const v of Object.values(art.layerColors)) addHex(v);
  }

  const missingHexes: string[] = [];
  if (lockedAccent && normalizeHex(art.accent) !== lockedAccent) {
    missingHexes.push(lockedAccent);
  }
  const bgCompliant = !lockedBg || actualBg === lockedBg;
  if (lockedBg && !bgCompliant && !missingHexes.includes(lockedBg)) {
    missingHexes.push(lockedBg);
  }
  for (const hex of locked) {
    if (!renderedHexes.has(hex) && !missingHexes.includes(hex)) {
      missingHexes.push(hex);
    }
  }

  return {
    hasLocks: true,
    compliant: missingHexes.length === 0,
    lockedAccent,
    actualAccent,
    lockedBg,
    actualBg,
    bgLocked: Boolean(lockedBg),
    bgCompliant,
    missingHexes,
  };
}

export function applyLockedPaletteToArtwork(
  art: ArtworkSpec,
  locks?: PaletteLockSpec,
): ArtworkSpec {
  if (!locks || art.mode === "visual") return art;
  const locked = collectLockedHexes(locks.lockColor, locks.lockedColors);
  const lockedAccent = locks.lockColor ? normalizeHex(locks.lockColor) || undefined : undefined;
  const firstColor = locks.paletteColors?.[0] ? normalizeHex(locks.paletteColors[0]) : null;
  const lockedBg = firstColor && locked.has(firstColor) ? firstColor : undefined;

  const baseColors = locks.paletteColors?.length ? [...locks.paletteColors] : [...(art.colors ?? [])];
  for (const hex of locked) {
    if (!baseColors.some((c) => normalizeHex(c) === hex)) {
      baseColors.push(hex);
    }
  }

  const nextLayerColors = { ...(art.layerColors ?? {}) };
  if (lockedAccent) {
    if (nextLayerColors.cta && !locked.has(normalizeHex(nextLayerColors.cta) || "")) {
      nextLayerColors.cta = lockedAccent;
    }
    if (nextLayerColors.badge && !locked.has(normalizeHex(nextLayerColors.badge) || "")) {
      nextLayerColors.badge = lockedAccent;
    }
  }
  if (lockedBg && nextLayerColors.bg) {
    nextLayerColors.bg = lockedBg;
  }

  const merged: ArtworkSpec = {
    ...art,
    bg: lockedBg || art.bg,
    accent: lockedAccent || art.accent,
    colors: baseColors,
    layerColors: nextLayerColors,
  };
  return enforceArtworkContrast(merged, isHexLocked(locked)).artwork;
}

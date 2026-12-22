import { posterGeometry, type LayoutVariant, type PosterLayout } from "../features/exploration/posterLayouts.ts";
import {
  fitLine,
  titleLines,
  fontProfile,
  detailLines,
  type FontPersonality,
} from "./typography.ts";
import { ensureContrast, normalizeHex } from "../features/exploration/colorUtils.ts";
import { inferSemanticMotif } from "./localSemantics.ts";

export type LayerKey = "bg" | "title" | "sub" | "badge" | "cta";
export type ExploreMode = "visual" | "poster";
export type VisualTreatment = "clean" | "glass" | "matte" | "duotone";
export type VisualMotif =
  | "coffee"
  | "facade"
  | "tide"
  | "sunset"
  | "papercut"
  | "editorial"
  | "vinyl"
  | "neon"
  | "gallery"
  | "waveform"
  | "collage"
  | "kinetic"
  | "botanical"
  | "abstract";
export type IconColorMode = "vivid" | "recolor" | "warm" | "cool";
export type VisualTarget = "auto" | "subject" | "background" | "both";
export type ImageCropStrategy = "cover" | "top" | "bottom" | "left" | "right" | "contain";

export interface ArtworkSpec {
  mode?: ExploreMode;
  visualTreatment?: VisualTreatment;
  visualTarget?: VisualTarget;
  /** True when `image` was produced by an AI image-edit / image-gen model (render raw without fake filter) */
  isAiGeneratedImage?: boolean;
  originalImage?: boolean;
  nativeSize?: [number, number];
  quality?: import("./imageQuality.ts").QualityReport;
  /** Hard pixel-level product preservation verification report (Formo P0.3+) */
  productVerification?: import("./productComposite.ts").ProductVerificationReport;
  /** Applied directly to the icon/image pixels via SVG filter (never alters background) */
  iconColorMode?: IconColorMode;
  iconTint?: string;
  /** Hue rotation in degrees (0-360) applied to icon pixels; preserves white highlights & alpha */
  iconHueRotate?: number;
  texture?: "dots" | "linen" | "lines" | "mesh";
  textureOpacity?: number;
  typography?: "balanced" | "display" | "compact";
  /** Typographic voice that differentiates font family, weight, and tracking across directions */
  fontPersonality?: FontPersonality;
  /** Image crop / framing strategy for poster photo slots */
  imageCrop?: ImageCropStrategy;
  /** Content-aware quiet zone where poster typography should sit to avoid covering the subject */
  textZone?: "top" | "bottom" | "left" | "right";
  /** True when remix quality gatekeeper locked the layout's image atmosphere */
  atmosphereLocked?: boolean;
  /** Semantic procedural vector motif rendered when poster mode has no uploaded/AI bitmap */
  visualMotif?: VisualMotif;
  layout: PosterLayout;
  layoutVariant?: LayoutVariant;
  ratio: string;
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
  image?: string;
  title: string;
  sub: string;
  badge: string;
  cta: string;
  idea?: string;
  layerColors?: Partial<Record<LayerKey, string>>;
}

export const LAYER_LABELS: Record<LayerKey, string> = {
  bg: "画布底色",
  title: "主标题",
  sub: "说明 / 时间地点",
  badge: "角标 / 期号",
  cta: "行动按钮",
};

function escXml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function contrastInk(hex: string): string {
  const clean = normalizeHex(hex) || "#111217";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const preferred = lum > 0.58 ? "#14161E" : "#F8FAFC";
  return ensureContrast(preferred, clean, 4.5).hex;
}

function safeTextOn(fgHex: string, bgHex: string): string {
  const fg = normalizeHex(fgHex) || "#F8FAFC";
  const bg = normalizeHex(bgHex) || "#111217";
  return ensureContrast(fg, bg, 4.5).hex;
}

export function dimensionsForRatio(ratio: string): [number, number] {
  if (ratio === "4:5") return [720, 900];
  if (ratio === "1:1") return [720, 720];
  if (ratio === "16:9") return [960, 540];
  if (ratio === "9:16") return [640, 1136];
  return [720, 960]; // default 3:4
}

export function hasSmallPosterDetails(spec: ArtworkSpec) {
  if (spec.mode === "visual" || !spec.sub) return false;
  const [width, height] = dimensionsForRatio(spec.ratio);
  const box = posterGeometry(width, height, spec.layout, spec.layoutVariant, spec.typography);
  const lines = detailLines(spec.sub, box.textWidth, spec.typography === "compact" ? 22 : 26,
    box.ctaY - box.titleY);
  return lines.size < 12;
}

export interface RenderSvgOptions {
  /** Include internal direction note (`spec.idea`) inside the poster SVG; false by default for clean delivery files. */
  includeDesignNote?: boolean;
}

/**
 * 生成可局部选中（data-layer）且可直接渲染为高清 PNG / SVG 的真实海报矢量图
 */
export function renderArtworkSvg(
  spec: ArtworkSpec,
  selectedLayer?: LayerKey | null,
  scope?: string,
  options?: RenderSvgOptions,
): string {
  const markup = renderSvg(spec, selectedLayer, options);
  if (!scope) return markup;
  const prefix = scope.replace(/[^a-zA-Z0-9_-]/g, "_") + "_";
  return markup.replace(/( id="|="url\(#)([a-zA-Z0-9_]+)/g, (_, attr, id) => attr + prefix + id);
}

function resolvePosterMotif(spec: ArtworkSpec): VisualMotif {
  if (spec.visualMotif) return spec.visualMotif;
  const text = `${spec.title || ""} ${spec.sub || ""} ${spec.idea || ""}`;
  return inferSemanticMotif(text);
}

function renderProceduralVisual(
  spec: ArtworkSpec,
  slot: { x: number; y: number; w: number; h: number; rx: number },
  bg: string,
  fg: string,
  accent: string,
): string {
  const motif = resolvePosterMotif(spec);
  const c1 = normalizeHex(spec.colors[1] || "") || accent;
  const c2 = normalizeHex(spec.colors[2] || "") || accent;
  const c3 = normalizeHex(spec.colors[3] || "") || fg;
  const { x, y, w, h, rx } = slot;
  const cx = Math.round(x + w * 0.5);
  const cy = Math.round(y + h * 0.44);
  const rMain = Math.round(Math.min(w, h) * 0.28);

  let shapes = "";
  if (motif === "coffee") {
    const beans = [[-115, -80, -32], [104, 88, 54], [72, 114, 12], [-81, 106, -45]];
    shapes = `<g transform="translate(${cx} ${cy}) scale(${rMain / 100})">
      <circle r="103" fill="${c1}"/><circle r="94" stroke="${fg}" fill="none" opacity=".38"/>
      <rect x="53" y="-13" width="40" height="26" rx="13" fill="${fg}"/>
      <circle r="72" fill="${fg}"/><circle r="63" fill="${accent}"/>
      <circle r="56" fill="${bg}"/>
      <path d="M-40 -16Q-12 -53 25 -34 M-40 -8Q-6 -45 37 -18" stroke="${accent}" stroke-width="4" fill="none" stroke-linecap="round"/>
      ${beans.map(([a,b,rotate]) => `<g transform="translate(${a} ${b}) rotate(${rotate})"><ellipse rx="11" ry="17" fill="${accent}"/><path d="M0 -16 C-9 0 9 0 0 16" fill="none" stroke="${bg}" stroke-width="2"/></g>`).join("")}
    </g>`;
  } else if (motif === "facade") {
    shapes = `<g transform="translate(${x} ${y}) scale(${w / 300} ${h / 300})">
      <circle cx="210" cy="92" r="63" fill="${accent}" opacity=".74"/>
      <path d="M0 108L128 32V300H0Z" fill="${fg}"/>
      <path d="M128 32L245 137V300H128Z" fill="${c1}"/>
      ${Array.from({length: 12}, (_, i) => `<path d="M0 ${122+i*19}l128 -76 117 105" fill="none" stroke="${bg}" stroke-width="6"/>`).join("")}
      <path d="M169 300V231L300 167V300Z" fill="${accent}"/>
    </g>`;
  } else if (motif === "tide") {
    shapes = `<g transform="translate(${x} ${y}) scale(${w / 400} ${h / 300})">
      <circle cx="278" cy="96" r="57" fill="${accent}" opacity=".85"/>
      ${Array.from({length: 18}, (_, i) => `<path d="M-12 ${92+i*10} C100 ${14+i*16} 246 ${264+i*3} 415 ${84+i*12}" stroke="${i%3 ? fg : accent}" stroke-width="${1+i/9}" fill="none" opacity="${0.28+i/28}"/>`).join("")}
    </g>`;
  } else if (motif === "sunset") {
    const horizonY = Math.round(y + h * 0.62);
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.28"/>
      <circle cx="${cx}" cy="${Math.round(horizonY - rMain * 0.35)}" r="${rMain}" fill="${accent}" fill-opacity="0.88"/>
      <circle cx="${cx}" cy="${Math.round(horizonY - rMain * 0.35)}" r="${Math.round(rMain * 1.32)}" fill="${c3}" fill-opacity="0.18"/>
      <path d="M ${x} ${horizonY} Q ${Math.round(x + w * 0.25)} ${horizonY - 22} ${cx} ${horizonY} T ${x + w} ${horizonY} L ${x + w} ${y + h} L ${x} ${y + h} Z" fill="${bg}" fill-opacity="0.72"/>
      <path d="M ${x} ${horizonY + 26} Q ${Math.round(x + w * 0.3)} ${horizonY + 10} ${cx} ${horizonY + 28} T ${x + w} ${horizonY + 22}" fill="none" stroke="${c3}" stroke-opacity="0.45" stroke-width="3"/>
      <path d="M ${x + Math.round(w * 0.14)} ${horizonY + 54} Q ${cx} ${horizonY + 38} ${x + Math.round(w * 0.86)} ${horizonY + 54}" fill="none" stroke="${accent}" stroke-opacity="0.55" stroke-width="2.5"/>
      <path d="M ${Math.round(x + w * 0.72)} ${y + Math.round(h * 0.18)} L ${Math.round(x + w * 0.72)} ${horizonY + 18}" stroke="${fg}" stroke-opacity="0.45" stroke-width="5" stroke-linecap="round"/>
      <circle cx="${Math.round(x + w * 0.72)}" cy="${horizonY + 18}" r="${Math.round(rMain * 0.34)}" fill="${fg}" fill-opacity="0.22" stroke="${fg}" stroke-opacity="0.5" stroke-width="3"/>`;
  } else if (motif === "papercut") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.22"/>
      <path d="M ${x - 20} ${y + Math.round(h * 0.72)} C ${x + Math.round(w * 0.22)} ${y + Math.round(h * 0.42)}, ${x + Math.round(w * 0.48)} ${y + Math.round(h * 0.85)}, ${x + w + 20} ${y + Math.round(h * 0.52)} L ${x + w + 20} ${y + h + 20} L ${x - 20} ${y + h + 20} Z" fill="${c1}" fill-opacity="0.65"/>
      <path d="M ${x - 20} ${y + Math.round(h * 0.36)} C ${x + Math.round(w * 0.35)} ${y + Math.round(h * 0.12)}, ${x + Math.round(w * 0.58)} ${y + Math.round(h * 0.54)}, ${x + w + 20} ${y + Math.round(h * 0.26)} L ${x + w + 20} ${y - 20} L ${x - 20} ${y - 20} Z" fill="${c3}" fill-opacity="0.32"/>
      <path d="M ${cx} ${y + Math.round(h * 0.16)} C ${cx + rMain} ${y + Math.round(h * 0.24)}, ${cx + rMain} ${y + Math.round(h * 0.62)}, ${cx} ${y + Math.round(h * 0.74)} C ${cx - rMain} ${y + Math.round(h * 0.62)}, ${cx - rMain} ${y + Math.round(h * 0.24)}, ${cx} ${y + Math.round(h * 0.16)} Z" fill="${accent}" fill-opacity="0.82"/>
      <line x1="${cx}" y1="${y + Math.round(h * 0.2)}" x2="${cx}" y2="${y + Math.round(h * 0.72)}" stroke="${bg}" stroke-opacity="0.55" stroke-width="3"/>`;
  } else if (motif === "editorial") {
    const colW = Math.round(w * 0.38);
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.24"/>
      <rect x="${x + 24}" y="${y + 24}" width="${colW}" height="${Math.round(h * 0.56)}" rx="10" fill="${accent}" fill-opacity="0.82"/>
      <rect x="${x + colW + 40}" y="${y + Math.round(h * 0.14)}" width="${Math.max(40, w - colW - 64)}" height="${Math.round(h * 0.44)}" rx="10" fill="${c3}" fill-opacity="0.28" stroke="${fg}" stroke-opacity="0.3" stroke-width="2"/>
      <rect x="${x + Math.round(w * 0.16)}" y="${y + Math.round(h * 0.52)}" width="${Math.round(w * 0.68)}" height="${Math.round(h * 0.3)}" rx="8" fill="${bg}" fill-opacity="0.72" stroke="${accent}" stroke-opacity="0.55" stroke-width="2.5"/>
      <line x1="${x + 24}" y1="${y + Math.round(h * 0.88)}" x2="${x + w - 24}" y2="${y + Math.round(h * 0.88)}" stroke="${fg}" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="8 6"/>`;
  } else if (motif === "vinyl") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.26"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rMain * 1.25)}" fill="${bg}" fill-opacity="0.78" stroke="${fg}" stroke-opacity="0.26" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rMain * 0.96)}" fill="none" stroke="${c3}" stroke-opacity="0.32" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rMain * 0.72)}" fill="none" stroke="${c3}" stroke-opacity="0.25" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rMain * 0.44)}" fill="${accent}" fill-opacity="0.9"/>
      <circle cx="${cx}" cy="${cy}" r="10" fill="${bg}"/>`;
  } else if (motif === "neon") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.32"/>
      <polygon points="${cx},${y + 28} ${x + w - 32},${cy} ${cx},${y + h - 28} ${x + 32},${cy}" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-opacity="0.78" stroke-width="3"/>
      <polygon points="${cx},${y + 68} ${x + w - 72},${cy} ${cx},${y + h - 68} ${x + 72},${cy}" fill="${c2}" fill-opacity="0.22" stroke="${c3}" stroke-opacity="0.65" stroke-width="2"/>
      <line x1="${x}" y1="${cy}" x2="${x + w}" y2="${cy}" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
      <line x1="${cx}" y1="${y}" x2="${cx}" y2="${y + h}" stroke="${c3}" stroke-opacity="0.35" stroke-width="2"/>`;
  } else if (motif === "gallery") {
    const archW = Math.round(w * 0.56);
    const archX = Math.round(cx - archW / 2);
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.18"/>
      <rect x="${archX}" y="${y + 34}" width="${archW}" height="${h - 68}" rx="${Math.round(archW / 2)}" fill="${c2}" fill-opacity="0.24" stroke="${fg}" stroke-opacity="0.34" stroke-width="2"/>
      <circle cx="${cx}" cy="${Math.round(y + h * 0.36)}" r="${Math.round(rMain * 0.55)}" fill="${accent}" fill-opacity="0.85"/>
      <line x1="${x + 28}" y1="${y + h - 36}" x2="${x + w - 28}" y2="${y + h - 36}" stroke="${fg}" stroke-opacity="0.25" stroke-width="1.5"/>`;
  } else if (motif === "waveform") {
    const barCount = 15;
    const barGap = Math.max(6, Math.round((w - 64) / barCount));
    const barW = Math.max(4, Math.round(barGap * 0.48));
    const heights = [0.22, 0.42, 0.68, 0.35, 0.84, 0.58, 0.92, 0.48, 0.78, 0.62, 0.38, 0.72, 0.5, 0.3, 0.2];
    const bars = heights
      .map((ratioH, idx) => {
        const bh = Math.round(h * 0.56 * ratioH);
        const bx = x + 32 + idx * barGap;
        const by = Math.round(cy - bh / 2);
        const fill = idx % 3 === 1 ? accent : fg;
        const op = idx % 3 === 1 ? "0.86" : "0.34";
        return `<rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="${Math.round(barW / 2)}" fill="${fill}" fill-opacity="${op}"/>`;
      })
      .join("");
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.22"/>
      <line x1="${x + 24}" y1="${cy}" x2="${x + w - 24}" y2="${cy}" stroke="${fg}" stroke-opacity="0.24" stroke-width="1.5" stroke-dasharray="4 6"/>
      ${bars}
      <path d="M ${x + 20} ${Math.round(y + h * 0.8)} C ${Math.round(x + w * 0.3)} ${Math.round(y + h * 0.68)}, ${Math.round(x + w * 0.65)} ${Math.round(y + h * 0.92)}, ${x + w - 20} ${Math.round(y + h * 0.76)}" fill="none" stroke="${accent}" stroke-opacity="0.6" stroke-width="2.5"/>`;
  } else if (motif === "collage") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.2"/>
      <polygon points="${x},${y + Math.round(h * 0.14)} ${x + Math.round(w * 0.78)},${y + Math.round(h * 0.04)} ${x + Math.round(w * 0.68)},${y + Math.round(h * 0.52)} ${x},${y + Math.round(h * 0.62)}" fill="${accent}" fill-opacity="0.78"/>
      <rect x="${Math.round(x + w * 0.34)}" y="${Math.round(y + h * 0.28)}" width="${Math.round(w * 0.54)}" height="${Math.round(h * 0.44)}" rx="6" transform="rotate(-6 ${cx} ${cy})" fill="${bg}" fill-opacity="0.82" stroke="${fg}" stroke-opacity="0.45" stroke-width="2.5"/>
      <polygon points="${x + Math.round(w * 0.12)},${y + Math.round(h * 0.72)} ${x + Math.round(w * 0.92)},${y + Math.round(h * 0.62)} ${x + Math.round(w * 0.88)},${y + Math.round(h * 0.86)} ${x + Math.round(w * 0.08)},${y + Math.round(h * 0.92)}" fill="${c3}" fill-opacity="0.34"/>
      <circle cx="${Math.round(x + w * 0.78)}" cy="${Math.round(y + h * 0.22)}" r="${Math.round(rMain * 0.36)}" fill="${fg}" fill-opacity="0.32"/>`;
  } else if (motif === "kinetic") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.26"/>
      <polygon points="${x + Math.round(w * 0.08)},${y + h} ${x + Math.round(w * 0.64)},${y} ${x + Math.round(w * 0.82)},${y} ${x + Math.round(w * 0.28)},${y + h}" fill="${accent}" fill-opacity="0.78"/>
      <polygon points="${x + Math.round(w * 0.36)},${y + h} ${x + Math.round(w * 0.88)},${y} ${x + Math.round(w * 0.96)},${y} ${x + Math.round(w * 0.46)},${y + h}" fill="${fg}" fill-opacity="0.24"/>
      <polyline points="${x + 36},${Math.round(y + h * 0.34)} ${x + 76},${Math.round(y + h * 0.26)} ${x + 36},${Math.round(y + h * 0.18)}" fill="none" stroke="${fg}" stroke-opacity="0.55" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${x + 68},${Math.round(y + h * 0.34)} ${x + 108},${Math.round(y + h * 0.26)} ${x + 68},${Math.round(y + h * 0.18)}" fill="none" stroke="${accent}" stroke-opacity="0.88" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="${x + 24}" y1="${Math.round(y + h * 0.78)}" x2="${x + w - 24}" y2="${Math.round(y + h * 0.78)}" stroke="${fg}" stroke-opacity="0.32" stroke-width="2"/>`;
  } else if (motif === "botanical") {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.18"/>
      <rect x="${x + 28}" y="${y + 24}" width="${w - 56}" height="${h - 48}" rx="8" fill="none" stroke="${fg}" stroke-opacity="0.3" stroke-width="1.5"/>
      <path d="M ${cx} ${y + h - 40} Q ${cx - 18} ${cy} ${cx + 10} ${y + 52}" fill="none" stroke="${fg}" stroke-opacity="0.62" stroke-width="2.5"/>
      <ellipse cx="${cx - 34}" cy="${Math.round(cy + 16)}" rx="36" ry="18" transform="rotate(-32 ${cx - 34} ${Math.round(cy + 16)})" fill="${accent}" fill-opacity="0.72"/>
      <ellipse cx="${cx + 38}" cy="${Math.round(cy - 18)}" rx="40" ry="20" transform="rotate(28 ${cx + 38} ${Math.round(cy - 18)})" fill="${c3}" fill-opacity="0.48"/>
      <ellipse cx="${cx - 26}" cy="${Math.round(cy - 54)}" rx="28" ry="14" transform="rotate(-24 ${cx - 26} ${Math.round(cy - 54)})" fill="${fg}" fill-opacity="0.28"/>`;
  } else {
    shapes = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" fill-opacity="0.24"/>
      <circle cx="${Math.round(x + w * 0.68)}" cy="${Math.round(y + h * 0.34)}" r="${rMain}" fill="${accent}" fill-opacity="0.72"/>
      <rect x="${x + 28}" y="${Math.round(y + h * 0.42)}" width="${Math.round(w * 0.52)}" height="${Math.round(h * 0.38)}" rx="18" fill="${c3}" fill-opacity="0.24" stroke="${fg}" stroke-opacity="0.28" stroke-width="2"/>`;
  }

  return `<g data-motif="${motif}">
    <clipPath id="motifClip"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/></clipPath>
    <g clip-path="url(#motifClip)">${shapes}</g>
  </g>`;
}

export function artworkDimensions(spec: ArtworkSpec): [number, number] {
  const size = spec.nativeSize;
  if (
    spec.mode === "visual" &&
    size?.length === 2 &&
    size.every((n) => Number.isSafeInteger(n) && n > 0 && n <= 8192)
  )
    return size;
  return dimensionsForRatio(spec.ratio);
}
function renderSvg(
  spec: ArtworkSpec,
  selectedLayer?: LayerKey | null,
  options?: RenderSvgOptions,
): string {
  const [W, H] = artworkDimensions(spec);
  const bg = normalizeHex(spec.layerColors?.bg || spec.bg) || "#12162E";
  const fg = safeTextOn(spec.fg || contrastInk(bg), bg);
  const titleColor = spec.layerColors?.title ? safeTextOn(spec.layerColors.title, bg) : fg;
  const subColor = spec.layerColors?.sub ? safeTextOn(spec.layerColors.sub, bg) : fg;
  const badgeColor = normalizeHex(spec.layerColors?.badge || spec.accent) || "#8B74FF";
  const ctaColor = normalizeHex(spec.layerColors?.cta || spec.accent) || "#8B74FF";
  const ctaInk = contrastInk(ctaColor);
  const badgeInk = contrastInk(badgeColor);

  const ring = (key: LayerKey) =>
    selectedLayer === key ? ' stroke="#31d1e9" stroke-width="4"' : "";

  const safeTitle = spec.title ? escXml(spec.title.trim()) : "";
  const safeSub = spec.sub ? escXml(spec.sub.trim()) : "";
  const safeBadge = spec.badge ? escXml(spec.badge.trim()) : "";
  const safeCta = spec.cta ? escXml(spec.cta.trim()) : "";
  const safeIdea = options?.includeDesignNote && spec.idea ? escXml(spec.idea.trim()) : "";

  // Finished poster artwork (pre-rendered full poster image): display cleanly full-bleed without double-overlaying SVG controls
  if (spec.mode === "poster" && spec.originalImage && spec.image && !selectedLayer) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <image href="${escXml(spec.image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>
</svg>`;
  }

  // Pure Visual / Icon Mode: NEVER overlay poster title, sub, badge, or CTA button!
  if (spec.mode === "visual") {
    // When produced by a real AI image-edit / image-gen model, display cleanly full-bleed without fake filters
    if ((spec.originalImage || spec.isAiGeneratedImage || spec.nativeSize) && spec.image) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <image href="${escXml(spec.image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet"/>
</svg>`;
    }

    const treatment: VisualTreatment = spec.visualTreatment || "clean";
    const target: VisualTarget = spec.visualTarget || "auto";
    const pad = Math.round(Math.min(W, H) * 0.14);
    const frameW = W - pad * 2;
    const frameH = H - pad * 2;
    const frameRx = Math.round(Math.min(frameW, frameH) * (treatment === "glass" ? 0.24 : 0.18));
    const accentGlow = normalizeHex(spec.iconTint || spec.accent) || "#8B74FF";
    const secondary = normalizeHex(spec.colors[1] || spec.accent) || accentGlow;

    // Only apply SVG pixel color filter when targeting subject or both (never when target === "background")
    const colorMode = target === "background" ? undefined : spec.iconColorMode;
    const hueRotate = target === "background" ? undefined : spec.iconHueRotate;
    let filterDef = "";
    let filterAttr = "";
    const filterId = `iconFx_${hueRotate !== undefined ? `hue_${Math.round(hueRotate)}` : colorMode || "none"}_${accentGlow.slice(1)}`;

    if (hueRotate !== undefined) {
      const deg = ((Math.round(hueRotate) % 360) + 360) % 360;
      const sat = colorMode === "vivid" ? "1.18" : colorMode === "warm" ? "1.06" : "1.04";
      filterDef = `<filter id="${filterId}" color-interpolation-filters="sRGB">
        <feColorMatrix type="hueRotate" values="${deg}"/>
        <feColorMatrix type="saturate" values="${sat}"/>
      </filter>`;
      filterAttr = ` filter="url(#${filterId})"`;
    } else if (colorMode === "recolor") {
      const tr = parseInt(accentGlow.slice(1, 3), 16) / 255;
      const tg = parseInt(accentGlow.slice(3, 5), 16) / 255;
      const tb = parseInt(accentGlow.slice(5, 7), 16) / 255;
      const r1 = (0.35 + tr * 0.65).toFixed(3);
      const g1 = (0.35 + tg * 0.65).toFixed(3);
      const b1 = (0.35 + tb * 0.65).toFixed(3);
      const ro = (tr * 0.22).toFixed(3);
      const go = (tg * 0.22).toFixed(3);
      const bo = (tb * 0.22).toFixed(3);
      filterDef = `<filter id="${filterId}" color-interpolation-filters="sRGB">
        <feColorMatrix type="matrix" values="
          ${r1} 0 0 0 ${ro}
          0 ${g1} 0 0 ${go}
          0 0 ${b1} 0 ${bo}
          0 0 0 1 0"/>
      </filter>`;
      filterAttr = ` filter="url(#${filterId})"`;
    } else if (colorMode === "vivid") {
      filterDef = `<filter id="${filterId}" color-interpolation-filters="sRGB">
        <feColorMatrix type="saturate" values="1.55"/>
        <feComponentTransfer>
          <feFuncR type="linear" slope="1.12" intercept="-0.05"/>
          <feFuncG type="linear" slope="1.12" intercept="-0.05"/>
          <feFuncB type="linear" slope="1.12" intercept="-0.05"/>
        </feComponentTransfer>
      </filter>`;
      filterAttr = ` filter="url(#${filterId})"`;
    } else if (colorMode === "warm") {
      filterDef = `<filter id="${filterId}" color-interpolation-filters="sRGB">
        <feColorMatrix type="matrix" values="
          1.16 0.04 0 0 0.02
          0 1.04 0 0 0.01
          0 0 0.88 0 0
          0 0 0 1 0"/>
      </filter>`;
      filterAttr = ` filter="url(#${filterId})"`;
    } else if (colorMode === "cool") {
      filterDef = `<filter id="${filterId}" color-interpolation-filters="sRGB">
        <feColorMatrix type="matrix" values="
          0.90 0 0 0 0
          0 1.04 0.03 0 0.01
          0 0.04 1.18 0 0.03
          0 0 0 1 0"/>
      </filter>`;
      filterAttr = ` filter="url(#${filterId})"`;
    }

    // Keep neutral studio backdrop when targeting subject only
    const neutralStudioBg =
      (target === "subject" ||
        hueRotate !== undefined ||
        (Boolean(colorMode) && target !== "background" && target !== "both")) &&
      !spec.layerColors?.bg;
    const finalBg = neutralStudioBg ? "#161615" : bg;

    const bgDecor =
      !neutralStudioBg && treatment === "glass"
        ? `<radialGradient id="visGlow" cx="30%" cy="25%" r="75%">
             <stop offset="0%" stop-color="${accentGlow}" stop-opacity="0.34"/>
             <stop offset="60%" stop-color="${secondary}" stop-opacity="0.12"/>
             <stop offset="100%" stop-color="${finalBg}" stop-opacity="0"/>
           </radialGradient>
           <rect x="0" y="0" width="${W}" height="${H}" rx="28" fill="url(#visGlow)"/>`
        : !neutralStudioBg && treatment === "duotone"
          ? `<linearGradient id="visDuo" x1="0" y1="0" x2="1" y2="1">
               <stop offset="0%" stop-color="${accentGlow}" stop-opacity="0.26"/>
               <stop offset="100%" stop-color="${secondary}" stop-opacity="0.08"/>
             </linearGradient>
             <rect x="0" y="0" width="${W}" height="${H}" rx="28" fill="url(#visDuo)"/>`
          : "";

    const iconFrame = neutralStudioBg
      ? `<rect x="${pad - 8}" y="${pad - 8}" width="${frameW + 16}" height="${frameH + 16}" rx="${frameRx + 4}" fill="#ffffff" fill-opacity="0.03" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1.5"/>`
      : treatment === "glass"
        ? `<rect x="${pad - 12}" y="${pad - 12}" width="${frameW + 24}" height="${frameH + 24}" rx="${frameRx + 8}" fill="#ffffff" fill-opacity="0.07" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>`
        : treatment === "matte"
          ? `<rect x="${pad - 10}" y="${pad - 10}" width="${frameW + 20}" height="${frameH + 20}" rx="${frameRx + 6}" fill="${secondary}" fill-opacity="0.22" stroke="${accentGlow}" stroke-opacity="0.38" stroke-width="2"/>`
          : treatment === "duotone"
            ? `<rect x="${pad - 8}" y="${pad - 8}" width="${frameW + 16}" height="${frameH + 16}" rx="${frameRx + 4}" fill="none" stroke="${accentGlow}" stroke-opacity="0.55" stroke-width="3"/>`
            : "";

    const visualBody = spec.image
      ? `<clipPath id="visClip"><rect x="${pad}" y="${pad}" width="${frameW}" height="${frameH}" rx="${frameRx}"/></clipPath>
         <image href="${escXml(spec.image)}" x="${pad}" y="${pad}" width="${frameW}" height="${frameH}" preserveAspectRatio="xMidYMid meet" clip-path="url(#visClip)"${filterAttr}/>`
      : `<rect x="${pad}" y="${pad}" width="${frameW}" height="${frameH}" rx="${frameRx}" fill="${accentGlow}" fill-opacity="0.16" stroke="${accentGlow}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="10 8"/>`;

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>${filterDef}</defs>
  <rect data-layer="bg" x="0" y="0" width="${W}" height="${H}" rx="28" fill="${finalBg}"${ring("bg")} style="cursor:pointer"/>
  ${bgDecor}
  ${iconFrame}
  ${visualBody}
</svg>`;
  }

  const texture = spec.texture;
  const pattern = texture === "dots" ? '<circle cx="3" cy="3" r="1.6" fill="currentColor"/>' :
    texture === "linen" ? '<path d="M0 2H12M2 0V12" stroke="currentColor"/>' :
    texture === "lines" ? '<path d="M0 12L12 0" stroke="currentColor"/>' :
    '<path d="M0 12L12 0M0 0L12 12" stroke="currentColor"/>';
  const display = spec.typography === "display";
  const compact = spec.typography === "compact";
  const defaultPersonality: FontPersonality =
    spec.layout === "split"
      ? "editorial"
      : spec.layout === "ticket"
        ? "mono"
        : spec.layout === "hero"
          ? "geometric"
          : "grotesque";
  const typeVoice = fontProfile(spec.fontPersonality ?? defaultPersonality);
  const cropAttr =
    spec.imageCrop === "top"
      ? "xMidYMin slice"
      : spec.imageCrop === "bottom"
        ? "xMidYMax slice"
        : spec.imageCrop === "left"
          ? "xMinYMid slice"
          : spec.imageCrop === "right"
            ? "xMaxYMid slice"
            : spec.imageCrop === "contain"
              ? "xMidYMid meet"
              : "xMidYMid slice";
  const {
    titleX, titleY, textWidth, anchor, top, ctaX, ctaY, ctaW,
    gridX, gridW, gridH, tileX, tileW, ticketH, splitX, splitW,
  } = posterGeometry(W, H, spec.layout, spec.layoutVariant, spec.typography);
  const heroPhotoOpacity = spec.atmosphereLocked ? "0.72" : "0.62";
  const containBackdrop = (x: number, y: number, w: number, h: number, rx: number) =>
    spec.imageCrop === "contain"
      ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fg}" fill-opacity="0.06" stroke="${fg}" stroke-opacity="0.18" stroke-width="1.5"/>`
      : "";
  const imgTag = spec.image
    ? spec.layout === "hero"
      ? `<image href="${escXml(spec.image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="${cropAttr}" opacity="${heroPhotoOpacity}"/>
         <rect x="0" y="0" width="${W}" height="${H}" fill="url(#heroGrad)"/>`
      : spec.layout === "split"
        ? `${containBackdrop(splitX, 44, splitW, H - 170, 26)}
           <clipPath id="splitClip"><rect x="${splitX}" y="44" width="${splitW}" height="${H - 170}" rx="26"/></clipPath>
           <image href="${escXml(spec.image)}" x="${splitX}" y="44" width="${splitW}" height="${H - 170}" preserveAspectRatio="${cropAttr}" clip-path="url(#splitClip)"/>`
        : spec.layout === "ticket"
          ? `${containBackdrop(44, 44, W - 88, ticketH, 24)}
             <clipPath id="ticketClip"><rect x="44" y="44" width="${W - 88}" height="${ticketH}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="44" y="44" width="${W - 88}" height="${ticketH}" preserveAspectRatio="${cropAttr}" clip-path="url(#ticketClip)"/>`
          : `${containBackdrop(gridX, 136, gridW, gridH, 24)}
             <clipPath id="gridClip"><rect x="${gridX}" y="136" width="${gridW}" height="${gridH}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="${gridX}" y="136" width="${gridW}" height="${gridH}" preserveAspectRatio="${cropAttr}" clip-path="url(#gridClip)"/>`
    : renderProceduralVisual(
        spec,
        spec.layout === "hero"
          ? { x: 0, y: 0, w: W, h: Math.max(120, titleY - 84), rx: 28 }
          : spec.layout === "split"
            ? { x: splitX, y: 44, w: splitW, h: H - 170, rx: 26 }
            : spec.layout === "ticket"
              ? { x: 44, y: 44, w: W - 88, h: ticketH, rx: 24 }
              : { x: gridX, y: 136, w: gridW, h: gridH, rx: 24 },
        bg,
        fg,
        ctaColor,
      );

  const isTicket = spec.layout === "ticket";
  const isSplit = spec.layout === "split";
  const isGrid = spec.layout === "grid";
  const heroTopZone = spec.layout === "hero" && spec.textZone === "top";
  const effectiveTitleY = heroTopZone ? Math.round(H * 0.24) : titleY;
  const effectiveTop = heroTopZone ? 116 : top;

  const detail = detailLines(
    spec.sub,
    textWidth,
    compact ? 20 : display ? 23 : 26,
    heroTopZone ? Math.round(H * 0.28) : ctaY - effectiveTitleY,
  );
  const subY = effectiveTitleY + (detail.lines.length > 1 ? 36 : 52);
  const lastSubY = subY + (detail.lines.length - 1) * detail.step;
  const fit = fitLine;
  const heading = titleLines(
    spec.title || "",
    textWidth,
    (isSplit ? 54 : 68) * (display ? 1.32 : compact ? 0.76 : 1.02),
    effectiveTitleY - effectiveTop,
  );
  const titleSize = heading.size;
  const subSize = detail.size;
  const subMarkup = detail.lines.length <= 1 ? safeSub : detail.lines.map((line, i) =>
    `<tspan x="${titleX}" y="${subY + i * detail.step}">${escXml(line)}</tspan>`,
  ).join("");
  const textMarkup =
    heading.lines.length === 1
      ? safeTitle
      : heading.lines
          .map(
            (row, i) =>
              `<tspan x="${titleX}" y="${effectiveTitleY - (1 - i) * heading.step}">${escXml(row)}</tspan>`,
          )
          .join("");
  const backingTop = effectiveTitleY - heading.step - Math.ceil(titleSize) - 12;

  // Differentiate badge & CTA structural geometry by layout family, clamped strictly inside safe margins.
  const badgeW = Math.min(isGrid || isTicket ? 172 : 158, W - 72);
  const badgeH = isGrid ? 40 : 46;
  const badgeRx = isGrid ? 8 : isTicket ? 10 : isSplit ? 12 : 23;
  const rawBadgeX = isSplit
    ? anchor === "end"
      ? Math.max(48, Math.round(titleX - badgeW))
      : anchor === "middle"
        ? Math.round(titleX - badgeW / 2)
        : Math.round(titleX)
    : isGrid || isTicket
      ? 48
      : W - 210;
  const badgeX = Math.max(36, Math.min(rawBadgeX, W - 36 - badgeW));
  const badgeY = Math.max(36, Math.min(isSplit ? 54 : isGrid ? 50 : 54, H - 36 - badgeH));
  const ctaH = 68;
  const safeCtaW = Math.max(140, Math.min(ctaW, W - 72));
  const safeCtaX = Math.max(36, Math.min(ctaX, W - 36 - safeCtaW));
  const safeCtaY = Math.max(36, Math.min(ctaY, H - 32 - ctaH));
  const ctaRx = isGrid ? 10 : isTicket ? 14 : isSplit ? 14 : 34;

  const structureDecor = isTicket
    ? `<line x1="44" y1="${ticketH + 54}" x2="${W - 44}" y2="${ticketH + 54}" stroke="${fg}" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="10 10"/>
       <circle cx="0" cy="${ticketH + 54}" r="18" fill="${fg}" fill-opacity="0.16"/>
       <circle cx="${W}" cy="${ticketH + 54}" r="18" fill="${fg}" fill-opacity="0.16"/>`
    : isSplit
      ? `<line x1="${spec.layoutVariant === "reverse" ? splitX + splitW + 12 : splitX - 12}" y1="44" x2="${spec.layoutVariant === "reverse" ? splitX + splitW + 12 : splitX - 12}" y2="${H - 44}" stroke="${fg}" stroke-opacity="0.18" stroke-width="1.5"/>`
      : isGrid
        ? `<line x1="44" y1="112" x2="${W - 44}" y2="112" stroke="${fg}" stroke-opacity="0.22" stroke-width="1.5"/>
           <rect x="${tileX}" y="136" width="${tileW}" height="${Math.round((gridH - 16) / 2)}" rx="20" fill="${normalizeHex(spec.colors[1] || "") || ctaColor}" fill-opacity="0.26"/>
           <rect x="${tileX}" y="${152 + Math.round((gridH - 16) / 2)}" width="${tileW}" height="${Math.round((gridH - 16) / 2)}" rx="20" fill="${ctaColor}" fill-opacity="0.18"/>`
        : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" data-font="${spec.fontPersonality ?? defaultPersonality}" data-crop="${spec.imageCrop ?? "cover"}"${spec.textZone ? ` data-text-zone="${spec.textZone}"` : ""}>
  <defs>
    <linearGradient id="heroGrad" x1="0" y1="${heroTopZone ? "1" : "0"}" x2="0" y2="${heroTopZone ? "0" : "1"}">
      <stop offset="0%" stop-color="${bg}" stop-opacity="${spec.atmosphereLocked ? "0.12" : "0.18"}"/>
      <stop offset="55%" stop-color="${bg}" stop-opacity="${spec.atmosphereLocked ? "0.42" : "0.52"}"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0.95"/>
    </linearGradient>
    <linearGradient id="heroTextScrim" x1="0" y1="${heroTopZone ? "1" : "0"}" x2="0" y2="${heroTopZone ? "0" : "1"}">
      <stop offset="0%" stop-color="${bg}" stop-opacity="0"/>
      <stop offset="28%" stop-color="${bg}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0.92"/>
    </linearGradient>
  </defs>
  <rect data-layer="bg" x="0" y="0" width="${W}" height="${H}" rx="28" fill="${bg}"${ring("bg")} style="cursor:pointer"/>
  ${imgTag}
  ${texture ? `<defs><pattern id="texture" width="12" height="12" patternUnits="userSpaceOnUse" color="${fg}">${pattern}</pattern></defs>
  <rect width="${W}" height="${H}" rx="28" opacity="${Math.min(.25,Math.max(0,spec.textureOpacity ?? .14))}" fill="url(#texture)" pointer-events="none"/>` : ""}
  ${compact && !isSplit && safeCtaX === 48 ? `<line x1="${Math.round(W * 0.53) + 76}" x2="${W - 48}" y1="${safeCtaY + 34}" y2="${safeCtaY + 34}" stroke="${ctaColor}" stroke-width="3"/>` : ""}
  ${
    spec.layout === "hero" && (safeTitle || safeSub)
      ? `<rect x="0" y="${Math.max(0, backingTop - 36)}" width="${W}" height="${Math.min(H - Math.max(0, backingTop - 36), (safeSub ? lastSubY + 48 : effectiveTitleY + 56) - Math.max(0, backingTop - 36))}" fill="url(#heroTextScrim)" pointer-events="none"/>`
      : ""
  }
  ${structureDecor}
  ${
    safeIdea
      ? `<rect x="116" y="56" width="${W - 340}" height="44" rx="10" fill="${bg}"/>
        <text x="128" y="88" fill="${fg}" font-size="${fit(spec.idea || "", W - 400, 22)}" font-weight="600" letter-spacing="0" font-family="${typeVoice.bodyFamily}">${safeIdea}</text>`
      : ""
  }
  ${
    safeBadge
      ? `<g data-layer="badge" style="cursor:pointer">
    <rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="${badgeRx}" fill="${badgeColor}"${ring("badge")}/>
    <text x="${badgeX + badgeW / 2}" y="${badgeY + Math.round(badgeH * 0.65)}" text-anchor="middle" fill="${badgeInk}" font-size="${fit(spec.badge, badgeW - 18, 19)}" font-weight="700" letter-spacing="${typeVoice.badgeTracking}" font-family="${typeVoice.badgeFamily}">${safeBadge}</text>
  </g>`
      : ""
  }
  ${
    safeTitle
      ? `<text data-layer="title" text-anchor="${anchor}" x="${titleX}" y="${effectiveTitleY}" fill="${titleColor}" font-size="${titleSize}" font-weight="${typeVoice.titleWeight}" letter-spacing="${typeVoice.titleTracking}" xml:space="preserve" font-family="${typeVoice.titleFamily}"${ring("title")} style="cursor:pointer">${textMarkup}</text>`
      : ""
  }
  ${
    safeSub
      ? `<text data-layer="sub" xml:space="preserve" aria-label="${safeSub}" text-anchor="${anchor}" x="${titleX}" y="${subY}" fill="${subColor}" font-size="${subSize}" font-weight="${typeVoice.subWeight}" font-family="${typeVoice.bodyFamily}"${ring("sub")} style="cursor:pointer">${subMarkup}</text>`
      : ""
  }
  ${
    safeCta
      ? `<g data-layer="cta" style="cursor:pointer">
    <rect x="${safeCtaX}" y="${safeCtaY}" width="${safeCtaW}" height="${ctaH}" rx="${ctaRx}" fill="${ctaColor}"${ring("cta")}/>
    <text x="${safeCtaX + safeCtaW / 2}" y="${safeCtaY + 42}" text-anchor="middle" fill="${ctaInk}" font-size="${fit(spec.cta, safeCtaW - 30, 26)}" font-weight="700" font-family="${typeVoice.bodyFamily}">${safeCta}</text>
  </g>`
      : ""
  }
</svg>`;
}

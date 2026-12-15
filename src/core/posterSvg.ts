import { posterGeometry, type LayoutVariant, type PosterLayout } from "../features/exploration/posterLayouts.ts";
import { fitLine, titleLines, fontFamily } from "./typography.ts";
import { ensureContrast, normalizeHex } from "../features/exploration/colorUtils.ts";

export type LayerKey = "bg" | "title" | "sub" | "badge" | "cta";
export type ExploreMode = "visual" | "poster";
export type VisualTreatment = "clean" | "glass" | "matte" | "duotone";
export type IconColorMode = "vivid" | "recolor" | "warm" | "cool";
export type VisualTarget = "auto" | "subject" | "background" | "both";

export interface ArtworkSpec {
  mode?: ExploreMode;
  visualTreatment?: VisualTreatment;
  visualTarget?: VisualTarget;
  /** True when `image` was produced by an AI image-edit / image-gen model (render raw without fake filter) */
  isAiGeneratedImage?: boolean;
  originalImage?: boolean;
  nativeSize?: [number, number];
  quality?: import("./imageQuality.ts").QualityReport;
  /** Applied directly to the icon/image pixels via SVG filter (never alters background) */
  iconColorMode?: IconColorMode;
  iconTint?: string;
  /** Hue rotation in degrees (0-360) applied to icon pixels; preserves white highlights & alpha */
  iconHueRotate?: number;
  texture?: "dots" | "linen" | "lines" | "mesh";
  typography?: "balanced" | "display" | "compact";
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

/**
 * 生成可局部选中（data-layer）且可直接渲染为高清 PNG / SVG 的真实海报矢量图
 */
export function renderArtworkSvg(
  spec: ArtworkSpec,
  selectedLayer?: LayerKey | null,
  scope?: string,
): string {
  const markup = renderSvg(spec, selectedLayer);
  if (!scope) return markup;
  const prefix = scope.replace(/[^a-zA-Z0-9_-]/g, "_") + "_";
  return markup.replace(/( id="|="url\(#)([a-zA-Z0-9_]+)/g, (_, attr, id) => attr + prefix + id);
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
function renderSvg(spec: ArtworkSpec, selectedLayer?: LayerKey | null): string {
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
  const safeIdea = spec.idea ? escXml(spec.idea.trim()) : "";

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
  const {
    titleX, titleY, textWidth, anchor, top, ctaX, ctaY, ctaW,
    gridX, gridW, gridH, tileX, tileW, ticketH, splitX, splitW,
  } = posterGeometry(W, H, spec.layout, spec.layoutVariant, spec.typography);
  const imgTag = spec.image
    ? spec.layout === "hero"
      ? `<image href="${escXml(spec.image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" opacity="0.62"/>
         <rect x="0" y="0" width="${W}" height="${H}" fill="url(#heroGrad)"/>`
      : spec.layout === "split"
        ? `<clipPath id="splitClip"><rect x="${splitX}" y="44" width="${splitW}" height="${H - 170}" rx="26"/></clipPath>
           <image href="${escXml(spec.image)}" x="${splitX}" y="44" width="${splitW}" height="${H - 170}" preserveAspectRatio="xMidYMid slice" clip-path="url(#splitClip)"/>`
        : spec.layout === "ticket"
          ? `<clipPath id="ticketClip"><rect x="44" y="44" width="${W - 88}" height="${ticketH}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="44" y="44" width="${W - 88}" height="${ticketH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#ticketClip)"/>`
          : `<clipPath id="gridClip"><rect x="${gridX}" y="136" width="${gridW}" height="${gridH}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="${gridX}" y="136" width="${gridW}" height="${gridH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#gridClip)"/>`
    : "";

  const isTicket = spec.layout === "ticket";
  const isSplit = spec.layout === "split";
  const isGrid = spec.layout === "grid";

  const subY = titleY + 52;
  const fit = fitLine;
  const heading = titleLines(
    spec.title || "",
    textWidth,
    (isSplit ? 54 : 66) * (display ? 1.24 : compact ? 0.78 : 1),
    titleY - top,
  );
  const titleSize = heading.size;
  const subSize = fit(spec.sub, textWidth, compact ? 22 : 26, 500);
  const textMarkup =
    heading.lines.length === 1
      ? safeTitle
      : heading.lines
          .map(
            (row, i) =>
              `<tspan x="${titleX}" y="${titleY - (1 - i) * heading.step}">${escXml(row)}</tspan>`,
          )
          .join("");
  const backingTop = titleY - heading.step - Math.ceil(titleSize) - 12;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <linearGradient id="heroGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bg}" stop-opacity="0.18"/>
      <stop offset="55%" stop-color="${bg}" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0.95"/>
    </linearGradient>
  </defs>
  <rect data-layer="bg" x="0" y="0" width="${W}" height="${H}" rx="28" fill="${bg}"${ring("bg")} style="cursor:pointer"/>
  ${imgTag}
  ${texture ? `<defs><pattern id="texture" width="12" height="12" patternUnits="userSpaceOnUse" color="${fg}">${pattern}</pattern></defs>
  <rect width="${W}" height="${H}" rx="28" opacity="0.14" fill="url(#texture)" pointer-events="none"/>` : ""}
  ${compact && !isSplit && ctaX === 48 ? `<line x1="${Math.round(W * 0.53) + 76}" x2="${W - 48}" y1="${ctaY + 34}" y2="${ctaY + 34}" stroke="${ctaColor}" stroke-width="3"/>` : ""}
  ${
    spec.image && spec.layout === "hero" && (safeTitle || safeSub)
      ? `<rect x="36" y="${backingTop}" width="${W - 72}" height="${(safeSub ? subY + 14 : titleY + 20) - backingTop}" rx="16" fill="${bg}"/>`
      : ""
  }
  ${
    isTicket
      ? `<line x1="44" y1="${ticketH + 50}" x2="${W - 44}" y2="${ticketH + 50}" stroke="${fg}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="10 10"/>`
      : ""
  }
  ${
    isGrid
      ? `<rect x="${tileX}" y="136" width="${tileW}" height="${Math.round((gridH - 16) / 2)}" rx="20" fill="${normalizeHex(spec.colors[1] || "") || ctaColor}" fill-opacity="0.26"/>
         <rect x="${tileX}" y="${152 + Math.round((gridH - 16) / 2)}" width="${tileW}" height="${Math.round((gridH - 16) / 2)}" rx="20" fill="${ctaColor}" fill-opacity="0.18"/>`
      : ""
  }
  ${
    safeIdea
      ? `<rect x="116" y="56" width="${W - 340}" height="44" rx="10" fill="${bg}"/>
        <text x="128" y="88" fill="${fg}" font-size="${fit(spec.idea || "", W - 400, 22)}" font-weight="600" letter-spacing="0" font-family="${fontFamily}">${safeIdea}</text>`
      : ""
  }
  ${
    safeBadge
      ? `<g data-layer="badge" style="cursor:pointer">
    <rect x="${W - 210}" y="54" width="158" height="46" rx="23" fill="${badgeColor}"${ring("badge")}/>
    <text x="${W - 131}" y="84" text-anchor="middle" fill="${badgeInk}" font-size="${fit(spec.badge, 140, 20)}" font-weight="700" font-family="${fontFamily}">${safeBadge}</text>
  </g>`
      : ""
  }
  ${
    safeTitle
      ? `<text data-layer="title" text-anchor="${anchor}" x="${titleX}" y="${titleY}" fill="${titleColor}" font-size="${titleSize}" font-weight="800" xml:space="preserve" font-family="${fontFamily}"${ring("title")} style="cursor:pointer">${textMarkup}</text>`
      : ""
  }
  ${
    safeSub
      ? `<text data-layer="sub" text-anchor="${anchor}" x="${titleX}" y="${subY}" fill="${subColor}" font-size="${subSize}" font-weight="500" font-family="${fontFamily}"${ring("sub")} style="cursor:pointer">${safeSub}</text>`
      : ""
  }
  ${
    safeCta
      ? `<g data-layer="cta" style="cursor:pointer">
    <rect x="${ctaX}" y="${ctaY}" width="${ctaW}" height="68" rx="34" fill="${ctaColor}"${ring("cta")}/>
    <text x="${ctaX + ctaW / 2}" y="${ctaY + 42}" text-anchor="middle" fill="${ctaInk}" font-size="${fit(spec.cta, ctaW - 30, 26)}" font-weight="700" font-family="${fontFamily}">${safeCta}</text>
  </g>`
      : ""
  }
</svg>`;
}

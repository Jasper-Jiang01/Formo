export type LayerKey = "bg" | "title" | "sub" | "badge" | "cta";

export interface ArtworkSpec {
  layout: "hero" | "ticket" | "split" | "grid";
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
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#111217";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? "#14161e" : "#f8fafc";
}

export function dimensionsForRatio(ratio: string): [number, number] {
  if (ratio === "1:1") return [720, 720];
  if (ratio === "16:9") return [960, 540];
  if (ratio === "9:16") return [640, 1136];
  return [720, 960]; // default 3:4
}

/**
 * 生成可局部选中（data-layer）且可直接渲染为高清 PNG / SVG 的真实海报矢量图
 */
export function renderArtworkSvg(spec: ArtworkSpec, selectedLayer?: LayerKey | null): string {
  const [W, H] = dimensionsForRatio(spec.ratio);
  const bg = spec.layerColors?.bg || spec.bg;
  const fg = spec.fg || contrastInk(bg);
  const titleColor = spec.layerColors?.title || fg;
  const subColor = spec.layerColors?.sub || fg;
  const badgeColor = spec.layerColors?.badge || spec.accent;
  const ctaColor = spec.layerColors?.cta || spec.accent;
  const ctaInk = contrastInk(ctaColor);
  const badgeInk = contrastInk(badgeColor);

  const ring = (key: LayerKey) =>
    selectedLayer === key ? ' stroke="#a78bfa" stroke-width="4" stroke-dasharray="10 6"' : "";

  const safeTitle = escXml(spec.title || "创意主视觉");
  const safeSub = escXml(spec.sub || "Altera Studio · 灵感探索");
  const safeBadge = escXml(spec.badge || "EDITION 07");
  const safeCta = escXml(spec.cta || "立即报名");
  const safeIdea = escXml(spec.idea || "ALTERA STUDIO");

  const imgTag = spec.image
    ? spec.layout === "hero"
      ? `<image href="${escXml(spec.image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" opacity="0.62"/>
         <rect x="0" y="0" width="${W}" height="${H}" fill="url(#heroGrad)"/>`
      : spec.layout === "split"
        ? `<clipPath id="splitClip"><rect x="${Math.round(W * 0.48)}" y="44" width="${Math.round(W * 0.46)}" height="${H - 170}" rx="26"/></clipPath>
           <image href="${escXml(spec.image)}" x="${Math.round(W * 0.48)}" y="44" width="${Math.round(W * 0.46)}" height="${H - 170}" preserveAspectRatio="xMidYMid slice" clip-path="url(#splitClip)"/>`
        : spec.layout === "ticket"
          ? `<clipPath id="ticketClip"><rect x="44" y="44" width="${W - 88}" height="${Math.round(H * 0.36)}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="44" y="44" width="${W - 88}" height="${Math.round(H * 0.36)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#ticketClip)"/>`
          : `<clipPath id="gridClip"><rect x="44" y="136" width="${Math.round(W * 0.54)}" height="${Math.round(H * 0.48)}" rx="24"/></clipPath>
             <image href="${escXml(spec.image)}" x="44" y="136" width="${Math.round(W * 0.54)}" height="${Math.round(H * 0.48)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#gridClip)"/>`
    : "";

  const isTicket = spec.layout === "ticket";
  const isSplit = spec.layout === "split";
  const isGrid = spec.layout === "grid";

  const titleX = isSplit ? 48 : 52;
  const titleY = isTicket ? Math.round(H * 0.56) : isSplit ? Math.round(H * 0.42) : isGrid ? Math.round(H * 0.74) : Math.round(H * 0.64);
  const subY = titleY + 56;
  const ctaX = 48;
  const ctaY = H - 108;
  const ctaW = isSplit ? Math.round(W * 0.38) : W - 96;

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
  ${
    isTicket
      ? `<line x1="44" y1="${Math.round(H * 0.44)}" x2="${W - 44}" y2="${Math.round(H * 0.44)}" stroke="${fg}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="10 10"/>`
      : ""
  }
  ${
    isGrid
      ? `<rect x="${Math.round(W * 0.62)}" y="136" width="${Math.round(W * 0.32)}" height="${Math.round(H * 0.22)}" rx="20" fill="${spec.colors[1] || ctaColor}" fill-opacity="0.26"/>
         <rect x="${Math.round(W * 0.62)}" y="${152 + Math.round(H * 0.22)}" width="${Math.round(W * 0.32)}" height="${Math.round(H * 0.24)}" rx="20" fill="${ctaColor}" fill-opacity="0.18"/>`
      : ""
  }
  <text x="52" y="88" fill="${fg}" fill-opacity="0.72" font-size="22" font-weight="600" letter-spacing="3" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${safeIdea}</text>
  <g data-layer="badge" style="cursor:pointer">
    <rect x="${W - 210}" y="54" width="158" height="46" rx="23" fill="${badgeColor}"${ring("badge")}/>
    <text x="${W - 131}" y="84" text-anchor="middle" fill="${badgeInk}" font-size="20" font-weight="700" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${safeBadge}</text>
  </g>
  <text data-layer="title" x="${titleX}" y="${titleY}" fill="${titleColor}" font-size="${isSplit ? 54 : 66}" font-weight="800" letter-spacing="-1.5" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif"${ring("title")} style="cursor:pointer">${safeTitle}</text>
  <text data-layer="sub" x="${titleX}" y="${subY}" fill="${subColor}" fill-opacity="0.82" font-size="26" font-weight="500" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif"${ring("sub")} style="cursor:pointer">${safeSub}</text>
  <g data-layer="cta" style="cursor:pointer">
    <rect x="${ctaX}" y="${ctaY}" width="${ctaW}" height="68" rx="34" fill="${ctaColor}"${ring("cta")}/>
    <text x="${ctaX + ctaW / 2}" y="${ctaY + 42}" text-anchor="middle" fill="${ctaInk}" font-size="26" font-weight="700" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${safeCta}</text>
  </g>
</svg>`;
}

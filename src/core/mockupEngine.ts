import type { CanvasNode } from "./types.ts";
import { DEFAULT_AI_CONFIG } from "./aiConfig.ts";
import {
  type Capabilities,
  effectiveConfig,
  creditShortfall,
  needsCloudAuth,
  platformQuality,
  type Quality,
  quote,
} from "./platform.ts";
import { renderArtworkSvg, type ArtworkSpec } from "./posterSvg.ts";

export function mockupEditQuality(service: Capabilities, preferred: Quality) {
  return platformQuality(service, preferred, "edit");
}

/** One explicit cloud edit, independent of the workspace's local or developer mode. */
export function quoteMockupEdit(service: Capabilities, preferred: Quality) {
  if (needsCloudAuth(service)) throw new Error("请先登录后使用 AI 实景");
  const quality = mockupEditQuality(service, preferred);
  if (!quality) throw new Error("暂无可用的实景精修模型，仍可使用免费实时贴图");
  const config = effectiveConfig("smart", quality, DEFAULT_AI_CONFIG, service);
  if (!config.platform) throw new Error("无法读取实景精修模型，请稍后重试");
  const { cost, offer } = quote(config.platform, "edit", 1);
  if (!Number.isFinite(cost) || cost < 0) throw new Error("无法获取实景精修报价，请稍后重试");
  const shortfall = creditShortfall(cost, service.usage.available);
  return { config, quality, cost, offer, shortfall };
}

export type MockupSceneId =
  | "lightbox"
  | "street_wall"
  | "tote_bag"
  | "magazine"
  | "phone_screen"
  | "coffee_cup";

export type MockupFitMode = "cover" | "contain";

export type MockupLightingId = "natural" | "studio" | "night";

export interface MockupSceneDef {
  id: MockupSceneId;
  label: string;
  short: string;
  category: string;
  aiPrompt: string;
}

export interface MockupState {
  sceneId: MockupSceneId;
  fitMode: MockupFitMode;
  lighting: MockupLightingId;
  viewMode: "single" | "grid";
  /** Per-scene AI photorealistic refined data URLs (kept local, never exported in recipes) */
  refinedStamps?: Partial<Record<MockupSceneId, string>>;
  refinedImages?: Partial<Record<MockupSceneId, string>>;
  /** Whether to show AI refined image when available for current scene */
  preferRefined?: boolean;
}

export const MOCKUP_SCENES: MockupSceneDef[] = [
  {
    id: "lightbox",
    label: "地铁广告灯箱",
    short: "地铁灯箱",
    category: "户外广告",
    aiPrompt:
      "Photorealistic subway station illuminated advertising lightbox mockup, sleek dark anodized aluminum frame mounted on modern architectural tiled transit wall, subtle glass reflections, natural ambient tunnel lighting and soft floor reflection, ultra-sharp commercial photography",
  },
  {
    id: "street_wall",
    label: "街头海报墙",
    short: "海报墙",
    category: "户外视觉",
    aiPrompt:
      "Photorealistic urban concrete street wall poster mockup, matte archival wheatpaste poster paper with subtle paper grain and crisp glued edges, natural afternoon sunlight casting soft architectural shadows across the wall, editorial street photography",
  },
  {
    id: "tote_bag",
    label: "帆布手提袋",
    short: "手提袋",
    category: "品牌周边",
    aiPrompt:
      "Photorealistic heavy unbleached cotton canvas tote bag mockup in minimalist studio setting, natural woven textile texture, subtle fabric creases and realistic screen-printed ink absorption on the bag surface, soft directional daylight, commercial product photography",
  },
  {
    id: "magazine",
    label: "杂志封面",
    short: "杂志封面",
    category: "出版印刷",
    aiPrompt:
      "Photorealistic editorial art magazine cover lying at a refined perspective angle on a warm architectural stone tabletop, subtle coated paper sheen, visible spine crease and crisp page stack edge, soft natural window light and realistic contact shadow",
  },
  {
    id: "phone_screen",
    label: "手机屏幕",
    short: "手机屏幕",
    category: "数字界面",
    aiPrompt:
      "Photorealistic flagship titanium smartphone resting on a minimalist dark matte slate studio surface, crisp OLED screen display with subtle diagonal glass reflection and soft ambient shadows, clean commercial tech product photography",
  },
  {
    id: "coffee_cup",
    label: "咖啡杯",
    short: "咖啡杯",
    category: "包装衍生",
    aiPrompt:
      "Photorealistic specialty cafe takeaway paper coffee cup with matte black lid on a minimalist wooden cafe counter, artwork naturally wrapped around the tapered cylindrical cup with subtle paper texture, realistic curved specular highlight and soft ambient depth of field",
  },
];

export const MOCKUP_LIGHTING_PRESETS: { id: MockupLightingId; label: string }[] = [
  { id: "natural", label: "自然柔光" },
  { id: "studio", label: "棚拍质感" },
  { id: "night", label: "夜景氛围" },
];

export function createDefaultMockupState(sceneId: MockupSceneId = "lightbox"): MockupState {
  return {
    sceneId,
    fitMode: "cover",
    lighting: "natural",
    viewMode: "single",
    preferRefined: true,
  };
}

export function getMockupScene(sceneId: MockupSceneId): MockupSceneDef {
  return MOCKUP_SCENES.find((s) => s.id === sceneId) ?? MOCKUP_SCENES[0]!;
}

export function buildMockupAiPrompt(sceneId: MockupSceneId, lighting: MockupLightingId): string {
  const scene = getMockupScene(sceneId);
  const lightNote =
    lighting === "night"
      ? "moody evening ambient lighting, subtle cool-warm contrast, cinematic atmosphere"
      : lighting === "studio"
        ? "crisp controlled studio softbox lighting, high micro-contrast, commercial catalog finish"
        : "soft diffused natural daylight, clean balanced highlights and organic shadows";
  return [
    "Transform this composite mockup preview into an ultra-realistic commercial presentation photograph.",
    scene.aiPrompt + ".",
    `Lighting mood: ${lightNote}.`,
    "CRITICAL CONSTRAINT: Keep the printed/displayed graphic design artwork 100% faithful to the input image—preserve all exact text, typography, logo proportions, colors, subject matter, and layout without altering, distorting, or adding any extra text.",
    "Enhance only the physical environment, material realism (paper grain, glass reflections, fabric weave, lighting falloff, natural shadows, and subtle depth of field).",
  ].join(" ");
}

interface MockupVisual {
  sourceId: number;
  image?: string;
  artwork?: ArtworkSpec;
  label?: string;
  retained: boolean;
}

type MockupInput =
  | { visual: MockupVisual; message?: never }
  | { visual?: never; message: string };

/** Resolve the visible copy on the connected card, without following its input wires. */
export function resolveMockupInput(src: CanvasNode, directionLabel?: string): MockupInput {
  if (src.disabled) return { message: "上游已暂停，请先启用上游节点" };
  if (src.status === "running") return { message: "上游正在生成，完成后会自动预览" };
  if (src.status === "error") return { message: "上游生成失败，请先重试" };

  const retained = Boolean(src.stale || src.status === "stale");
  // A disconnected edit can still display a historical bitmap. Only reuse a direction
  // that syncEditInputs verified against its live, connected exploration.
  if (retained && src.kind === "edit" && !src.editLink?.retainedDirection)
    return { message: src.reason || "编辑稿暂不可用，请检查上游连接" };
  if (retained && src.kind !== "edit" && src.kind !== "generate")
    return { message: "上游画稿待更新，请先更新上游节点" };

  if (src.kind === "material" && (!src.materialResult || !src.image))
    return { message: "请先在材质转换节点应用效果" };
  let artwork = src.kind === "material" ? undefined : src.artwork;
  let label: string | undefined;
  if (src.kind === "generate") {
    const picked = directionLabel
      ? src.directions?.find((d) => d.label === directionLabel)
      : src.directions?.[src.keepIdx ?? 0] ?? src.directions?.[0];
    if (!picked?.artwork || picked.error) return { message: "请先生成或选择可用的探索方向" };
    artwork = picked.artwork;
    label = "方向 " + picked.label;
  } else if (src.kind === "edit") {
    label = src.editLink?.label ? "编辑 · 方向 " + src.editLink.label : "编辑稿";
    // EditNode shows an applied bitmap ahead of the earlier visual artwork.
    if (src.image && artwork?.mode === "visual" && src.image !== artwork.image) artwork = undefined;
  }
  const image = artwork?.image || src.image;
  if (!artwork && !image) return { message: "上游暂无画稿，添加画面后会自动预览" };
  return { visual: { sourceId: src.id, image, artwork, label, retained } };
}

/**
 * Load either a direct image URL/dataURL or rasterize an ArtworkSpec (including poster typography)
 * into an HTMLImageElement for instant canvas compositing.
 */
export async function loadMockupSourceImage(source: {
  image?: string;
  artwork?: ArtworkSpec;
}): Promise<HTMLImageElement | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;

  // For poster mode (with text/layout) or vector artwork without a raw photo, rasterize the full SVG
  const needsSvg =
    Boolean(source.artwork) &&
    (source.artwork!.mode !== "visual" || !source.artwork!.image);

  let srcUrl = source.image || source.artwork?.image || "";
  let revokeUrl: string | null = null;

  if (needsSvg && source.artwork) {
    const svgMarkup = renderArtworkSvg(source.artwork, null, "mockup-src");
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    srcUrl = URL.createObjectURL(blob);
    revokeUrl = srcUrl;
  }

  if (!srcUrl) return null;

  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("无法加载样机贴图源"));
      img.src = srcUrl;
    });
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
  }
}

/** Compute source crop rect (sx, sy, sw, sh) to fit an image into target aspect ratio. */
function computeFitRect(
  imgW: number,
  imgH: number,
  targetW: number,
  targetH: number,
  fitMode: MockupFitMode,
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } {
  const imgRatio = imgW / Math.max(1, imgH);
  const dstRatio = targetW / Math.max(1, targetH);

  if (fitMode === "cover") {
    if (imgRatio > dstRatio) {
      const sw = imgH * dstRatio;
      return { sx: (imgW - sw) / 2, sy: 0, sw, sh: imgH, dx: 0, dy: 0, dw: targetW, dh: targetH };
    }
    const sh = imgW / dstRatio;
    return { sx: 0, sy: (imgH - sh) / 2, sw: imgW, sh, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  // contain
  if (imgRatio > dstRatio) {
    const dh = targetW / imgRatio;
    return { sx: 0, sy: 0, sw: imgW, sh: imgH, dx: 0, dy: (targetH - dh) / 2, dw: targetW, dh };
  }
  const dw = targetH * imgRatio;
  return { sx: 0, sy: 0, sw: imgW, sh: imgH, dx: (targetW - dw) / 2, dy: 0, dw, dh: targetH };
}

/** Prepare a clean normalized offscreen canvas of the artwork fitted to a target surface size. */
function prepareFittedSurface(
  img: HTMLImageElement,
  surfaceW: number,
  surfaceH: number,
  fitMode: MockupFitMode,
  matteBg = "#f5f4f0",
): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = Math.max(2, Math.round(surfaceW));
  off.height = Math.max(2, Math.round(surfaceH));
  const ctx = off.getContext("2d")!;
  ctx.fillStyle = matteBg;
  ctx.fillRect(0, 0, off.width, off.height);
  const nw = img.naturalWidth || img.width || off.width;
  const nh = img.naturalHeight || img.height || off.height;
  const r = computeFitRect(nw, nh, off.width, off.height, fitMode);
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
  return off;
}

type Pt = [number, number];

/** Draw an offscreen surface warped onto a convex 4-point quad using subdivided affine triangles. */
function drawPerspectiveQuad(
  ctx: CanvasRenderingContext2D,
  surface: HTMLCanvasElement,
  tl: Pt,
  tr: Pt,
  br: Pt,
  bl: Pt,
  grid = 10,
): void {
  const sw = surface.width;
  const sh = surface.height;

  const lerpPt = (u: number, v: number): Pt => {
    const topX = tl[0] + (tr[0] - tl[0]) * u;
    const topY = tl[1] + (tr[1] - tl[1]) * u;
    const botX = bl[0] + (br[0] - bl[0]) * u;
    const botY = bl[1] + (br[1] - bl[1]) * u;
    return [topX + (botX - topX) * v, topY + (botY - topY) * v];
  };

  const drawTri = (
    s0: Pt,
    s1: Pt,
    s2: Pt,
    d0: Pt,
    d1: Pt,
    d2: Pt,
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0[0], d0[1]);
    ctx.lineTo(d1[0], d1[1]);
    ctx.lineTo(d2[0], d2[1]);
    ctx.closePath();
    ctx.clip();

    const denom = s0[0] * (s1[1] - s2[1]) + s1[0] * (s2[1] - s0[1]) + s2[0] * (s0[1] - s1[1]);
    if (Math.abs(denom) < 1e-6) {
      ctx.restore();
      return;
    }
    const a = (d0[0] * (s1[1] - s2[1]) + d1[0] * (s2[1] - s0[1]) + d2[0] * (s0[1] - s1[1])) / denom;
    const b = (d0[1] * (s1[1] - s2[1]) + d1[1] * (s2[1] - s0[1]) + d2[1] * (s0[1] - s1[1])) / denom;
    const c = (d0[0] * (s2[0] - s1[0]) + d1[0] * (s0[0] - s2[0]) + d2[0] * (s1[0] - s0[0])) / denom;
    const d = (d0[1] * (s2[0] - s1[0]) + d1[1] * (s0[0] - s2[0]) + d2[1] * (s1[0] - s0[0])) / denom;
    const e =
      (d0[0] * (s1[0] * s2[1] - s2[0] * s1[1]) +
        d1[0] * (s2[0] * s0[1] - s0[0] * s2[1]) +
        d2[0] * (s0[0] * s1[1] - s1[0] * s0[1])) /
      denom;
    const f =
      (d0[1] * (s1[0] * s2[1] - s2[0] * s1[1]) +
        d1[1] * (s2[0] * s0[1] - s0[0] * s2[1]) +
        d2[1] * (s0[0] * s1[1] - s1[0] * s0[1])) /
      denom;

    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(surface, 0, 0);
    ctx.restore();
  };

  for (let iy = 0; iy < grid; iy++) {
    const v0 = iy / grid;
    const v1 = (iy + 1) / grid;
    for (let ix = 0; ix < grid; ix++) {
      const u0 = ix / grid;
      const u1 = (ix + 1) / grid;
      const p00 = lerpPt(u0, v0);
      const p10 = lerpPt(u1, v0);
      const p11 = lerpPt(u1, v1);
      const p01 = lerpPt(u0, v1);
      const s00: Pt = [u0 * sw, v0 * sh];
      const s10: Pt = [u1 * sw, v0 * sh];
      const s11: Pt = [u1 * sw, v1 * sh];
      const s01: Pt = [u0 * sw, v1 * sh];
      drawTri(s00, s10, s11, p00, p10, p11);
      drawTri(s00, s11, s01, p00, p11, p01);
    }
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function applyLightingPass(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lighting: MockupLightingId,
) {
  ctx.save();
  if (lighting === "night") {
    const nightGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.14, w * 0.5, h * 0.5, w * 0.72);
    nightGrad.addColorStop(0, "rgba(18, 28, 52, 0.04)");
    nightGrad.addColorStop(1, "rgba(6, 10, 22, 0.48)");
    ctx.fillStyle = nightGrad;
    ctx.fillRect(0, 0, w, h);
  } else if (lighting === "studio") {
    const studioGrad = ctx.createLinearGradient(0, 0, w, h);
    studioGrad.addColorStop(0, "rgba(255,255,255,0.08)");
    studioGrad.addColorStop(0.5, "rgba(255,255,255,0)");
    studioGrad.addColorStop(1, "rgba(0,0,0,0.16)");
    ctx.fillStyle = studioGrad;
    ctx.fillRect(0, 0, w, h);
  } else {
    const warmGrad = ctx.createLinearGradient(0, 0, w * 0.85, h);
    warmGrad.addColorStop(0, "rgba(255, 246, 232, 0.07)");
    warmGrad.addColorStop(1, "rgba(18, 16, 14, 0.12)");
    ctx.fillStyle = warmGrad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/** 1. 地铁广告灯箱 (Subway Illuminated Lightbox) */
function renderLightbox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  lighting: MockupLightingId,
) {
  // Architectural subway tile wall
  const wallGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (lighting === "night") {
    wallGrad.addColorStop(0, "#12151c");
    wallGrad.addColorStop(0.75, "#191d26");
    wallGrad.addColorStop(1, "#0d0f14");
  } else {
    wallGrad.addColorStop(0, "#1f232b");
    wallGrad.addColorStop(0.75, "#282d37");
    wallGrad.addColorStop(1, "#161920");
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural wall panel seams
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = Math.max(1, w * 0.0012);
  const cols = 8;
  for (let i = 1; i < cols; i++) {
    const x = (w / cols) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h * 0.86);
    ctx.stroke();
  }
  const rows = 4;
  for (let j = 1; j < rows; j++) {
    const y = (h * 0.86 * j) / rows;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Floor plane at bottom
  const floorY = h * 0.86;
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, h);
  floorGrad.addColorStop(0, "#101218");
  floorGrad.addColorStop(1, "#090b0f");
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, w, h - floorY);

  // Lightbox frame geometry
  const frameW = w * 0.44;
  const frameH = h * 0.74;
  const frameX = (w - frameW) / 2;
  const frameY = h * 0.08;
  const bezel = Math.round(w * 0.015);

  // Backlight ambient wall halo
  const halo = ctx.createRadialGradient(
    w / 2,
    frameY + frameH / 2,
    frameW * 0.2,
    w / 2,
    frameY + frameH / 2,
    frameW * 0.95,
  );
  halo.addColorStop(0, lighting === "night" ? "rgba(180, 210, 255, 0.20)" : "rgba(255, 250, 240, 0.14)");
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  // Frame drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.68)";
  ctx.shadowBlur = w * 0.04;
  ctx.shadowOffsetY = h * 0.018;
  roundedRectPath(ctx, frameX, frameY, frameW, frameH, w * 0.008);
  ctx.fillStyle = "#111318";
  ctx.fill();
  ctx.restore();

  // Metallic bezel highlight
  const bezelGrad = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
  bezelGrad.addColorStop(0, "#3a3f4a");
  bezelGrad.addColorStop(0.5, "#1a1d24");
  bezelGrad.addColorStop(1, "#2a2e38");
  roundedRectPath(ctx, frameX, frameY, frameW, frameH, w * 0.008);
  ctx.fillStyle = bezelGrad;
  ctx.fill();

  // Artwork illuminated area
  const artX = frameX + bezel;
  const artY = frameY + bezel;
  const artW = frameW - bezel * 2;
  const artH = frameH - bezel * 2;
  const surface = prepareFittedSurface(img, artW, artH, fitMode, "#ffffff");

  ctx.save();
  roundedRectPath(ctx, artX, artY, artW, artH, w * 0.003);
  ctx.clip();
  ctx.drawImage(surface, artX, artY, artW, artH);

  // Subtle backlit edge vignette + inner bezel shadow
  const innerShadow = ctx.createRadialGradient(
    artX + artW / 2,
    artY + artH / 2,
    artW * 0.35,
    artX + artW / 2,
    artY + artH / 2,
    artH * 0.72,
  );
  innerShadow.addColorStop(0, "rgba(255,255,255,0.06)");
  innerShadow.addColorStop(1, "rgba(0,0,0,0.16)");
  ctx.fillStyle = innerShadow;
  ctx.fillRect(artX, artY, artW, artH);

  // Crisp diagonal glass reflection streak
  const gloss = ctx.createLinearGradient(artX, artY, artX + artW * 0.8, artY + artH * 0.65);
  gloss.addColorStop(0, "rgba(255,255,255,0.14)");
  gloss.addColorStop(0.32, "rgba(255,255,255,0.03)");
  gloss.addColorStop(0.33, "rgba(255,255,255,0)");
  gloss.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gloss;
  ctx.fillRect(artX, artY, artW, artH);
  ctx.restore();

  // Subtle floor reflection under lightbox
  const refl = ctx.createRadialGradient(w / 2, floorY + h * 0.03, w * 0.04, w / 2, floorY + h * 0.04, frameW * 0.65);
  refl.addColorStop(0, "rgba(255,255,255,0.10)");
  refl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = refl;
  ctx.fillRect(0, floorY, w, h - floorY);
}

/** 2. 街头海报墙 (Urban Concrete Street Poster Wall) */
function renderStreetWall(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  lighting: MockupLightingId,
) {
  // Architectural concrete wall
  const wallGrad = ctx.createLinearGradient(0, 0, w, h);
  if (lighting === "night") {
    wallGrad.addColorStop(0, "#2b2c30");
    wallGrad.addColorStop(1, "#18191d");
  } else {
    wallGrad.addColorStop(0, "#d8d4cc");
    wallGrad.addColorStop(0.55, "#c9c4bb");
    wallGrad.addColorStop(1, "#b4afa6");
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete panel joints & tie-rod dots
  ctx.strokeStyle = lighting === "night" ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
  ctx.lineWidth = Math.max(1, w * 0.0014);
  for (const xFrac of [0.22, 0.78]) {
    ctx.beginPath();
    ctx.moveTo(w * xFrac, 0);
    ctx.lineTo(w * xFrac, h);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();

  ctx.fillStyle = lighting === "night" ? "rgba(0,0,0,0.35)" : "rgba(0,0,0,0.12)";
  for (const xFrac of [0.11, 0.89]) {
    for (const yFrac of [0.22, 0.78]) {
      ctx.beginPath();
      ctx.arc(w * xFrac, h * yFrac, w * 0.0045, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Main poster geometry
  const pW = w * 0.44;
  const pH = h * 0.76;
  const pX = (w - pW) / 2;
  const pY = (h - pH) / 2;
  const surface = prepareFittedSurface(img, pW, pH, fitMode, "#f6f5f0");

  // Crisp wall contact shadow
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = w * 0.022;
  ctx.shadowOffsetX = w * 0.008;
  ctx.shadowOffsetY = h * 0.012;
  ctx.fillStyle = "#f4f3ee";
  ctx.fillRect(pX, pY, pW, pH);
  ctx.restore();

  // Draw poster artwork
  ctx.drawImage(surface, pX, pY, pW, pH);

  // Subtle wheatpaste paper sheen & micro crease
  const paperCrease = ctx.createLinearGradient(pX, pY, pX + pW, pY + pH);
  paperCrease.addColorStop(0, "rgba(255,255,255,0.08)");
  paperCrease.addColorStop(0.48, "rgba(0,0,0,0.02)");
  paperCrease.addColorStop(0.51, "rgba(255,255,255,0.04)");
  paperCrease.addColorStop(1, "rgba(0,0,0,0.06)");
  ctx.fillStyle = paperCrease;
  ctx.fillRect(pX, pY, pW, pH);

  // Architectural diagonal sunlight / shadow cast across top-left corner
  const sunShadow = ctx.createLinearGradient(0, 0, w * 0.68, h * 0.62);
  sunShadow.addColorStop(0, "rgba(0,0,0,0.18)");
  sunShadow.addColorStop(0.45, "rgba(0,0,0,0.05)");
  sunShadow.addColorStop(0.47, "rgba(255,252,240,0.06)");
  sunShadow.addColorStop(1, "rgba(255,252,240,0)");
  ctx.fillStyle = sunShadow;
  ctx.fillRect(0, 0, w, h);
}

let totePlate: Promise<HTMLImageElement> | undefined;

/** Only decoded for a tote or grid preview. Reuse the same local plate at export. */
export function loadTotePlate() {
  return totePlate ??= new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      totePlate = undefined;
      reject(new Error("帆布袋底图加载失败，请重试"));
    };
    img.src = new URL("../assets/cotton-tote.jpg", import.meta.url).href;
  });
}

/** The printable square sits between the stitched hem and the lower gusset. */
function renderToteBag(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  plate: HTMLImageElement,
) {
  ctx.drawImage(plate, 0, 0, w, h);
  const size = Math.max(2, Math.round(Math.min(w * 0.365, h * 0.49)));
  const left = Math.round(w * 0.487 - size / 2);
  const top = Math.round(h * 0.661 - size / 2);
  const surface = prepareFittedSurface(img, size, size, fitMode, "transparent");
  const ink = surface.getContext("2d")!.getImageData(0, 0, size, size).data;
  const fabric = ctx.getImageData(left, top, size, size);
  const pixels = fabric.data;

  // Sample broad folds separately from the fine weave so threads modulate
  // ink density without adding pixel-scale jitter to the artwork.
  const relief = document.createElement("canvas");
  const grid = 32;
  relief.width = relief.height = grid;
  const reliefCtx = relief.getContext("2d")!;
  reliefCtx.imageSmoothingQuality = "high";
  reliefCtx.drawImage(ctx.canvas, left, top, size, size, 0, 0, grid, grid);
  const cloth = reliefCtx.getImageData(0, 0, grid, grid).data;
  const shade = (x: number, y: number) => cloth[(y * grid + x) * 4 + 1]!;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const at = (v: number) => Math.max(0, Math.min(size - 1, v));
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const gy = v * (grid - 1);
    const iy = Math.floor(gy);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * (grid - 1);
      const ix = Math.floor(gx);
      const tone = lerp(
        lerp(shade(ix, iy), shade(ix + 1, iy), gx - ix),
        lerp(shade(ix, iy + 1), shade(ix + 1, iy + 1), gx - ix),
        gy - iy,
      );
      const fold = (tone - 202) / 255;
      const sx = at(x + size * (fold * 0.044 + (v - 0.5) * 0.006));
      const sy = at(y + size * (fold * 0.06 - u * (1 - u) * 0.022));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const a = (y0 * size + x0) * 4;
      const dx = x0 + 1 < size ? 4 : 0;
      const dy = y0 + 1 < size ? size * 4 : 0;
      const sample = (c: number) => lerp(
        lerp(ink[a + c]!, ink[a + dx + c]!, sx - x0),
        lerp(ink[a + dy + c]!, ink[a + dx + dy + c]!, sx - x0),
        sy - y0,
      );
      const i = (y * size + x) * 4;
      const weave = (pixels[i + 1]! - tone) / 255;
      const edge = Math.min(sx, sy, size - 1 - sx, size - 1 - sy);
      const t = Math.max(0, Math.min(1, edge / (size * 0.034) + weave * 0.45));
      const coverage = sample(3) / 255 * t * t * (3 - 2 * t) * 0.93;
      for (let c = 0; c < 3; c++) {
        const dye = sample(c) * (0.98 + fold + weave * 0.8) + weave * 38;
        pixels[i + c] = lerp(pixels[i + c]!, dye, coverage);
      }
    }
  }
  ctx.putImageData(fabric, left, top);
}

/** 4. 杂志封面 (Editorial Angled Magazine Cover) */
function renderMagazine(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  lighting: MockupLightingId,
) {
  // Architectural stone tabletop
  const tableGrad = ctx.createLinearGradient(0, 0, w, h);
  if (lighting === "night") {
    tableGrad.addColorStop(0, "#24252a");
    tableGrad.addColorStop(1, "#131418");
  } else {
    tableGrad.addColorStop(0, "#e2ddd4");
    tableGrad.addColorStop(0.6, "#d4cec3");
    tableGrad.addColorStop(1, "#bfb8ab");
  }
  ctx.fillStyle = tableGrad;
  ctx.fillRect(0, 0, w, h);

  // Angled perspective cover corners
  const tl: Pt = [w * 0.25, h * 0.13];
  const tr: Pt = [w * 0.69, h * 0.09];
  const br: Pt = [w * 0.75, h * 0.85];
  const bl: Pt = [w * 0.29, h * 0.90];
  const thicknessX = w * 0.018;
  const thicknessY = h * 0.015;

  // Tabletop cast shadow
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.34)";
  ctx.shadowBlur = w * 0.045;
  ctx.shadowOffsetX = w * 0.022;
  ctx.shadowOffsetY = h * 0.03;
  ctx.beginPath();
  ctx.moveTo(tl[0], tl[1]);
  ctx.lineTo(tr[0], tr[1]);
  ctx.lineTo(br[0] + thicknessX, br[1] + thicknessY);
  ctx.lineTo(bl[0] + thicknessX, bl[1] + thicknessY);
  ctx.closePath();
  ctx.fillStyle = "#181818";
  ctx.fill();
  ctx.restore();

  // Page stack thickness (right & bottom edge)
  ctx.beginPath();
  ctx.moveTo(tr[0], tr[1]);
  ctx.lineTo(tr[0] + thicknessX, tr[1] + thicknessY);
  ctx.lineTo(br[0] + thicknessX, br[1] + thicknessY);
  ctx.lineTo(br[0], br[1]);
  ctx.closePath();
  ctx.fillStyle = "#e8e4dc";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(bl[0], bl[1]);
  ctx.lineTo(br[0], br[1]);
  ctx.lineTo(br[0] + thicknessX, br[1] + thicknessY);
  ctx.lineTo(bl[0] + thicknessX, bl[1] + thicknessY);
  ctx.closePath();
  ctx.fillStyle = "#d5d0c6";
  ctx.fill();

  // Perspective warped cover artwork
  const surface = prepareFittedSurface(img, 540, 720, fitMode, "#ffffff");
  drawPerspectiveQuad(ctx, surface, tl, tr, br, bl, 10);

  // Spine crease highlight along left edge of magazine
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl[0], tl[1]);
  ctx.lineTo(tr[0], tr[1]);
  ctx.lineTo(br[0], br[1]);
  ctx.lineTo(bl[0], bl[1]);
  ctx.closePath();
  ctx.clip();

  const spineGrad = ctx.createLinearGradient(tl[0], tl[1], tl[0] + w * 0.05, tl[1]);
  spineGrad.addColorStop(0, "rgba(0,0,0,0.22)");
  spineGrad.addColorStop(0.28, "rgba(255,255,255,0.22)");
  spineGrad.addColorStop(0.55, "rgba(0,0,0,0.08)");
  spineGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, w, h);

  // Coated paper diagonal light sheen
  const sheen = ctx.createLinearGradient(tl[0], tl[1], br[0], br[1]);
  sheen.addColorStop(0, "rgba(255,255,255,0.12)");
  sheen.addColorStop(0.45, "rgba(255,255,255,0)");
  sheen.addColorStop(1, "rgba(0,0,0,0.08)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** 5. 手机屏幕 (Minimalist Flagship Smartphone Mockup) */
function renderPhoneScreen(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  lighting: MockupLightingId,
) {
  // Minimalist matte slate studio surface
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, w * 0.05, w * 0.5, h * 0.5, w * 0.72);
  if (lighting === "night") {
    bg.addColorStop(0, "#1d2029");
    bg.addColorStop(1, "#0d0f14");
  } else {
    bg.addColorStop(0, "#2c2f36");
    bg.addColorStop(1, "#181a20");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const phoneH = h * 0.82;
  const phoneW = phoneH * 0.49;
  const phoneX = (w - phoneW) / 2;
  const phoneY = (h - phoneH) / 2;
  const outerR = phoneW * 0.16;
  const bezel = phoneW * 0.042;

  // Soft studio drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.58)";
  ctx.shadowBlur = w * 0.045;
  ctx.shadowOffsetX = w * 0.012;
  ctx.shadowOffsetY = h * 0.028;
  roundedRectPath(ctx, phoneX, phoneY, phoneW, phoneH, outerR);
  ctx.fillStyle = "#16171b";
  ctx.fill();
  ctx.restore();

  // Titanium outer chassis rim
  const rimGrad = ctx.createLinearGradient(phoneX, phoneY, phoneX + phoneW, phoneY + phoneH);
  rimGrad.addColorStop(0, "#636874");
  rimGrad.addColorStop(0.25, "#2b2e36");
  rimGrad.addColorStop(0.65, "#464b57");
  rimGrad.addColorStop(1, "#1e2026");
  roundedRectPath(ctx, phoneX, phoneY, phoneW, phoneH, outerR);
  ctx.fillStyle = rimGrad;
  ctx.fill();

  // Inner black glass bezel
  roundedRectPath(ctx, phoneX + 2.5, phoneY + 2.5, phoneW - 5, phoneH - 5, outerR - 2);
  ctx.fillStyle = "#090a0d";
  ctx.fill();

  // OLED screen
  const scrX = phoneX + bezel;
  const scrY = phoneY + bezel;
  const scrW = phoneW - bezel * 2;
  const scrH = phoneH - bezel * 2;
  const scrR = outerR - bezel * 0.8;
  const surface = prepareFittedSurface(img, scrW, scrH, fitMode, "#111216");

  ctx.save();
  roundedRectPath(ctx, scrX, scrY, scrW, scrH, scrR);
  ctx.clip();
  ctx.drawImage(surface, scrX, scrY, scrW, scrH);

  // Dynamic Island pill
  const diW = scrW * 0.30;
  const diH = scrW * 0.082;
  roundedRectPath(ctx, scrX + (scrW - diW) / 2, scrY + scrW * 0.036, diW, diH, diH / 2);
  ctx.fillStyle = "#07080a";
  ctx.fill();

  // Home indicator bar
  const hiW = scrW * 0.36;
  const hiH = Math.max(3, scrW * 0.015);
  roundedRectPath(ctx, scrX + (scrW - hiW) / 2, scrY + scrH - scrW * 0.045, hiW, hiH, hiH / 2);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.fill();

  // Subtle OLED glass reflection
  const glass = ctx.createLinearGradient(scrX, scrY, scrX + scrW * 0.9, scrY + scrH * 0.55);
  glass.addColorStop(0, "rgba(255,255,255,0.14)");
  glass.addColorStop(0.36, "rgba(255,255,255,0.02)");
  glass.addColorStop(0.37, "rgba(255,255,255,0)");
  glass.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glass;
  ctx.fillRect(scrX, scrY, scrW, scrH);
  ctx.restore();
}

/** 6. 咖啡杯 (Cylindrical Tapered Takeaway Coffee Cup) */
function renderCoffeeCup(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  fitMode: MockupFitMode,
  lighting: MockupLightingId,
) {
  // Cafe studio backdrop + tabletop horizon
  const horizonY = h * 0.72;
  const wallGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  if (lighting === "night") {
    wallGrad.addColorStop(0, "#1d1b1a");
    wallGrad.addColorStop(1, "#2a2623");
  } else {
    wallGrad.addColorStop(0, "#e9e3d8");
    wallGrad.addColorStop(1, "#ddd5c8");
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, horizonY);

  const tableGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  if (lighting === "night") {
    tableGrad.addColorStop(0, "#171412");
    tableGrad.addColorStop(1, "#0d0b0a");
  } else {
    tableGrad.addColorStop(0, "#cfc5b6");
    tableGrad.addColorStop(1, "#b8ac9c");
  }
  ctx.fillStyle = tableGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Cup dimensions
  const cx = w * 0.5;
  const topY = h * 0.25;
  const botY = h * 0.84;
  const topHalfW = w * 0.155;
  const botHalfW = w * 0.112;
  const cupH = botY - topY;

  // Soft contact shadow on cafe table
  const shadowGrad = ctx.createRadialGradient(cx + w * 0.03, botY + h * 0.015, w * 0.02, cx + w * 0.03, botY + h * 0.015, w * 0.19);
  shadowGrad.addColorStop(0, "rgba(0,0,0,0.38)");
  shadowGrad.addColorStop(0.6, "rgba(0,0,0,0.14)");
  shadowGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + w * 0.03, botY + h * 0.015, w * 0.19, h * 0.048, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tapered cup body path
  const cupBodyPath = () => {
    ctx.beginPath();
    ctx.moveTo(cx - topHalfW, topY);
    ctx.lineTo(cx + topHalfW, topY);
    ctx.lineTo(cx + botHalfW, botY);
    ctx.ellipse(cx, botY, botHalfW, h * 0.024, 0, 0, Math.PI);
    ctx.closePath();
  };

  // Base white matte paper cup
  ctx.save();
  cupBodyPath();
  ctx.fillStyle = "#f4f1ea";
  ctx.fill();
  ctx.clip();

  // Cylindrical wrapped artwork (24 vertical slices with sinusoidal x-compression & subtle curve)
  const artTopY = topY + cupH * 0.14;
  const artBotY = botY - cupH * 0.14;
  const surface = prepareFittedSurface(img, 420, 420, fitMode, "#f4f1ea");
  const slices = 24;
  for (let i = 0; i < slices; i++) {
    const u0 = i / slices;
    const u1 = (i + 1) / slices;
    const angle0 = (u0 - 0.5) * Math.PI * 0.82;
    const angle1 = (u1 - 0.5) * Math.PI * 0.82;
    const nx0 = Math.sin(angle0) / Math.sin(Math.PI * 0.41);
    const nx1 = Math.sin(angle1) / Math.sin(Math.PI * 0.41);

    const tTop = (artTopY - topY) / cupH;
    const tBot = (artBotY - topY) / cupH;
    const halfWTop = (topHalfW + (botHalfW - topHalfW) * tTop) * 0.88;
    const halfWBot = (topHalfW + (botHalfW - topHalfW) * tBot) * 0.88;

    const curve0 = Math.cos(angle0) * h * 0.016;
    const curve1 = Math.cos(angle1) * h * 0.016;

    const x0Top = cx + nx0 * halfWTop;
    const x1Top = cx + nx1 * halfWTop;
    const x0Bot = cx + nx0 * halfWBot;
    const x1Bot = cx + nx1 * halfWBot;

    const sx = u0 * surface.width;
    const sw = Math.max(1, (u1 - u0) * surface.width);
    const dx = x0Top;
    const dw = Math.max(1, x1Top - x0Top + 0.6);
    const dy = artTopY + curve0;
    const dh = artBotY - artTopY + (curve1 - curve0) * 0.3;

    // Approximate tapered slice cleanly
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0Top, artTopY + curve0);
    ctx.lineTo(x1Top + 0.6, artTopY + curve1);
    ctx.lineTo(x1Bot + 0.6, artBotY + curve1);
    ctx.lineTo(x0Bot, artBotY + curve0);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(surface, sx, 0, sw, surface.height, dx, dy, dw, dh);
    ctx.restore();
  }

  // Cylindrical shading & specular highlight wrap
  const cylShade = ctx.createLinearGradient(cx - topHalfW, 0, cx + topHalfW, 0);
  cylShade.addColorStop(0, "rgba(0,0,0,0.34)");
  cylShade.addColorStop(0.18, "rgba(0,0,0,0.06)");
  cylShade.addColorStop(0.32, "rgba(255,255,255,0.22)");
  cylShade.addColorStop(0.46, "rgba(255,255,255,0.03)");
  cylShade.addColorStop(0.78, "rgba(0,0,0,0.10)");
  cylShade.addColorStop(1, "rgba(0,0,0,0.38)");
  ctx.fillStyle = cylShade;
  ctx.fillRect(cx - topHalfW - 4, topY, topHalfW * 2 + 8, cupH + 20);
  ctx.restore();

  // Matte black takeaway lid
  const lidW = topHalfW * 2.12;
  const lidX = cx - lidW / 2;
  const lidH = h * 0.052;
  const lidTopY = topY - lidH * 0.72;

  const lidGrad = ctx.createLinearGradient(lidX, 0, lidX + lidW, 0);
  lidGrad.addColorStop(0, "#141518");
  lidGrad.addColorStop(0.3, "#36383e");
  lidGrad.addColorStop(0.65, "#1f2024");
  lidGrad.addColorStop(1, "#0f1013");

  // Upper lid dome
  roundedRectPath(ctx, cx - topHalfW * 0.94, lidTopY - h * 0.032, topHalfW * 1.88, h * 0.042, h * 0.012);
  ctx.fillStyle = lidGrad;
  ctx.fill();

  // Lower lid rim
  roundedRectPath(ctx, lidX, lidTopY, lidW, lidH, h * 0.014);
  ctx.fillStyle = lidGrad;
  ctx.fill();

  // Subtle rim highlight
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(lidX + 8, lidTopY + 3);
  ctx.lineTo(lidX + lidW - 8, lidTopY + 3);
  ctx.stroke();
}

export interface RenderMockupOptions {
  totePlate?: HTMLImageElement;
  sceneId: MockupSceneId;
  fitMode: MockupFitMode;
  lighting: MockupLightingId;
  width?: number;
  height?: number;
}

/**
 * Render an instant client-side commercial mockup composite onto a fresh HTMLCanvasElement.
 */
export function renderMockupCanvas(
  sourceImg: HTMLImageElement,
  options: RenderMockupOptions,
): HTMLCanvasElement {
  const width = options.width ?? 960;
  const height = options.height ?? 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  switch (options.sceneId) {
    case "lightbox":
      renderLightbox(ctx, sourceImg, width, height, options.fitMode, options.lighting);
      break;
    case "street_wall":
      renderStreetWall(ctx, sourceImg, width, height, options.fitMode, options.lighting);
      break;
    case "tote_bag":
      if (!options.totePlate) throw new Error("帆布袋底图未就绪");
      renderToteBag(ctx, sourceImg, width, height, options.fitMode, options.totePlate);
      break;
    case "magazine":
      renderMagazine(ctx, sourceImg, width, height, options.fitMode, options.lighting);
      break;
    case "phone_screen":
      renderPhoneScreen(ctx, sourceImg, width, height, options.fitMode, options.lighting);
      break;
    case "coffee_cup":
      renderCoffeeCup(ctx, sourceImg, width, height, options.fitMode, options.lighting);
      break;
  }

  applyLightingPass(ctx, width, height, options.lighting);
  return canvas;
}

/** Export a mockup canvas or data URL as a PNG file download. */
export function downloadMockupDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

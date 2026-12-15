export const ASSET_CARD_MIN_WIDTH = 320;
export const ASSET_CARD_MAX_WIDTH = 480;

/**
 * Computes an appropriate canvas card width for a reference (`asset`) node
 * based on the imported image's natural dimensions.
 * - Portrait & square images use the base 320px width so their full height
 *   renders naturally without cropping.
 * - Landscape images widen gently (up to 480px) so wide frames remain legible.
 */
export function computeAssetCardWidth(
  size?: [number, number],
  fallbackWidth = ASSET_CARD_MIN_WIDTH,
): number {
  const base = Math.max(ASSET_CARD_MIN_WIDTH, Math.round(fallbackWidth || ASSET_CARD_MIN_WIDTH));
  if (!size || size[0] <= 0 || size[1] <= 0) {
    return Math.min(ASSET_CARD_MAX_WIDTH, base);
  }
  const aspect = size[0] / size[1];
  if (aspect <= 1) {
    return ASSET_CARD_MIN_WIDTH;
  }
  return Math.min(
    ASSET_CARD_MAX_WIDTH,
    Math.max(ASSET_CARD_MIN_WIDTH, Math.round(ASSET_CARD_MIN_WIDTH * Math.sqrt(aspect))),
  );
}

export interface ImageAdjustments {
  brightness: number; // -50 .. +50
  contrast: number; // -50 .. +50
  saturation: number; // -100 .. +100
  hue: number; // -180 .. +180
  temperature: number; // -50 .. +50
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
};

export type CropRatioOption = "free" | "original" | "1:1" | "4:3" | "3:4" | "16:9";

export interface ImageCropState {
  ratio: CropRatioOption;
  rotation: number; // 0 | 90 | 180 | 270
  flipX: boolean;
}

export const DEFAULT_CROP_STATE: ImageCropState = {
  ratio: "original",
  rotation: 0,
  flipX: false,
};

export function hasNonDefaultAdjustments(adj: ImageAdjustments): boolean {
  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.saturation !== 0 ||
    adj.hue !== 0 ||
    adj.temperature !== 0
  );
}

export function buildCssFilter(adj: ImageAdjustments): string {
  const b = Math.max(0.2, 1 + adj.brightness / 100);
  const c = Math.max(0.2, 1 + adj.contrast / 100);
  const s = Math.max(0, 1 + adj.saturation / 100);
  // Subtle temperature shift using sepia + hue-rotate
  const tempHue = adj.temperature < 0 ? adj.temperature * 0.35 : adj.temperature * -0.15;
  const sepia = adj.temperature > 0 ? Math.min(0.35, adj.temperature / 140) : 0;
  const parts = [
    `brightness(${b.toFixed(2)})`,
    `contrast(${c.toFixed(2)})`,
    `saturate(${s.toFixed(2)})`,
  ];
  if (adj.hue !== 0 || tempHue !== 0) {
    parts.push(`hue-rotate(${Math.round(adj.hue + tempHue)}deg)`);
  }
  if (sepia > 0.005) {
    parts.push(`sepia(${sepia.toFixed(2)})`);
  }
  return parts.join(" ");
}

export function parseRatioNumber(ratio: CropRatioOption, naturalW: number, naturalH: number): number {
  const orig = naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 1;
  switch (ratio) {
    case "1:1":
      return 1;
    case "4:3":
      return 4 / 3;
    case "3:4":
      return 3 / 4;
    case "16:9":
      return 16 / 9;
    case "free":
    case "original":
    default:
      return orig;
  }
}

export function computeCenteredCropRect(
  naturalW: number,
  naturalH: number,
  ratio: CropRatioOption,
): { sx: number; sy: number; sw: number; sh: number } {
  if (ratio === "original" || ratio === "free") {
    return { sx: 0, sy: 0, sw: naturalW, sh: naturalH };
  }
  const targetRatio = parseRatioNumber(ratio, naturalW, naturalH);
  const currentRatio = naturalW / naturalH;
  if (currentRatio > targetRatio) {
    const sw = Math.round(naturalH * targetRatio);
    return { sx: Math.round((naturalW - sw) / 2), sy: 0, sw, sh: naturalH };
  }
  const sh = Math.round(naturalW / targetRatio);
  return { sx: 0, sy: Math.round((naturalH - sh) / 2), sw: naturalW, sh };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

export async function renderAdjustedImage(
  src: string,
  adj: ImageAdjustments,
): Promise<string> {
  const img = await loadHtmlImage(src);
  const w = Math.min(1200, img.naturalWidth || 800);
  const h = Math.round((w / (img.naturalWidth || 800)) * (img.naturalHeight || 800));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 不可用");
  ctx.filter = buildCssFilter(adj);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

export async function renderCroppedImage(
  src: string,
  crop: ImageCropState,
): Promise<{ dataUrl: string; ratioLabel: string }> {
  const img = await loadHtmlImage(src);
  const nw = img.naturalWidth || 800;
  const nh = img.naturalHeight || 800;
  const rotated = crop.rotation === 90 || crop.rotation === 270;

  // Step 1: apply rotation & flip to intermediate canvas
  const step1 = document.createElement("canvas");
  step1.width = rotated ? nh : nw;
  step1.height = rotated ? nw : nh;
  const ctx1 = step1.getContext("2d");
  if (!ctx1) throw new Error("Canvas 不可用");
  ctx1.translate(step1.width / 2, step1.height / 2);
  ctx1.rotate((crop.rotation * Math.PI) / 180);
  if (crop.flipX) ctx1.scale(-1, 1);
  ctx1.drawImage(img, -nw / 2, -nh / 2, nw, nh);

  // Step 2: crop to target aspect ratio
  const rect = computeCenteredCropRect(step1.width, step1.height, crop.ratio);
  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(rect.sw, rect.sh));
  const outW = Math.max(1, Math.round(rect.sw * scale));
  const outH = Math.max(1, Math.round(rect.sh * scale));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx2 = out.getContext("2d");
  if (!ctx2) throw new Error("Canvas 不可用");
  ctx2.drawImage(step1, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outW, outH);

  const ratioLabel =
    crop.ratio === "original" || crop.ratio === "free"
      ? outW > outH * 1.2
        ? "16:9"
        : outH > outW * 1.15
          ? "3:4"
          : "1:1"
      : crop.ratio;

  return { dataUrl: out.toDataURL("image/png"), ratioLabel };
}

export async function sampleImagePixelHex(
  src: string,
  normX: number,
  normY: number,
): Promise<string | null> {
  try {
    const img = await loadHtmlImage(src);
    const canvas = document.createElement("canvas");
    const w = Math.min(480, img.naturalWidth || 480);
    const h = Math.max(1, Math.round((w / (img.naturalWidth || 480)) * (img.naturalHeight || 480)));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const px = Math.max(0, Math.min(w - 1, Math.round(normX * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.round(normY * (h - 1))));
    const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
    const toHex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
    return `#${toHex(r!)}${toHex(g!)}${toHex(b!)}`;
  } catch {
    return null;
  }
}

export function formatBorrowCtaLabel(dims: string[], role?: string): string {
  if (role === "作为主图") return "作为主图，连接探索";
  if (role === "Logo") return "作为 Logo，连接探索";
  if (dims.length === 0) return "连接探索";
  const map: Record<string, string> = {
    palette: "配色",
    composition: "构图",
    texture: "质感",
    mood: "氛围",
  };
  const labels = dims.map((d) => map[d] || d);
  if (labels.length === 1) return `仅借${labels[0]}，连接探索`;
  if (labels.length === 2) return `借${labels[0]}与${labels[1]}，连接探索`;
  return `借 ${labels.length} 项特征，连接探索`;
}

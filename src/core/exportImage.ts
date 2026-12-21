import { makeBlob } from "./assetStorage.ts";
import {
  artworkDimensions,
  renderArtworkSvg,
  type ArtworkSpec,
  type RenderSvgOptions,
} from "./posterSvg.ts";
import type { DirectionItem } from "./types.ts";

export interface ExportReceipt {
  filename: string;
  format: "png" | "svg";
  width: number;
  height: number;
  bytes: number;
  /** Synchronous re-trigger helper in case the browser blocked an async download gesture */
  redownload?: () => void;
}

export function estimateExportDimensions(spec: ArtworkSpec, scale = 2): [number, number] {
  if (
    spec.mode === "visual" &&
    spec.nativeSize &&
    spec.image?.startsWith("data:image/png;base64,")
  ) {
    return [spec.nativeSize[0], spec.nativeSize[1]];
  }
  const [W, H] = artworkDimensions(spec);
  return [Math.round(W * scale), Math.round(H * scale)];
}

function triggerDownload(blob: Blob, filename: string): void {
  if (!blob || blob.size === 0) {
    throw new Error("生成的导出文件为空，请重试");
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * 将相对路径图片（如 /moon.png）转为内联 dataURL，确保导出 PNG/SVG 时图片 100% 嵌入不丢失
 */
async function ensureInlineImage(spec: ArtworkSpec): Promise<ArtworkSpec> {
  if (!spec.image || spec.image.startsWith("data:")) return spec;
  if (typeof window === "undefined" && spec.image.startsWith("/")) return spec;
  try {
    const res = await fetch(spec.image);
    if (!res.ok) throw new Error(`图片读取失败（HTTP ${res.status}）`);
    const blob = await res.blob();
    if (!blob.size || !blob.type.startsWith("image/")) throw new Error("图片格式无效或内容为空");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片编码转换失败"));
      reader.onerror = () => reject(new Error("图片读取失败"));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith("data:image/")) throw new Error("图片数据格式无效");
    return { ...spec, image: dataUrl };
  } catch (err) {
    const reason = err instanceof Error && err.message ? err.message : "图片链接失效";
    throw new Error(`素材读取失败（${reason}），已停止导出。请检查图片或重新上传`);
  }
}

export async function editableSvg(spec: ArtworkSpec, options?: RenderSvgOptions) {
  const markup = renderArtworkSvg(await ensureInlineImage(spec), null, undefined, options);
  let cleaned = markup
    .replaceAll(' style="cursor:pointer"', "")
    .replace(/data-layer="(bg|title|sub|badge|cta)"/g, 'id="altera-$1"');
  // Convert <image href="..."> to xlink:href="..." (single copy, no base64 duplication) with xmlns:xlink for Figma + Adobe Illustrator compatibility
  if (/<image\b[^>]*\shref="/.test(cleaned)) {
    if (!cleaned.includes("xmlns:xlink=")) {
      cleaned = cleaned.replace(
        '<svg xmlns="http://www.w3.org/2000/svg"',
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"',
      );
    }
    cleaned = cleaned.replace(
      /(<image\b[^>]*?)\shref="([^"]+)"/g,
      '$1 xlink:href="$2"',
    );
  }
  return cleaned;
}

export async function copyArtworkSvg(spec: ArtworkSpec) {
  if (!navigator.clipboard) throw new Error("浏览器不支持剪贴板，请下载 SVG");
  const markup = editableSvg(spec);
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    const content: Record<string, Promise<Blob>> = {
      "text/plain": markup.then((s) => new Blob([s], { type: "text/plain" })),
    };
    if (ClipboardItem.supports?.("image/svg+xml"))
      content["image/svg+xml"] = markup.then((s) => new Blob([s], { type: "image/svg+xml" }));
    await navigator.clipboard.write([new ClipboardItem(content)]);
  } else await navigator.clipboard.writeText(await markup);
}

export async function exportArtworkAsSvg(
  spec: ArtworkSpec,
  baseName = "formo-design",
  options?: RenderSvgOptions,
): Promise<ExportReceipt> {
  const svgMarkup = await editableSvg(spec, options);
  const [W, H] = artworkDimensions(spec);
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const filename = `${baseName || "formo-design"}.svg`;
  triggerDownload(blob, filename);
  return {
    filename,
    format: "svg",
    width: W,
    height: H,
    bytes: blob.size,
    redownload: () => triggerDownload(blob, filename),
  };
}

export async function rasterizeArtworkToDataUrl(
  spec: ArtworkSpec,
  scale = 2,
): Promise<{ dataUrl: string; size?: [number, number] }> {
  if (spec.mode === "visual" && spec.image?.startsWith("data:image/")) {
    return { dataUrl: spec.image, size: spec.nativeSize };
  }
  if (typeof document === "undefined") {
    if (spec.image) return { dataUrl: spec.image, size: spec.nativeSize };
    const [W, H] = artworkDimensions(spec);
    const svgMarkup = renderArtworkSvg(spec, null);
    const bytes = new TextEncoder().encode(svgMarkup);
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += 8192) {
      parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    }
    return { dataUrl: `data:image/svg+xml;base64,${btoa(parts.join(""))}`, size: [W, H] };
  }
  const inlined = await ensureInlineImage(spec);
  if (inlined.mode === "visual" && inlined.image?.startsWith("data:image/")) {
    return { dataUrl: inlined.image, size: inlined.nativeSize };
  }
  const svgMarkup = renderArtworkSvg(inlined, null);
  const [W, H] = artworkDimensions(inlined);

  const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("无法渲染画稿图片"));
      el.src = svgUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, W, H);
    return { dataUrl: canvas.toDataURL("image/png"), size: [W, H] };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

async function loadSvgImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("无法光栅化生成 PNG"));
    el.src = src;
  });
}

async function renderSvgMarkupToPngBlob(
  svgMarkup: string,
  width: number,
  height: number,
  scale: number,
): Promise<Blob> {
  const trySource = async (src: string): Promise<Blob> => {
    const img = await loadSvgImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器画布上下文不可用");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b && b.size > 0 ? resolve(b) : reject(new Error("PNG 编码失败"))),
        "image/png",
      );
    });
  };

  const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    return await trySource(svgUrl);
  } catch {
    // Fallback to UTF-8 data URI if blob SVG taints canvas on strict WebKit/Chromium builds
    const dataSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    return await trySource(dataSrc);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportArtworkAsPng(
  spec: ArtworkSpec,
  baseName = "formo-design",
  scale = 2,
  options?: RenderSvgOptions,
): Promise<ExportReceipt> {
  const safeName = baseName || "formo-design";
  const filename = `${safeName}.png`;
  if (
    spec.mode === "visual" &&
    spec.nativeSize &&
    spec.image?.startsWith("data:image/png;base64,")
  ) {
    const blob = makeBlob(spec.image);
    triggerDownload(blob, filename);
    return {
      filename,
      format: "png",
      width: spec.nativeSize[0],
      height: spec.nativeSize[1],
      bytes: blob.size,
      redownload: () => triggerDownload(blob, filename),
    };
  }
  const inlined = await ensureInlineImage(spec);
  const svgMarkup = renderArtworkSvg(inlined, null, undefined, options);
  const [W, H] = artworkDimensions(inlined);

  const pngBlob = await renderSvgMarkupToPngBlob(svgMarkup, W, H, scale);
  triggerDownload(pngBlob, filename);
  return {
    filename,
    format: "png",
    width: Math.round(W * scale),
    height: Math.round(H * scale),
    bytes: pngBlob.size,
    redownload: () => triggerDownload(pngBlob, filename),
  };
}

export function exportPaletteJson(name: string, colors: string[], lockColor?: string): void {
  const payload = {
    schema: "altera.palette.v1",
    name,
    lockColor: lockColor || colors[0] || "",
    colors,
    exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const slug = name.replace(/[^\w\u4e00-\u9fa5-]+/g, "-") || "formo-palette";
  triggerDownload(blob, `${slug}.palette.json`);
}

/**
 * 导出「评审对比长图」：左侧到右侧并排展示多个差异方向 + 概念名 + 设计理由 + 克制的 Formo 标识
 */
export async function exportReviewPosterPng(
  projectName: string,
  directions: DirectionItem[],
  { light = false, note = "" }: { light?: boolean; note?: string } = {},
): Promise<void> {
  if (!directions.length) throw new Error("暂无可导出的对比方向");
  if (directions.length > 4) throw new Error("每次最多选择 4 份稿件");
  const count = directions.length;
  const cols = directions.slice(0, count);
  const cardW = 300;
  const cardH = 400;
  const gap = 28;
  const padX = 48;
  const headerH = 104;
  const metaH = 108;
  const noteLines: string[] = [];
  const maxChars = Math.floor((count * cardW + (count - 1) * gap) / 16);
  for (const line of note.trim().split(/\r?\n/)) {
    const chars = Array.from(line);
    while (chars.length) noteLines.push(chars.splice(0, maxChars).join(""));
  }
  const footerH = 56 + (noteLines.length ? noteLines.length * 22 + 32 : 0);
  const totalW = padX * 2 + count * cardW + (count - 1) * gap;
  const totalH = headerH + cardH + metaH + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = totalW * 2;
  canvas.height = totalH * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(2, 2);

  // Match the selected review sheet.
  ctx.fillStyle = light ? "#f5f4ef" : "#090908";
  ctx.fillRect(0, 0, totalW, totalH);

  // Subtle dot grid
  ctx.fillStyle = "rgba(253, 248, 236, 0.08)";
  for (let gx = 20; gx < totalW; gx += 24) {
    for (let gy = 20; gy < totalH; gy += 24) {
      ctx.beginPath();
      ctx.arc(gx, gy, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Header
  ctx.fillStyle = light ? "#191918" : "#eeeeec";
  ctx.font = '600 22px "Inter", "PingFang SC", sans-serif';
  ctx.fillText(`${projectName} · 设计方向评审对比`, padX, 50, totalW - 2 * padX);

  ctx.fillStyle = light ? "#54534e" : "#7c7b74";
  ctx.font = '400 13px "Inter", "PingFang SC", sans-serif';
  ctx.fillText(`共 ${count} 份选稿 · 设计评审`, padX, 76);

  // Draw each direction card
  for (let i = 0; i < cols.length; i++) {
    const dir = cols[i]!;
    const x = padX + i * (cardW + gap);
    const y = headerH;

    // Card frame
    ctx.fillStyle = light ? "#ffffff" : "#191918";
    ctx.strokeStyle = "rgba(250, 250, 242, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH + metaH - 12, 16);
    ctx.fill();
    ctx.stroke();

    // Render SVG into image
    const inlined = await ensureInlineImage(dir.artwork);
    const svgMarkup = renderArtworkSvg(inlined, null);
    const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("方向渲染失败"));
        el.src = svgUrl;
      });
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 10, y + 10, cardW - 20, cardH - 20, 12);
      ctx.clip();
      const [w, h] = artworkDimensions(inlined);
      const scale = Math.min((cardW - 20) / w, (cardH - 20) / h);
      ctx.drawImage(
        img,
        x + (cardW - w * scale) / 2,
        y + (cardH - h * scale) / 2,
        w * scale,
        h * scale,
      );
      ctx.restore();
    } finally {
      URL.revokeObjectURL(svgUrl);
    }

    // Label & concept
    ctx.fillStyle = light ? "#191918" : "#eeeeec";
    ctx.font = '600 14px "Inter", "PingFang SC", sans-serif';
    ctx.fillText(dir.concept ? `${dir.label} · ${dir.concept}` : dir.label, x + 16, y + cardH + 22, cardW - 32);

    // Rationale (wrap 2 lines)
    ctx.fillStyle = light ? "#54534e" : "#b5b3ad";
    ctx.font = '400 12px "Inter", "PingFang SC", sans-serif';
    const text = dir.rationale || "";
    const line1 = text.slice(0, 22);
    const line2 = text.slice(22, 44) + (text.length > 44 ? "…" : "");
    ctx.fillText(line1, x + 16, y + cardH + 46);
    if (line2) ctx.fillText(line2, x + 16, y + cardH + 64);

    // Swatch dots
    (dir.artwork.colors || []).slice(0, 5).forEach((hex, ci) => {
      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.arc(x + 22 + ci * 18, y + cardH + 82, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.2)";
      ctx.stroke();
    });
  }

  if (noteLines.length) {
    ctx.fillStyle = light ? "#191918" : "#eeeeec";
    ctx.font = '600 14px "Inter", "PingFang SC", sans-serif';
    ctx.fillText("评审备注", padX, totalH - footerH + 16);
    ctx.font = '400 14px "Inter", "PingFang SC", sans-serif';
    noteLines.forEach((line, i) => ctx.fillText(line, padX, totalH - footerH + 42 + i * 22, totalW - padX * 2));
  }

  // Keep the brand on the review sheet only, outside the artwork.
  const logo = await loadSvgImage(light ? "/brand/Formo-ink.svg" : "/brand/Formo-white.svg")
    .catch(() => null);
  if (logo) {
    ctx.globalAlpha = 0.6;
    ctx.drawImage(logo, padX, totalH - 36, 76, 20);
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = light ? "#54534e" : "#7c7b74";
    ctx.font = '500 12px "Inter", "PingFang SC", sans-serif';
    ctx.fillText("Formo", padX, totalH - 22);
  }

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("评审图编码失败"))), "image/png");
  });
  const slug = projectName.replace(/[^\w\u4e00-\u9fa5-]+/g, "-") || "formo";
  triggerDownload(pngBlob, `${slug}-review-board.png`);
}

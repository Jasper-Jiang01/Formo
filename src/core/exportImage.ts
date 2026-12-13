import { dimensionsForRatio, renderArtworkSvg, type ArtworkSpec } from "./posterSvg.ts";

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 将相对路径图片（如 /moon.png）转为内联 dataURL，确保导出 PNG/SVG 时图片 100% 嵌入不丢失
 */
async function ensureInlineImage(spec: ArtworkSpec): Promise<ArtworkSpec> {
  if (!spec.image || spec.image.startsWith("data:")) return spec;
  try {
    const res = await fetch(spec.image);
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("转换失败"));
      reader.onerror = () => reject(new Error("读取失败"));
      reader.readAsDataURL(blob);
    });
    return { ...spec, image: dataUrl };
  } catch {
    return spec;
  }
}

export async function exportArtworkAsSvg(spec: ArtworkSpec, baseName = "altera-design"): Promise<void> {
  const inlined = await ensureInlineImage(spec);
  const svgMarkup = renderArtworkSvg(inlined, null);
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  triggerDownload(blob, `${baseName}.svg`);
}

export async function exportArtworkAsPng(
  spec: ArtworkSpec,
  baseName = "altera-design",
  scale = 2,
): Promise<void> {
  const inlined = await ensureInlineImage(spec);
  const svgMarkup = renderArtworkSvg(inlined, null);
  const [W, H] = dimensionsForRatio(inlined.ratio);

  const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("无法光栅化生成 PNG"));
      el.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, W, H);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG 编码失败"))),
        "image/png",
      );
    });
    triggerDownload(pngBlob, `${baseName}.png`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

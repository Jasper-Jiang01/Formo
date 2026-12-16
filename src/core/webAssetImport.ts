export interface WebAssetFetchResult {
  dataUrl: string;
  title: string;
  sourceUrl: string;
  hostname: string;
}

/**
 * Extract an image URL from HTML fragment (e.g. when dragging an <img> from another browser tab).
 */
export function extractImageUrlFromHtml(html: string): string | null {
  const match = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(html);
  const src = (match?.[1] ?? match?.[2] ?? "").replace(/&amp;/gi, "&").trim();
  if (!src) return null;
  if (/^https?:\/\//i.test(src) || /^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) {
    return src;
  }
  return null;
}

/**
 * Normalize user-pasted URL text (supports bare domain paths like unsplash.com/photos/...).
 */
export function normalizeExternalUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(trimmed)) return trimmed;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(trimmed)
      ? `https://${trimmed}`
      : "";
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片读取失败"));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(blob);
  });
}

function hostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "外部网站";
  }
}

/**
 * Fetch an external image or webpage cover image via Altera's local proxy (/api/asset-fetch),
 * with a clean fallback to direct CORS fetch when running as a static build.
 */
export async function fetchExternalWebAsset(rawInput: string): Promise<WebAssetFetchResult> {
  const normalized = normalizeExternalUrl(rawInput);
  if (!normalized) {
    throw new Error("请输入有效的图片或网页链接（https://...）");
  }
  if (normalized.startsWith("data:image/")) {
    return {
      dataUrl: normalized,
      title: "网页剪贴图片",
      sourceUrl: "",
      hostname: "剪贴板",
    };
  }

  const host = hostnameLabel(normalized);

  // 1. Prefer same-origin /api/asset-fetch proxy (bypasses CORS & supports webpage og:image extraction)
  try {
    const proxyRes = await fetch("/api/asset-fetch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: normalized }),
    });
    if (proxyRes.ok) {
      const payload = (await proxyRes.json()) as {
        dataUrl?: string;
        title?: string;
        sourceUrl?: string;
      };
      if (payload.dataUrl) {
        return {
          dataUrl: payload.dataUrl,
          title: payload.title || `${host} 灵感`,
          sourceUrl: payload.sourceUrl || normalized,
          hostname: host,
        };
      }
    } else if (proxyRes.status !== 404 && proxyRes.status !== 405) {
      const errBody = (await proxyRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `采集失败（${proxyRes.status}）`);
    }
  } catch (err) {
    // If proxy explicitly returned a structured error, surface it directly
    if (err instanceof Error && !/Failed to fetch|NetworkError|404/i.test(err.message)) {
      throw err;
    }
  }

  // 2. Fallback: direct browser fetch (works for CORS-enabled image CDNs)
  try {
    const res = await fetch(normalized);
    if (!res.ok) throw new Error(`图片链接返回 ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) {
      throw new Error("当前静态模式仅支持直连图片链接，请右键复制图片或保存后拖入");
    }
    const dataUrl = await blobToDataUrl(blob);
    return {
      dataUrl,
      title: `${host} 灵感`,
      sourceUrl: normalized,
      hostname: host,
    };
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? err.message
        : "目标网站限制跨域读取，请右键「复制图片」后直接粘贴到资产库",
    );
  }
}

import type { IncomingMessage, ServerResponse } from "node:http";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_HTML_BYTES = 512 * 1024; // 512 KB
const FETCH_TIMEOUT_MS = 15_000;
const ALLOWED_IMAGE_MIME = /^image\/(png|jpeg|jpg|webp|gif|avif|bmp)$/i;

/**
 * Reject private/loopback/link-local hosts so the local proxy cannot be abused for SSRF.
 */
export function isSafeExternalUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return null;
  }

  // IPv4 private / loopback / link-local ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return null;
    }
  }

  // IPv6 ULA / link-local
  if (/^(fc|fd|fe80:)/i.test(host)) return null;

  return url;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

function readMetaContent(html: string, attrName: string, attrValue: string): string | undefined {
  const metaRegex = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const tag = match[0];
    const keyMatch = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const foundKey = (keyMatch?.[1] ?? keyMatch?.[2] ?? keyMatch?.[3] ?? "").toLowerCase();
    if (foundKey !== attrValue.toLowerCase()) continue;
    const contentMatch = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const val = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3];
    if (val) return decodeHtmlEntities(val);
  }
  return undefined;
}

/**
 * Extract page title and primary preview image URL (og:image / twitter:image / img) from HTML.
 */
export function extractPageImageMeta(
  html: string,
  pageUrl: string,
): { title?: string; imageUrl?: string } {
  const ogTitle =
    readMetaContent(html, "property", "og:title") ??
    readMetaContent(html, "name", "twitter:title");
  const titleTagMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = (ogTitle || (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : "")).trim() || undefined;

  const rawImage =
    readMetaContent(html, "property", "og:image") ??
    readMetaContent(html, "property", "og:image:secure_url") ??
    readMetaContent(html, "name", "twitter:image") ??
    readMetaContent(html, "name", "twitter:image:src");

  let candidate = rawImage;
  if (!candidate) {
    const linkMatch = /<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i.exec(html);
    if (linkMatch?.[1]) candidate = decodeHtmlEntities(linkMatch[1]);
  }
  if (!candidate) {
    const imgRegex = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgRegex.exec(html)) !== null) {
      const src = decodeHtmlEntities(imgMatch[1] ?? imgMatch[2] ?? "");
      if (!src || src.startsWith("data:") || /\.svg(\?|$)/i.test(src) || /favicon|logo|icon|avatar/i.test(src)) {
        continue;
      }
      candidate = src;
      break;
    }
  }

  if (!candidate) return { title };
  try {
    const resolved = new URL(candidate, pageUrl).href;
    return { title, imageUrl: resolved };
  } catch {
    return { title };
  }
}

function inferTitleFromUrl(url: URL): string {
  const seg = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
  const clean = seg.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  if (clean && clean.length >= 2 && !/^[a-f0-9]{24,}$/i.test(clean)) {
    return clean.slice(0, 60);
  }
  return `${url.hostname.replace(/^www\./, "")} 灵感`;
}

async function readStreamWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const reader = res.body?.getReader();
  if (!reader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error("文件体积过大（最大支持 10MB）");
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("文件体积过大（最大支持 10MB）");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

export async function handleAssetFetch(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
    sendJson(res, 403, { error: "Origin mismatch" });
    return;
  }
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || "")) {
    sendJson(res, 403, { error: "网页采集代理仅限本机" });
    return;
  }

  const controller = new AbortController();
  res.once("close", () => controller.abort());

  try {
    const chunks: Buffer[] = [];
    let bodySize = 0;
    for await (const chunk of req) {
      bodySize += chunk.length;
      if (bodySize > 32 * 1024) {
        sendJson(res, 413, { error: "请求体过大" });
        return;
      }
      chunks.push(chunk as Buffer);
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { url?: string };
    const targetUrl = typeof parsed.url === "string" ? isSafeExternalUrl(parsed.url) : null;
    if (!targetUrl) {
      sendJson(res, 400, { error: "请输入有效的公开网页或图片链接（http/https）" });
      return;
    }

    const commonHeaders = {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,text/html;q=0.9,*/*;q=0.8",
    };

    const fetchWithTimeout = (url: URL, referer?: string) =>
      fetch(url.href, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
        headers: referer ? { ...commonHeaders, Referer: referer } : commonHeaders,
      });

    const firstRes = await fetchWithTimeout(targetUrl);
    if (!firstRes.ok) {
      sendJson(res, 502, { error: `目标网站返回 ${firstRes.status}，无法抓取该链接` });
      return;
    }
    const finalUrl = isSafeExternalUrl(firstRes.url || targetUrl.href);
    if (!finalUrl) {
      sendJson(res, 400, { error: "目标链接重定向到了不安全的地址" });
      return;
    }

    const contentType = (firstRes.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();

    if (ALLOWED_IMAGE_MIME.test(contentType)) {
      const buf = await readStreamWithLimit(firstRes, MAX_IMAGE_BYTES);
      const mime = contentType === "image/jpg" ? "image/jpeg" : contentType;
      sendJson(res, 200, {
        dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
        title: inferTitleFromUrl(finalUrl),
        sourceUrl: targetUrl.href,
        imageUrl: finalUrl.href,
      });
      return;
    }

    if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      const htmlBuf = await readStreamWithLimit(firstRes, MAX_HTML_BYTES);
      const html = htmlBuf.toString("utf8");
      const meta = extractPageImageMeta(html, finalUrl.href);
      if (!meta.imageUrl) {
        sendJson(res, 422, { error: "该网页未找到可采集的主图，请右键复制图片地址后再粘贴" });
        return;
      }
      const imgUrl = isSafeExternalUrl(meta.imageUrl);
      if (!imgUrl) {
        sendJson(res, 400, { error: "网页中的图片地址不合法" });
        return;
      }
      const imgRes = await fetchWithTimeout(imgUrl, finalUrl.href);
      if (!imgRes.ok) {
        sendJson(res, 502, { error: `网页主图加载失败（${imgRes.status}），可尝试直接拖入图片` });
        return;
      }
      const imgMimeRaw = (imgRes.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();
      if (!ALLOWED_IMAGE_MIME.test(imgMimeRaw)) {
        sendJson(res, 422, { error: `网页主图格式不受支持（${imgMimeRaw || "未知"}）` });
        return;
      }
      const imgBuf = await readStreamWithLimit(imgRes, MAX_IMAGE_BYTES);
      const mime = imgMimeRaw === "image/jpg" ? "image/jpeg" : imgMimeRaw;
      sendJson(res, 200, {
        dataUrl: `data:${mime};base64,${imgBuf.toString("base64")}`,
        title: (meta.title || inferTitleFromUrl(finalUrl)).slice(0, 80),
        sourceUrl: targetUrl.href,
        imageUrl: imgUrl.href,
      });
      return;
    }

    sendJson(res, 422, { error: `不支持的链接内容类型（${contentType || "未知"}），请粘贴图片或网页链接` });
  } catch (err) {
    const message = err instanceof Error ? err.message : "抓取外部链接失败";
    sendJson(res, 502, { error: message });
  }
}

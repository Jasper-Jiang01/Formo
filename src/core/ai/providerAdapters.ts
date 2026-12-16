export type ProviderFamily =
  | "ark"
  | "siliconflow"
  | "dashscope"
  | "openai"
  | "gemini"
  | "openrouter"
  | "other";

export function detectProvider(baseUrl: string): ProviderFamily {
  const clean = baseUrl.trim().toLowerCase();
  if (clean.startsWith("https://ark.cn-beijing.volces.com/")) return "ark";
  if (clean.startsWith("https://api.siliconflow.cn/")) return "siliconflow";
  if (clean.startsWith("https://dashscope.aliyuncs.com/")) return "dashscope";
  if (clean.startsWith("https://api.openai.com/")) return "openai";
  if (clean.startsWith("https://generativelanguage.googleapis.com/")) return "gemini";
  if (clean.startsWith("https://openrouter.ai/")) return "openrouter";
  return "other";
}

export function isOpenRouterImageEndpoint(baseUrl: string): boolean {
  return detectProvider(baseUrl) === "openrouter";
}

export function isChatImageModel(baseUrl: string, model: string): boolean {
  if (isOpenRouterImageEndpoint(baseUrl)) return true;
  return /gemini[^/]*-image/i.test(model.trim());
}

export function supportsMultiImageModel(baseUrl: string, model: string): boolean {
  const provider = detectProvider(baseUrl);
  const id = model.trim();
  if (!id) return false;
  if (provider === "ark") {
    return !/t2i/i.test(id) && (/seedream-[45]/i.test(id) || /^ep-/i.test(id));
  }
  if (provider === "openrouter") {
    return !/^black-forest-labs\//i.test(id);
  }
  if (/gemini[^/]*-image/i.test(id)) {
    return true;
  }
  return false;
}

export function buildOpenRouterImagePayload(
  model: string,
  prompt: string,
  images: string[],
  imageSize?: string,
): Record<string, unknown> {
  const aspectMap: Record<string, string> = {
    "1280x720": "16:9",
    "720x1280": "9:16",
    "768x1024": "3:4",
    "1024x1024": "1:1",
  };
  const aspectRatio = imageSize ? aspectMap[imageSize] : undefined;
  const modalities = /^black-forest-labs\//i.test(model.trim())
    ? ["image"]
    : ["image", "text"];
  const content = images.length
    ? [
        { type: "text", text: prompt },
        ...images.map((url) => ({ type: "image_url", image_url: { url } })),
      ]
    : prompt;
  return {
    model,
    modalities,
    ...(aspectRatio ? { image_config: { aspect_ratio: aspectRatio } } : {}),
    messages: [{ role: "user", content }],
  };
}

export function extractOpenRouterImage(
  raw: Record<string, unknown>,
): { b64_json?: string; url?: string } | undefined {
  const msg = (
    raw.choices as
      | {
          message?: {
            images?: Array<
              string | { url?: string; b64_json?: string; image_url?: { url?: string } }
            >;
            multi_mod_content?: Array<{
              inline_data?: { data?: string; mime_type?: string };
              inlineData?: { data?: string; mimeType?: string };
              image_url?: { url?: string };
              url?: string;
            }>;
            content?: unknown;
          };
        }[]
      | undefined
  )?.[0]?.message;
  if (!msg) return undefined;

  const normalize = (value?: string): { b64_json?: string; url?: string } | undefined => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const dataMatch = trimmed.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,([\w+/]+=*)$/);
    if (dataMatch) return { b64_json: dataMatch[1] };
    if (/^https:\/\//i.test(trimmed)) return { url: trimmed };
    return undefined;
  };

  if (Array.isArray(msg.images)) {
    for (const item of msg.images) {
      if (typeof item === "string") {
        const hit = normalize(item);
        if (hit) return hit;
      } else if (item && typeof item === "object") {
        if (typeof item.b64_json === "string" && item.b64_json.trim()) {
          return { b64_json: item.b64_json.trim() };
        }
        const hit = normalize(item.image_url?.url ?? item.url);
        if (hit) return hit;
      }
    }
  }

  if (Array.isArray(msg.multi_mod_content)) {
    for (const part of msg.multi_mod_content) {
      if (!part || typeof part !== "object") continue;
      const inline = part.inline_data?.data ?? part.inlineData?.data;
      if (typeof inline === "string" && inline.trim()) {
        return { b64_json: inline.trim() };
      }
      const hit = normalize(part.image_url?.url ?? part.url);
      if (hit) return hit;
    }
  }

  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part && typeof part === "object") {
        const p = part as { type?: string; image_url?: { url?: string }; url?: string };
        const hit = normalize(p.image_url?.url ?? p.url);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}

export interface AdaptedPayload {
  body: Record<string, unknown>;
  injectedKeys: string[];
}

export function adaptChatPayload(
  baseUrl: string,
  body: Record<string, unknown>,
  rejectedKeys?: ReadonlySet<string>,
): AdaptedPayload {
  const provider = detectProvider(baseUrl);
  const model = String(body.model ?? "");
  const next: Record<string, unknown> = { ...body };
  const injectedKeys: string[] = [];

  const inject = (key: string, value: unknown) => {
    if (key in next || rejectedKeys?.has(key)) return;
    next[key] = value;
    injectedKeys.push(key);
  };

  if (provider === "ark" && /doubao-seed/i.test(model)) {
    inject("thinking", { type: "disabled" });
  } else if ((provider === "dashscope" || provider === "siliconflow") && /qwen3/i.test(model)) {
    inject("enable_thinking", false);
  } else if (
    (provider === "openai" && /^(?:o[134]|gpt-5)/i.test(model)) ||
    (provider === "gemini" && /gemini-2\.5/i.test(model))
  ) {
    inject("reasoning_effort", "low");
  }

  return { body: next, injectedKeys };
}

export function adaptImagePayload(
  baseUrl: string,
  model: string,
  body: Record<string, unknown>,
  rejectedKeys?: ReadonlySet<string>,
): AdaptedPayload {
  const provider = detectProvider(baseUrl);
  const next: Record<string, unknown> = { ...body };
  const injectedKeys: string[] = [];

  const inject = (key: string, value: unknown) => {
    if (key in next || rejectedKeys?.has(key)) return;
    next[key] = value;
    injectedKeys.push(key);
  };

  if (rejectedKeys?.has("negative_prompt")) {
    delete next.negative_prompt;
  }

  if (provider === "ark" || provider === "openai") {
    delete next.negative_prompt;
    if (typeof next.image_size === "string") {
      const rawSize = next.image_size;
      delete next.image_size;
      if (provider === "openai") {
        next.size =
          rawSize === "1280x720"
            ? "1536x1024"
            : rawSize === "720x1280" || rawSize === "768x1024"
              ? "1024x1536"
              : "1024x1024";
      } else {
        // Seedream 4.0+ requires >= 921,600 px; 960x1280 preserves exact 3:4 ratio
        next.size = rawSize === "768x1024" ? "960x1280" : rawSize;
      }
    }
    if (provider === "ark") {
      if (Array.isArray(next.image) && supportsMultiImageModel(baseUrl, model)) {
        inject("sequential_image_generation", "disabled");
      }
      inject("response_format", "b64_json");
      inject("watermark", false);
    }
  }

  return { body: next, injectedKeys };
}

export function stripOptionalKeys(
  body: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...body };
  for (const key of keys) delete next[key];
  return next;
}

export function arkOriginalSize(w: number, h: number): string {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  // Keep pixel count around 1280x1280 (>= 921,600 px required by Seedream 4.0+)
  // while preserving exact source aspect ratio rounded to multiples of 16.
  const scale = Math.sqrt((1280 * 1280) / (safeW * safeH));
  const outW = Math.max(512, Math.round((safeW * scale) / 16) * 16);
  const outH = Math.max(512, Math.round((safeH * scale) / 16) * 16);
  return `${outW}x${outH}`;
}

export function pngDataUrlDimensions(dataUrl: string): [number, number] | null {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) return null;
  try {
    // First 32 base64 chars decode to 24 bytes: 8-byte PNG signature + 8-byte IHDR header + 8-byte W/H.
    const headB64 = dataUrl.slice(prefix.length, prefix.length + 32);
    const bin = atob(headB64);
    if (bin.length < 24) return null;
    if (
      bin.charCodeAt(0) !== 0x89 ||
      bin.charCodeAt(1) !== 0x50 ||
      bin.charCodeAt(2) !== 0x4e ||
      bin.charCodeAt(3) !== 0x47
    ) {
      return null;
    }
    const w =
      ((bin.charCodeAt(16) << 24) |
        (bin.charCodeAt(17) << 16) |
        (bin.charCodeAt(18) << 8) |
        bin.charCodeAt(19)) >>>
      0;
    const h =
      ((bin.charCodeAt(20) << 24) |
        (bin.charCodeAt(21) << 16) |
        (bin.charCodeAt(22) << 8) |
        bin.charCodeAt(23)) >>>
      0;
    return w > 0 && h > 0 ? [w, h] : null;
  } catch {
    return null;
  }
}

export function jpegDataUrlDimensions(dataUrl: string): [number, number] | null {
  const match = dataUrl.match(/^data:image\/jpe?g;base64,/);
  if (!match) return null;
  try {
    const bin = atob(dataUrl.slice(match[0].length));
    const len = bin.length;
    if (len < 4 || bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8) return null;
    let i = 2;
    while (i + 3 < len) {
      while (i < len && bin.charCodeAt(i) !== 0xff) i++;
      while (i < len && bin.charCodeAt(i) === 0xff) i++;
      if (i >= len) break;
      const marker = bin.charCodeAt(i++);
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 1 >= len) break;
      const segLen = (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
      if (segLen < 2 || i + segLen > len) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        const h = (bin.charCodeAt(i + 3) << 8) | bin.charCodeAt(i + 4);
        const w = (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6);
        return w > 0 && h > 0 ? [w, h] : null;
      }
      i += segLen;
    }
    return null;
  } catch {
    return null;
  }
}

export function imageDataUrlDimensions(dataUrl: string): [number, number] | null {
  return pngDataUrlDimensions(dataUrl) ?? jpegDataUrlDimensions(dataUrl);
}

export function decodeBase64DataUrl(rawB64: string): string {
  const trimmed = rawB64.trim();
  const mime = trimmed.startsWith("/9j/")
    ? "image/jpeg"
    : trimmed.startsWith("UklGR")
      ? "image/webp"
      : "image/png";
  return `data:${mime};base64,${trimmed}`;
}

// Per-session cache of optional vendor keys rejected with HTTP 400 by a specific endpoint+model.
const rejectedParamCache = new Map<string, Set<string>>();

function cacheKey(baseUrl: string, model: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "")}::${model.trim()}`;
}

export function getRejectedParams(baseUrl: string, model: string): ReadonlySet<string> | undefined {
  return rejectedParamCache.get(cacheKey(baseUrl, model));
}

export function rememberRejectedParams(
  baseUrl: string,
  model: string,
  keys: readonly string[],
): void {
  if (!keys.length) return;
  const key = cacheKey(baseUrl, model);
  const existing = rejectedParamCache.get(key) ?? new Set<string>();
  for (const k of keys) existing.add(k);
  if (rejectedParamCache.size > 64) {
    const first = rejectedParamCache.keys().next().value;
    if (first !== undefined) rejectedParamCache.delete(first);
  }
  rejectedParamCache.set(key, existing);
}

export function clearRejectedParamsCache(): void {
  rejectedParamCache.clear();
}

export const MEDIA_REF_PREFIX = "media:";
const MIN_DEHYDRATE_LENGTH = 4096;
const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,/i;

const idToDataUrl = new Map<string, string>();
const dataUrlToId = new Map<string, string>();
let collisionSeq = 0;

function fastImageHash(src: string): string {
  // Deterministic 2x32-bit FNV-1a over length + head/mid/tail slices
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const len = src.length;
  const mid = len >> 1;
  const sample =
    len <= 512
      ? src
      : `${len}:${src.slice(0, 160)}:${src.slice(mid - 80, mid + 80)}:${src.slice(-160)}`;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${len.toString(36)}`;
}

/**
 * Registers a large image data URL in the deduplicated in-memory asset pool
 * and returns a compact `media:<id>` pointer. Small or non-image strings are
 * returned unchanged.
 */
export function registerMediaAsset(src: string): string {
  if (src.length < MIN_DEHYDRATE_LENGTH || !IMAGE_DATA_URL_RE.test(src)) return src;
  const existingId = dataUrlToId.get(src);
  if (existingId) return existingId;

  let candidate = MEDIA_REF_PREFIX + fastImageHash(src);
  const existingValue = idToDataUrl.get(candidate);
  if (existingValue !== undefined && existingValue !== src) {
    collisionSeq += 1;
    candidate = `${candidate}_${collisionSeq.toString(36)}`;
  }
  idToDataUrl.set(candidate, src);
  dataUrlToId.set(src, candidate);
  return candidate;
}

/**
 * Resolves a `media:<id>` pointer back to its original data URL.
 * Non-pointer strings are returned as-is.
 */
export function resolveMediaAsset(ref: string): string {
  if (!ref.startsWith(MEDIA_REF_PREFIX)) return ref;
  return idToDataUrl.get(ref) ?? ref;
}

function mapMediaFields<T>(value: T, convert: (src: string) => string): T {
  const seen = new WeakMap<object, unknown>();
  function visit(item: unknown, field: string): unknown {
    if (
      typeof item === "string" &&
      (field === "image" ||
        field === "images" ||
        field === "thumbnail" ||
        field === "cutoutImage" ||
        field === "foregroundCutout")
    ) {
      return convert(item);
    }
    if (!item || typeof item !== "object") return item;
    if (seen.has(item)) return seen.get(item);
    if (Array.isArray(item)) {
      let copy = item;
      for (let i = 0; i < item.length; i++) {
        const child = visit(item[i], field);
        if (child === item[i]) continue;
        if (copy === item) copy = item.slice();
        copy[i] = child;
      }
      return copy;
    }
    const input = item as Record<string, unknown>;
    let result = input;
    for (const key of Object.keys(input)) {
      const child = visit(input[key], key);
      if (child === input[key]) continue;
      if (result === input) result = { ...input };
      result[key] = child;
    }
    seen.set(item, result);
    return result;
  }
  return visit(value, "") as T;
}

/**
 * Replaces large image data URLs in undo/redo history snapshots with compact
 * `media:<id>` pointers while preserving structural sharing for unchanged nodes.
 */
export function dehydrateHistoryImages<T>(value: T): T {
  return mapMediaFields(value, registerMediaAsset);
}

/**
 * Restores `media:<id>` pointers in a history snapshot back to live image URLs.
 */
export function rehydrateHistoryImages<T>(value: T): T {
  return mapMediaFields(value, resolveMediaAsset);
}

export function getMediaAssetStats(): { count: number; totalBytes: number } {
  let totalBytes = 0;
  for (const dataUrl of idToDataUrl.values()) {
    totalBytes += dataUrl.length;
  }
  return { count: idToDataUrl.size, totalBytes };
}

export function clearMediaAssets(): void {
  idToDataUrl.clear();
  dataUrlToId.clear();
  collisionSeq = 0;
}

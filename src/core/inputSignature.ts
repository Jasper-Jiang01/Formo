/**
 * Fast, deterministic FNV-1a 32-bit fingerprint for upstream node inputs.
 * Works identically in browser and Node without crypto dependencies, and samples
 * large data URLs in O(1) time so stale detection never blocks the UI thread.
 */
export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** O(1) fingerprint for potentially multi-megabyte image data URLs or URLs. */
export function imageFingerprint(src?: string): string {
  if (!src) return "";
  if (src.length <= 160) return src;
  const mid = Math.floor(src.length / 2);
  return `${src.length}:${src.slice(0, 64)}:${src.slice(mid - 24, mid + 24)}:${src.slice(-48)}`;
}

/** Stable JSON-like serialization for small structured input descriptors. */
export function fingerprintParts(parts: ReadonlyArray<string | number | boolean | undefined>): string {
  return fnv1aHash(parts.map((p) => (p === undefined ? "" : String(p))).join("\u001f"));
}

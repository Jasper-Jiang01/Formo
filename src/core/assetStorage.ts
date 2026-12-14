import type { PersistedWorkspace } from "./persistence.ts";
import type { ImageInput } from "./references.ts";
export interface Collection {
  id: string;
  name: string;
  items: ImageInput[];
  board: boolean;
  tags?: string[];
  strength?: string;
}
export interface PackedWorkspace {
  schema: "altera.assets.v1";
  workspace: PersistedWorkspace;
  keys: string[];
}
const prefix = "asset:";
let lastImages = new Map<string, string>();

// Only transform actual image fields, never user copy or notes. Includes direction
// snapshots, moodboards and private collections. The original document stays immutable.
function mapImages<T>(value: T, convert: (src: string) => string, field = ""): T {
  if (typeof value === "string" && (field === "image" || field === "images"))
    return convert(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapImages(v, convert, field)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, mapImages(v, convert, k)]),
    ) as T;
  return value;
}
export async function packWorkspace(doc: PersistedWorkspace) {
  const pending = new Map<string, Promise<string>>();
  mapImages(doc, (src) => {
    if (!pending.has(src) && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) {
      const known = lastImages.get(src);
      pending.set(
        src,
        known
          ? Promise.resolve(known)
          : crypto.subtle
              .digest("SHA-256", new TextEncoder().encode(src))
              .then(
                (buf) =>
                  prefix +
                  Array.from(new Uint8Array(buf), (v) => v.toString(16).padStart(2, "0")).join(""),
              ),
      );
    }
    return src;
  });
  const byUrl = new Map(
    await Promise.all(Array.from(pending, async ([url, key]) => [url, await key] as const)),
  );
  lastImages = byUrl;
  const urls = new Map(Array.from(byUrl, ([url, key]) => [key, url]));
  const packed: PackedWorkspace = {
    schema: "altera.assets.v1",
    keys: [...urls.keys()],
    workspace: mapImages(doc, (url) => byUrl.get(url) ?? url),
  };
  return { packed, urls };
}
export function makeBlob(url: string) {
  const comma = url.indexOf(",");
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: url.slice(5, url.indexOf(";")) });
}
async function dataUri(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return "data:" + blob.type + ";base64," + btoa(parts.join(""));
}
export async function unpackWorkspace(packed: PackedWorkspace, blobs: Map<string, Blob>) {
  const urls = new Map(
    await Promise.all(
      packed.keys.map(async (key) => {
        const blob = blobs.get(key);
        if (!(blob instanceof Blob)) throw new Error("画布图片缺失");
        return [key, await dataUri(blob)] as const;
      }),
    ),
  );
  return mapImages(packed.workspace, (key) => {
    if (key.startsWith(prefix) && !urls.has(key)) throw new Error("图片引用无效");
    return urls.get(key) ?? key;
  });
}

// All image updates and the document are committed together. Undo and redo keep
// their own in-memory images, so restoring a removed image simply writes it again.
export function writePacked(
  store: IDBObjectStore,
  key: string,
  packed: PackedWorkspace,
  urls: Map<string, string>,
) {
  const req = store.getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"));
  req.onsuccess = () => {
    try {
      const existing = new Set(req.result);
      for (const [id, url] of urls) if (!existing.has(id)) store.put(makeBlob(url), id);
      for (const id of existing) if (!urls.has(String(id))) store.delete(id);
      store.put(packed, key);
    } catch {
      store.transaction.abort();
    }
  };
}
export function readPacked(store: IDBObjectStore, packed: PackedWorkspace) {
  // Start every request synchronously within the active transaction.
  const reads = packed.keys.map(
    (key) =>
      new Promise<[string, Blob]>((resolve, reject) => {
        const req = store.get(key);
        req.onsuccess = () => resolve([key, req.result]);
        req.onerror = () => reject(req.error);
      }),
  );
  return Promise.all(reads).then((entries) => unpackWorkspace(packed, new Map(entries)));
}

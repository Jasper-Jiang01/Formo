import type { PersistedWorkspace } from "./persistence.ts";
import type { ImageInput } from "./references.ts";
import { sha256Bytes } from "./sha256.ts";
export type AssetSourceType = "generated" | "web" | "upload" | "moodboard";

export interface Collection {
  id: string;
  name: string;
  items: ImageInput[];
  board: boolean;
  thumbnail?: string;
  borrowNote?: string;
  tags?: string[];
  strength?: string;
  sourceType?: AssetSourceType;
  sourceUrl?: string;
  createdAt?: number;
}
export interface PackedWorkspace {
  schema: "altera.assets.v1";
  workspace: PersistedWorkspace;
  keys: string[];
}
export const ASSET_KEY_PREFIX = "asset:";
const prefix = ASSET_KEY_PREFIX;
let lastImages = new Map<string, string>();

// Only transform actual image fields, never user copy, notes, or node source selectors
// (e.g. `mixPicks.image = "asset:3"`). Includes direction snapshots, moodboards and private
// collections. The original document stays immutable.
// Clone only the paths whose URLs actually change. A version can share an
// artwork with the current direction and several snapshots in the same save.
const NON_MEDIA_CONTAINERS = new Set(["mixPicks"]);

function mapImages<T>(value: T, convert: (src: string) => string): T {
  const seen = new WeakMap<object, unknown>();
  function visit(item: unknown, field: string): unknown {
    if (NON_MEDIA_CONTAINERS.has(field)) return item;
    if (typeof item === "string" && (field === "image" || field === "images" || field === "thumbnail"))
      return convert(item);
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
      // The same string array may also appear in fields unrelated to images.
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
// Limit temporary UTF-8 buffers and FileReader allocations when opening or
// saving many originals together. IDB get requests still start synchronously.
async function imageEntries(keys: string[], convert: (key: string) => Promise<string>) {
  const result = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 4) {
    const batch = keys.slice(i, i + 4);
    const values = await Promise.all(batch.map(convert));
    batch.forEach((key, offset) => result.set(key, values[offset]!));
  }
  return result;
}

export async function packWorkspace(doc: PersistedWorkspace) {
  const pending = new Set<string>();
  mapImages(doc, (src) => {
    if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) pending.add(src);
    return src;
  });
  const byUrl = await imageEntries([...pending], async (url) => {
    const known = lastImages.get(url);
    if (known) return known;
    const digest = await sha256Bytes(new TextEncoder().encode(url));
    return prefix + Array.from(digest, (v) => v.toString(16).padStart(2, "0")).join("");
  });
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
  const encoded = url.slice(comma + 1);
  const native = (Uint8Array as typeof Uint8Array & {
    fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
  }).fromBase64;
  let bytes: Uint8Array<ArrayBuffer>;
  if (native) {
    bytes = native(encoded);
  } else {
    // Uint8Array.from(string, callback) materializes a large intermediate array.
    const binary = atob(encoded);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: url.slice(5, url.indexOf(";")) });
}
async function dataUri(blob: Blob) {
  if (typeof FileReader !== "undefined") {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reader.onabort = () => reject(new Error("无法读取画布图片"));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return "data:" + blob.type + ";base64," + btoa(parts.join(""));
}
export async function unpackWorkspace(packed: PackedWorkspace, blobs: Map<string, Blob>) {
  const urls = await imageEntries(packed.keys, async (key) => {
    const blob = blobs.get(key);
    if (!(blob instanceof Blob)) throw new Error("画布图片缺失");
    return dataUri(blob);
  });
  return mapImages(packed.workspace, (key) => {
    if (key.startsWith(prefix) && !urls.has(key)) throw new Error("图片引用无效");
    return urls.get(key) ?? key;
  });
}

export interface IdbWriteStore {
  get(key: IDBValidKey | IDBKeyRange): Promise<unknown>;
  getAllKeys(query?: IDBValidKey | IDBKeyRange): Promise<IDBValidKey[]>;
  put(value: unknown, key?: IDBValidKey): Promise<IDBValidKey>;
  delete(key: IDBValidKey | IDBKeyRange): Promise<void>;
}

export interface IdbReadStore {
  get(key: IDBValidKey | IDBKeyRange): Promise<unknown>;
}

function partitionStoreKeys(allKeys: IDBValidKey[], currentKey: string) {
  const existingAssets = new Set<string>();
  const otherWorkspaceKeys: IDBValidKey[] = [];
  for (const k of allKeys) {
    const s = String(k);
    if (s.startsWith(prefix)) existingAssets.add(s);
    else if (s !== currentKey) otherWorkspaceKeys.push(k);
  }
  return { existingAssets, otherWorkspaceKeys };
}

function addReferencedAssetKeys(referenced: Set<string>, record: unknown) {
  const packed = record as PackedWorkspace | undefined;
  if (packed?.schema === "altera.assets.v1" && Array.isArray(packed.keys)) {
    for (const refKey of packed.keys) referenced.add(refKey);
  }
}

export async function writePackedIdb(
  store: IdbWriteStore,
  key: string,
  packed: PackedWorkspace,
  urls: Map<string, string>,
) {
  const { existingAssets, otherWorkspaceKeys } = partitionStoreKeys(
    await store.getAllKeys(),
    key,
  );
  for (const [id, url] of urls) {
    if (!existingAssets.has(id)) await store.put(makeBlob(url), id);
  }
  await store.put(packed, key);

  // Never delete asset blobs that are still referenced by other projects in the same store.
  const referenced = new Set<string>(urls.keys());
  for (const otherKey of otherWorkspaceKeys) {
    addReferencedAssetKeys(referenced, await store.get(otherKey));
  }
  for (const id of existingAssets) {
    if (!referenced.has(id)) await store.delete(id);
  }
}

export async function readPackedIdb(store: IdbReadStore, packed: PackedWorkspace) {
  const entries = await Promise.all(
    packed.keys.map(async (k) => [k, (await store.get(k)) as Blob] as const),
  );
  return unpackWorkspace(packed, new Map(entries));
}

// Legacy raw IDB fallback for environments without native IDBDatabase globals (e.g. Node mocks).
export function writePacked(
  store: IDBObjectStore,
  key: string,
  packed: PackedWorkspace,
  urls: Map<string, string>,
) {
  const req = store.getAllKeys();
  req.onsuccess = () => {
    try {
      const { existingAssets, otherWorkspaceKeys } = partitionStoreKeys(req.result, key);
      for (const [id, url] of urls) if (!existingAssets.has(id)) store.put(makeBlob(url), id);
      store.put(packed, key);

      const referenced = new Set<string>(urls.keys());
      if (!otherWorkspaceKeys.length) {
        for (const id of existingAssets) if (!referenced.has(id)) store.delete(id);
        return;
      }
      let remaining = otherWorkspaceKeys.length;
      for (const otherKey of otherWorkspaceKeys) {
        const getReq = store.get(otherKey);
        getReq.onsuccess = () => {
          addReferencedAssetKeys(referenced, getReq.result);
          if (--remaining === 0) {
            for (const id of existingAssets) if (!referenced.has(id)) store.delete(id);
          }
        };
        getReq.onerror = () => {
          store.transaction.abort();
        };
      }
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

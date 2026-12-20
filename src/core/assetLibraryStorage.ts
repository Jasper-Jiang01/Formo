import { workspaceKey } from "./workspaceScope.ts";
import { openDB, type IDBPDatabase } from "idb";
import type { Collection } from "./assetStorage.ts";

const LIB_DB_NAME = workspaceKey("altera_asset_library_v1");
const LIB_STORE_NAME = "library";
const LIB_RECORD_KEY = "collections";
const LIB_FALLBACK_KEY = workspaceKey("altera_asset_library_fallback_v1");

function hasNativeIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && typeof IDBDatabase !== "undefined";
}

function openLibraryDb(): Promise<IDBPDatabase> {
  return openDB(LIB_DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(LIB_STORE_NAME)) {
        db.createObjectStore(LIB_STORE_NAME);
      }
    },
  });
}

/**
 * Merge two asset collections lists while preserving order and deduplicating by id.
 * Entries in `primary` take precedence over `secondary`.
 */
export function mergeAssetCollections(
  primary: readonly Collection[],
  secondary: readonly Collection[],
): Collection[] {
  const seen = new Set<string>();
  const merged: Collection[] = [];
  for (const list of [primary, secondary]) {
    for (const item of list) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export async function saveSharedAssetLibrary(collections: Collection[]): Promise<void> {
  if (typeof window === "undefined") return;
  let db: IDBPDatabase | undefined;
  try {
    if (hasNativeIndexedDb()) {
      db = await openLibraryDb();
      await db.put(LIB_STORE_NAME, collections, LIB_RECORD_KEY);
      try {
        localStorage.removeItem(LIB_FALLBACK_KEY);
      } catch {
        // ignore storage cleanup error
      }
      return;
    }
  } catch {
    // fall through to localStorage
  } finally {
    db?.close();
  }
  try {
    localStorage.setItem(LIB_FALLBACK_KEY, JSON.stringify(collections));
  } catch {
    // Quota or headless environment; workspace persistence still retains current project copy
  }
}

export async function loadSharedAssetLibrary(): Promise<Collection[]> {
  if (typeof window === "undefined") return [];
  let db: IDBPDatabase | undefined;
  try {
    if (hasNativeIndexedDb()) {
      db = await openLibraryDb();
      const stored = await db.get(LIB_STORE_NAME, LIB_RECORD_KEY);
      if (Array.isArray(stored)) return stored as Collection[];
    }
  } catch {
    // fall through to localStorage fallback
  } finally {
    db?.close();
  }
  try {
    const raw = localStorage.getItem(LIB_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Collection[]) : [];
  } catch {
    return [];
  }
}

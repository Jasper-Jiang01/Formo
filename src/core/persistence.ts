import { validGraph } from "./recipe.ts";
import type { CanvasEdge, CanvasNode, TechniqueItem } from "./types.ts";

export interface PersistedWorkspace {
  schema: "altera.workspace.v1";
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  techniques: TechniqueItem[];
  savedAt: number;
}

const DB_NAME = "altera_studio_v1";
const STORE_NAME = "workspace";
const RECORD_KEY = "current";
const FALLBACK_KEY = "altera_workspace_fallback_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

// Running jobs only exist in memory. Keep immutable document objects shared across undo steps.
export function settledNodes(nodes: CanvasNode[]): CanvasNode[] {
  if (!nodes.some((n) => n.status === "running")) return nodes;
  return nodes.map((n) =>
    n.status === "running" ? { ...n, status: "stale", stale: true, runMessage: undefined } : n,
  );
}

export async function saveWorkspaceToIndexedDb(data: PersistedWorkspace): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error("本机数据库保存失败"));
      tx.objectStore(STORE_NAME).put(data, RECORD_KEY);
    });
  } catch {
    // Propagate quota errors when neither storage backend can save the current revision.
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(data));
    return;
  } finally {
    db?.close();
  }
  try {
    const previous = localStorage.getItem(FALLBACK_KEY);
    if (previous && JSON.parse(previous).savedAt <= data.savedAt)
      localStorage.removeItem(FALLBACK_KEY);
  } catch {
    /* IndexedDB commit was successful. */
  }
}

function validRecord(data: PersistedWorkspace | null): data is PersistedWorkspace {
  return (
    data?.schema === "altera.workspace.v1" &&
    Number.isFinite(data.savedAt) &&
    validGraph(data.nodes, data.edges, true) &&
    Array.isArray(data.techniques)
  );
}

export async function loadWorkspaceFromIndexedDb(): Promise<PersistedWorkspace | null> {
  let db: IDBDatabase | undefined;
  let primary: PersistedWorkspace | null = null;
  let backup: PersistedWorkspace | null = null;
  let failed = false;
  try {
    db = await openDb();
    const tx = db.transaction(STORE_NAME, "readonly");
    primary = await new Promise((resolve, reject) => {
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = tx.onabort = () => reject(new Error("读取画布失败"));
    });
  } catch {
    failed = typeof indexedDB !== "undefined";
  } finally {
    db?.close();
  }
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      try {
        backup = JSON.parse(raw);
      } catch {
        failed = true;
      }
    }
  } catch {
    failed ||= !db;
  }
  const latest = [primary, backup].filter(validRecord).sort((a, b) => b.savedAt - a.savedAt)[0];
  if (latest) return latest;
  if (primary || backup || failed) throw new Error("无法恢复本机画布，已暂停自动保存以保护原稿");
  return null;
}

export async function clearWorkspaceInIndexedDb(): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
    });
  } finally {
    db?.close();
  }
  localStorage.removeItem(FALLBACK_KEY);
}

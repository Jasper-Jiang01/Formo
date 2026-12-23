import { workspaceKey } from "./workspaceScope.ts";
import { creativeTaskSchema, type CreativeTask } from "./creativeTask.ts";
import { restoreLocalAnalysis } from "./designDeconstruct.ts";
import { openDB, type IDBPDatabase } from "idb";
import { z } from "zod/mini";
import {
  packWorkspace,
  readPacked,
  readPackedIdb,
  writePacked,
  writePackedIdb,
  type Collection,
  type PackedWorkspace,
} from "./assetStorage.ts";
import { restoreGraph, restoreSeriesArtwork, validGraph } from "./recipe.ts";
import type { CanvasEdge, CanvasGroup, CanvasNode, CrossMixState, TechniqueItem } from "./types.ts";

export interface PersistedWorkspace {
  agentNotes?: import("../core/agentAssist.ts").AgentNotes;
  creativeTask?: CreativeTask;
  schema: "altera.workspace.v1";
  graphVersion?: 1 | 2;
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups?: CanvasGroup[];
  crossMix?: CrossMixState;
  techniques: TechniqueItem[];
  collections?: Collection[];
  savedAt: number;
}

const DB_NAME = workspaceKey("altera_studio_v1");
const STORE_NAME = "workspace";
const RECORD_KEY = "current";
const FALLBACK_KEY = workspaceKey("altera_workspace_fallback_v1");

function recordKeyFor(projectId?: string): string {
  return !projectId || projectId === "default" ? RECORD_KEY : `project:${projectId}`;
}

function fallbackKeyFor(projectId?: string): string {
  return !projectId || projectId === "default"
    ? FALLBACK_KEY
    : `${FALLBACK_KEY}:${projectId}`;
}

const persistedWorkspaceSchema = z.object({
  schema: z.literal("altera.workspace.v1"),
  graphVersion: z.optional(z.union([z.literal(1), z.literal(2)])),
  projectName: z.string(),
  nodes: z.array(z.unknown()),
  edges: z.array(z.unknown()),
  groups: z.optional(z.array(z.object({
    id: z.string(),
    name: z.string(),
    nodeIds: z.array(z.number()),
    collapsed: z.optional(z.boolean()),
    x: z.optional(z.number()),
    y: z.optional(z.number()),
  }))),
  techniques: z.array(z.object({ id: z.union([z.string(), z.number()]) })),
  collections: z.optional(z.array(z.object({
    name: z.string(),
    items: z.array(z.object({ image: z.string() })),
    thumbnail: z.optional(z.string()),
    tags: z.optional(z.array(z.string())),
    borrowNote: z.optional(z.string()),
    sourceType: z.optional(z.union([
      z.literal("generated"),
      z.literal("web"),
      z.literal("upload"),
      z.literal("moodboard"),
    ])),
    sourceUrl: z.optional(z.string()),
    createdAt: z.optional(z.number()),
  }))),
  savedAt: z.number(),
});

function hasNativeIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && typeof IDBDatabase !== "undefined";
}

function openIdb(): Promise<IDBPDatabase> {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    },
  });
}

function openLegacyDb(): Promise<IDBDatabase> {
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

// A navigation can destroy the page before an asynchronous IndexedDB transaction commits.
// Reuse the existing per-project recovery record. A successful newer save removes it.
export function checkpointWorkspace(data: PersistedWorkspace, projectId: string): boolean {
  if (!validGraph(data.nodes, data.edges, true)) return false;
  try {
    const key = fallbackKeyFor(projectId);
    const previous = localStorage.getItem(key);
    if (previous && JSON.parse(previous).savedAt > data.savedAt) return false;
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    // The workspace may exceed the synchronous store quota. Keep the unload warning active.
    return false;
  }
}

export async function saveWorkspaceToIndexedDb(
  data: PersistedWorkspace,
  projectId?: string,
): Promise<void> {
  if (!validGraph(data.nodes, data.edges, true)) {
    throw new Error("画布连线无效，已保留上次保存的版本");
  }
  const key = recordKeyFor(projectId);
  const fbKey = fallbackKeyFor(projectId);
  let idb: IDBPDatabase | undefined;
  let legacyDb: IDBDatabase | undefined;
  try {
    if (hasNativeIndexedDb()) {
      idb = await openIdb();
      const { packed, urls } = await packWorkspace(data);
      const tx = idb.transaction(STORE_NAME, "readwrite");
      try {
        await writePackedIdb(tx.objectStore(STORE_NAME), key, packed, urls);
        await tx.done;
      } catch (error) {
        // A synchronous encoding/clone failure must not commit partial blob deletions.
        try { tx.abort(); } catch { /* transaction already finished */ }
        await tx.done.catch(() => undefined);
        throw error;
      }
    } else {
      legacyDb = await openLegacyDb();
      const { packed, urls } = await packWorkspace(data);
      const tx = legacyDb.transaction(STORE_NAME, "readwrite");
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error("本机数据库保存失败"));
        writePacked(tx.objectStore(STORE_NAME), key, packed, urls);
      });
    }
  } catch {
    // Propagate quota errors when neither storage backend can save the current revision.
    localStorage.setItem(fbKey, JSON.stringify(data));
    return;
  } finally {
    idb?.close();
    legacyDb?.close();
  }
  try {
    const previous = localStorage.getItem(fbKey);
    if (previous && JSON.parse(previous).savedAt <= data.savedAt)
      localStorage.removeItem(fbKey);
  } catch {
    /* IndexedDB commit was successful. */
  }
}

function restoreRecord(data: PersistedWorkspace | null): PersistedWorkspace | null {
  if (!data || !persistedWorkspaceSchema.safeParse(data).success) return null;
  const restored = data.graphVersion === 2
    ? (validGraph(data.nodes, data.edges, true) ? data : null)
    : migrateGraphV1(data);
  if (!restored) return null;

  // Older workspaces persisted preflight hints as failures. Only clear known
  // validation messages, keeping model errors and any previous drafts intact.
  const graph = restoreSeriesArtwork(restored.nodes, restored.edges);
  const nodes = graph.nodes.map((node): CanvasNode => {
    if (node.kind === "asset" || node.kind === "dna") return restoreLocalAnalysis(node);
    if (
      node.kind !== "generate" || node.status !== "error" ||
      node.lastRunMeta?.engine !== "fallback" ||
      !/^(视觉处理需要主图，请将一张目标素材设为|请先输入探索要求或连接有效素材|当前仅支持本机原图调整，生成新图需要可用的图片模型|请补充要生成的画面内容)/.test(node.lastRunMeta.error ?? "")
    ) return node;
    const stale = Boolean(node.directions?.length || node.artwork);
    return { ...node, status: stale ? "stale" : "idle", stale, lastRunMeta: undefined, runMessage: undefined };
  });
  const task = creativeTaskSchema.safeParse(data.creativeTask);
  return { ...restored, nodes, edges: graph.edges, creativeTask: task.success ? task.data : undefined };
}

function migrateGraphV1(data: PersistedWorkspace): PersistedWorkspace | null {
  const graph = restoreGraph(data.nodes, data.edges, true);
  if (!graph) return null;
  // Early workspaces linked a branch to its live parent. Recover only the exact
  // revision. An unresolved branch stays viewable, but cannot silently rebase.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodes = graph.nodes.map((node) => {
    const ref = node.sourceRef;
    if (node.kind !== "generate" || node.branchBase || ref?.kind !== "generate" ||
        ref.detached || !ref.directionId) return node;
    const parent = byId.get(ref.nodeId);
    if (parent?.kind !== "generate") return node;
    const match = (dir: NonNullable<CanvasNode["directions"]>[number]) =>
      dir.id === ref.directionId && (dir.version ?? 1) === (ref.version ?? 1);
    const base = parent.directions?.find(match) ??
      parent.versions?.flatMap((row) => row.data.directions ?? []).find(match);
    return base ? { ...node, branchBase: structuredClone(base) } : node;
  });
  const edges = graph.edges.filter(({ from, to }) => {
    const target = byId.get(to);
    return !(target?.kind === "generate" && target.sourceRef?.kind === "generate" &&
      target.sourceRef.nodeId === from && byId.get(from)?.kind === "generate");
  });
  return { ...data, graphVersion: 2, nodes, edges };
}

export async function loadWorkspaceFromIndexedDb(
  projectId?: string,
): Promise<PersistedWorkspace | null> {
  const key = recordKeyFor(projectId);
  const fbKey = fallbackKeyFor(projectId);
  let idb: IDBPDatabase | undefined;
  let legacyDb: IDBDatabase | undefined;
  let primary: PersistedWorkspace | null = null;
  let backup: PersistedWorkspace | null = null;
  let failed = false;
  try {
    if (hasNativeIndexedDb()) {
      idb = await openIdb();
      const tx = idb.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const read = async () => {
        const raw: PersistedWorkspace | PackedWorkspace | undefined = await store.get(key);
        if (raw === undefined) return null;
        if (!raw) throw new Error("工作区记录无效");
        return raw.schema === "altera.assets.v1" ? readPackedIdb(store, raw) : raw;
      };
      [primary] = await Promise.all([read(), tx.done]);
    } else {
      legacyDb = await openLegacyDb();
      const tx = legacyDb.transaction(STORE_NAME, "readonly");
      primary = await new Promise((resolve, reject) => {
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          if (req.result?.schema !== "altera.assets.v1") return resolve(req.result ?? null);
          try {
            resolve(readPacked(tx.objectStore(STORE_NAME), req.result));
          } catch (error) {
            reject(error);
          }
        };
        req.onerror = tx.onabort = () => reject(new Error("读取画布失败"));
      });
    }
  } catch {
    failed = typeof indexedDB !== "undefined";
  } finally {
    idb?.close();
    legacyDb?.close();
  }
  try {
    const raw = localStorage.getItem(fbKey);
    if (raw !== null) {
      try {
        backup = JSON.parse(raw);
        if (!backup) failed = true;
      } catch {
        failed = true;
      }
    }
  } catch {
    failed ||= !idb && !legacyDb;
  }
  const latest = [primary, backup]
    .map((record) => {
      // A malformed legacy branch must not block a healthy alternate record.
      try { return restoreRecord(record); }
      catch { failed = true; return null; }
    })
    .filter((record): record is PersistedWorkspace => !!record)
    .sort((a, b) => b.savedAt - a.savedAt)[0];
  if (latest) return latest;
  if (primary || backup || failed) throw new Error("无法恢复本机画布，已暂停自动保存以保护原稿");
  return null;
}

export async function clearWorkspaceInIndexedDb(projectId?: string): Promise<void> {
  const key = recordKeyFor(projectId);
  const fbKey = fallbackKeyFor(projectId);
  let idb: IDBPDatabase | undefined;
  let legacyDb: IDBDatabase | undefined;
  try {
    if (hasNativeIndexedDb()) {
      idb = await openIdb();
      if (!projectId) await idb.clear(STORE_NAME);
      else await idb.delete(STORE_NAME, key);
    } else {
      legacyDb = await openLegacyDb();
      const tx = legacyDb.transaction(STORE_NAME, "readwrite");
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
        if (!projectId) tx.objectStore(STORE_NAME).clear();
        else tx.objectStore(STORE_NAME).delete(key);
      });
    }
  } finally {
    idb?.close();
    legacyDb?.close();
  }
  localStorage.removeItem(fbKey);
}

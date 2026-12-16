import type { AssetSourceType, Collection } from "./assetStorage.ts";
import type { CanvasNode } from "./types.ts";
import { boardItems, type ImageInput } from "./references.ts";
import { getGroupMembers } from "./moodboard.ts";
import { safeRandomUUID } from "./uuid.ts";

export type AssetMeta = Pick<Collection, "name" | "tags" | "borrowNote">;
type Filter = { keyword?: string; tag?: string; sourceType?: AssetSourceType };

// Local reads/writes use the in-memory workspace snapshot. Its persistence queue
// commits the asset blobs and all references together, including undo and reload.
export interface AssetRepository {
  listAssets(filter?: Filter): readonly Collection[];
  getAsset(id: string): Collection | undefined;
  saveAsset(input: Omit<Collection, "id">): Collection;
  updateAssetMeta(id: string, patch: Partial<AssetMeta>): boolean;
  deleteAsset(id: string): void;
  resolveImageUrl(id: string, index?: number, thumbnail?: boolean): string | undefined;
}

function pickImage(n: CanvasNode): ImageInput[] {
  if (!n.image) return [];
  const { image, name, dimensions, analyzedColors, analyzedLock, analyzedLayouts,
    analyzedPaletteName, analyzedRatio, analyzedSize, analyzedMoodTags } = n;
  return [{ image, name, dimensions, analyzedColors, analyzedLock, analyzedLayouts,
    analyzedPaletteName, analyzedRatio, analyzedSize, analyzedMoodTags }];
}

export function collectAsset(n: CanvasNode, nodes: CanvasNode[]) {
  const board = n.kind === "style";
  const members = board ? getGroupMembers(nodes, n.id) : [];
  const items = board
    ? members.length ? members.flatMap(pickImage) : boardItems(n)
    : pickImage(n);
  return {
    name: n.name || "本机收藏",
    board,
    items,
    tags: n.tags,
    strength: n.strength,
    sourceType: (board ? "moodboard" : "upload") as AssetSourceType,
    createdAt: Date.now(),
  };
}

async function previewImage(source: string) {
  if (typeof Image === "undefined" || !/^(data:image\/(png|jpeg|webp|gif);base64,|\/moon\.png$)/i.test(source))
    return;
  const image = new Image();
  image.src = source;
  await image.decode();
  const scale = Math.min(1, 400 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/webp", 0.82);
  if (url.startsWith("data:image/webp") && (!source.startsWith("data:") || url.length < source.length))
    return url;
}

export function createLocalAssetRepository(
  read: () => Collection[],
  commit: (entries: Collection[]) => void,
): AssetRepository {
  const find = (id: string) => read().find((item) => item.id === id);
  function patch(id: string, changes: Partial<Collection>) {
    if (!find(id)) return false;
    commit(read().map((entry) => entry.id === id ? { ...entry, ...changes } : entry));
    return true;
  }
  return {
    listAssets({ tag, keyword, sourceType } = {}) {
      const q = keyword?.trim().toLowerCase();
      if (!q && !tag && !sourceType) return read();
      return read().filter((item) => {
        const effectiveType: AssetSourceType =
          item.sourceType ?? (item.board ? "moodboard" : "upload");
        return (
          (!sourceType || effectiveType === sourceType) &&
          (!tag || item.tags?.includes(tag)) &&
          (!q ||
            [item.name, item.borrowNote, item.sourceUrl, ...(item.tags ?? [])]
              .join(" ")
              .toLowerCase()
              .includes(q))
        );
      });
    },
    getAsset(id) {
      const entry = find(id);
      return entry && structuredClone(entry);
    },
    saveAsset(input) {
      if (!input.items.length) throw new Error("请先添加图片");
      const entry: Collection = {
        ...structuredClone(input),
        id: safeRandomUUID(),
        sourceType: input.sourceType ?? (input.board ? "moodboard" : "upload"),
        createdAt: input.createdAt ?? Date.now(),
      };
      commit([entry, ...read()]);
      // A late thumbnail must never restore a deleted favorite or overwrite edits.
      void previewImage(entry.items[0]!.image).then((thumbnail) => {
        if (thumbnail && find(entry.id)?.items === entry.items) patch(entry.id, { thumbnail });
      }).catch(() => { /* Original image is already saved and usable as the preview. */ });
      return structuredClone(entry);
    },
    updateAssetMeta(id, { name, tags, borrowNote }) {
      const current = find(id);
      if (!current || (name !== undefined && !name.trim())) return false;
      return patch(id, {
        name: name?.trim().slice(0, 80) ?? current.name,
        tags: tags ? [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 12) : current.tags,
        borrowNote: borrowNote?.trim().slice(0, 256) ?? current.borrowNote,
      });
    },
    deleteAsset(id) {
      if (find(id)) commit(read().filter((entry) => entry.id !== id));
    },
    resolveImageUrl(id, index = 0, thumbnail = false) {
      const entry = find(id);
      if (thumbnail && index === 0 && entry?.thumbnail) return entry.thumbnail;
      return entry?.items[index]?.image;
    },
  };
}

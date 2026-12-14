import { analyzeImageSource, type AnalyzedImage } from "./imageAnalyzer.ts";
import {
  BORROW_DIMENSION_META,
  type CanvasNode,
  type ReferenceSettings,
  type BorrowDimension,
} from "./types.ts";

export const defaultDimensions: BorrowDimension[] = ["palette", "composition", "mood"];
export const dimensionKeys = Object.keys(BORROW_DIMENSION_META) as BorrowDimension[];
export type ImageInput = ReferenceSettings & { image: string; role?: string };
export type ReferencePhoto = { image: string; scope: string; required: boolean };
export type DropTarget = { boardId: number } | { x: number; y: number };

export function asReference(a: AnalyzedImage): ImageInput {
  return {
    image: a.dataUrl,
    name: a.name,
    dimensions: [...defaultDimensions],
    analyzedColors: a.colors,
    analyzedLock: a.lockColor,
    analyzedPaletteName: a.paletteName,
    analyzedRatio: a.ratio,
    analyzedSize: [a.width, a.height],
    analyzedLayouts: a.layouts,
    analyzedMoodTags: a.moodTags,
  };
}

export async function readImages(files: File[], analyze = analyzeImageSource) {
  const images: ImageInput[] = [];
  const failed: string[] = [];
  // Decode sequentially so a batch of large camera photos doesn't allocate every canvas at once.
  for (const file of files) {
    try {
      if (!file.type.startsWith("image/")) throw new Error();
      images.push(asReference(await analyze(file)));
    } catch {
      failed.push(file.name);
    }
  }
  return { images, failed };
}

export function boardItems(board: CanvasNode): ImageInput[] {
  return (board.images || []).map((image, i) => ({ ...board.imageSettings?.[i], image }));
}
export function boardPatch(items: ImageInput[]) {
  return {
    images: items.map((i) => i.image),
    imageSettings: items.map(({ image, role, ...settings }) => settings),
  };
}
export function appendToBoard(board: CanvasNode, items: ImageInput[]) {
  const current = boardItems(board);
  const existing = new Set(current.map((r) => r.image));
  const overflow: ImageInput[] = [];
  const start = current.length;
  for (const item of items) {
    if (existing.has(item.image)) continue;
    existing.add(item.image);
    if (current.length >= 4) overflow.push(item);
    else current.push(item);
  }
  return { patch: boardPatch(current), added: current.length - start, overflow };
}

export function changeDimension(item: ImageInput, dim: BorrowDimension) {
  const selected = item.dimensions ?? defaultDimensions;
  return {
    ...item,
    dimensions: selected.includes(dim) ? selected.filter((v) => v !== dim) : [...selected, dim],
  };
}

export function referenceHint(item: Partial<ImageInput>, enabled: boolean) {
  if (item.role === "Logo") return "Logo 不参与模型规划";
  const dims = item.dimensions ?? defaultDimensions;
  if (item.role === "已有原稿" || item.role === "作为主图")
    return enabled ? "主图 · 发送前需确认" : "本机主图";
  if (!dims.length) return "未启用借用";
  if (!dims.some((d) => d !== "palette"))
    return item.analyzedColors?.length ? "仅本机取色" : "仅借色 · 等待提取";
  if (enabled) return "模型参考 · 发送前需确认";
  return dims.includes("texture") ? "质感需启用模型" : "仅本机分析";
}

// A standalone reference's explicit choices override an older copy inside a moodboard.
export function referencePlan(upstream: CanvasNode[]) {
  const style = upstream.find((n) => n.kind === "style");
  const candidates: ImageInput[] = upstream.flatMap((n) =>
    n.kind === "asset" && n.image ? [{ ...n, image: n.image }] : [],
  );
  if (style) candidates.push(...boardItems(style));
  // Ensure that an active image-editing source cannot be hidden by a duplicate reference.
  const main =
    candidates.find((r) => r.role === "已有原稿") ?? candidates.find((r) => r.role === "作为主图");
  if (main) {
    const first = candidates.findIndex((r) => r.image === main.image);
    candidates[first] = main;
  }
  const seen = new Set<string>();
  const refs = candidates.filter((r) => {
    if (seen.has(r.image)) return false;
    seen.add(r.image);
    return r.role !== "Logo";
  });
  const uses = (r: ImageInput, d: BorrowDimension) =>
    (r.dimensions ?? defaultDimensions).includes(d);
  const color = refs.find((r) => uses(r, "palette") && r.analyzedColors?.length);
  const composition = refs.find((r) => uses(r, "composition") && r.analyzedLayouts?.length);
  const moods = refs.filter((r) => uses(r, "mood")).flatMap((r) => r.analyzedMoodTags || []);
  const photos = refs.flatMap((r) => {
    const dims = dimensionKeys.filter((d) => uses(r, d));
    const subject = r.role === "已有原稿" || r.role === "作为主图";
    if (!subject && !dims.some((d) => d !== "palette")) return [];
    return [
      {
        image: r.image,
        required: r === main,
        scope: [
          subject ? r.role : "只作参考",
          ...dims.map((d) => BORROW_DIMENSION_META[d].short),
        ].join(" · "),
      },
    ];
  });
  return { color, composition, moods, photos, refs };
}

import { analyzeImageSource, type AnalyzedImage } from "./imageAnalyzer.ts";
import { pickUpstreamDirection } from "./imageTask.ts";
import {
  BORROW_DIMENSION_META,
  type CanvasNode,
  type ReferenceSettings,
  type BorrowDimension,
} from "./types.ts";

export const defaultDimensions: BorrowDimension[] = ["palette", "composition", "mood"];
export function hasDefaultDimensions(item: { dimensions?: BorrowDimension[] }) {
  return item.dimensions?.length === defaultDimensions.length &&
    defaultDimensions.every((d) => item.dimensions?.includes(d));
}

export const defaultStyleBoardDimensions: BorrowDimension[] = [
  "palette",
  "texture",
  "mood",
];
export const dimensionKeys = Object.keys(BORROW_DIMENSION_META) as BorrowDimension[];
export type ImageInput = ReferenceSettings & { image: string; role?: string };
export type ReferencePhoto = { image: string; scope: string; required: boolean; styleIndex?: number };
export type DropTarget = { boardId: number } | { x: number; y: number; startWithImage?: boolean };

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
    analyzedFocus: a.focus,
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
  return (board.images || []).slice(0, MAX_MOODBOARD_IMAGES).map((image, i) => {
    const settings = board.imageSettings?.[i];
    return {
      ...settings,
      dimensions: settings?.dimensions ?? [...defaultStyleBoardDimensions],
      image,
    };
  });
}
export function boardPatch(items: ImageInput[]) {
  const single = items.slice(0, MAX_MOODBOARD_IMAGES);
  return {
    images: single.map((i) => i.image),
    imageSettings: single.map(({ image, role, ...settings }) => settings),
  };
}
export const MAX_MOODBOARD_IMAGES = 1;

function normalizeBoardItem(item: ImageInput): ImageInput {
  return {
    ...item,
    dimensions:
      item.dimensions &&
      !hasDefaultDimensions(item)
        ? item.dimensions
        : [...defaultStyleBoardDimensions],
  };
}

export function replaceBoardImage(item: ImageInput) {
  return boardPatch([normalizeBoardItem(item)]);
}

export function appendToBoard(board: CanvasNode, items: ImageInput[]) {
  const current = boardItems(board).slice(0, MAX_MOODBOARD_IMAGES);
  const existing = new Set(current.map((r) => r.image));
  const overflow: ImageInput[] = [];
  const start = current.length;
  for (const item of items) {
    if (existing.has(item.image)) continue;
    existing.add(item.image);
    const normalized = normalizeBoardItem(item);
    if (current.length >= MAX_MOODBOARD_IMAGES) overflow.push(normalized);
    else current.push(normalized);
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
export function referencePlan(upstream: CanvasNode[], preferredDirectionLabel?: string) {
  const styles = upstream.filter((n) => n.kind === "style");
  const candidates: ImageInput[] = upstream.flatMap((n) => {
    if (n.kind === "asset" && n.image) return [{ ...n, image: n.image }];
    if ((n.kind === "edit" || n.kind === "mix") && (n.artwork?.image || n.image)) {
      return [
        {
          ...n,
          image: (n.artwork?.image || n.image)!,
          role: "作为主图",
          dimensions: [],
        },
      ];
    }
    if (n.kind === "generate") {
      const picked = pickUpstreamDirection(n, preferredDirectionLabel);
      if (picked?.artwork?.image) {
        return [
          {
            ...n,
            name: `${n.name || `探索 #${n.id}`} · ${picked.label}`,
            image: picked.artwork.image,
            role: "作为主图",
            dimensions: [],
          },
        ];
      }
    }
    return [];
  });
  for (const style of styles) candidates.push(...boardItems(style));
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
  const styleOnlyRefs = refs.filter((r) => r !== main);
  const color =
    styleOnlyRefs.find((r) => uses(r, "palette") && r.analyzedColors?.length) ??
    refs.find((r) => uses(r, "palette") && r.analyzedColors?.length);
  const composition =
    styleOnlyRefs.find((r) => uses(r, "composition") && r.analyzedLayouts?.length) ??
    refs.find((r) => uses(r, "composition") && r.analyzedLayouts?.length);
  const moods = (styleOnlyRefs.length ? styleOnlyRefs : refs)
    .filter((r) => uses(r, "mood"))
    .flatMap((r) => r.analyzedMoodTags || []);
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

export interface GeneRecipeSlot {
  dim: BorrowDimension | "subject";
  label: string;
  sourceName: string;
  sourceNodeId?: number;
  sourceKind: "asset" | "palette" | "style" | "edit" | "mix";
  conflictCount: number;
  colors?: string[];
}

function shortNodeName(name?: string, fallback = "参考图"): string {
  const clean = (name || fallback).replace(/\.[^.]+$/, "").trim();
  return clean.length > 10 ? `${clean.slice(0, 9)}…` : clean;
}

/**
 * Summarizes which upstream node contributes each visual gene (配色 / 构图 / 质感 / 情绪 / 主图)
 * strictly from the connected upstream list (WYSIWYG).
 */
export function buildGeneRecipe(upstream: CanvasNode[]): GeneRecipeSlot[] {
  const slots: GeneRecipeSlot[] = [];
  const paletteNode = upstream.find((n) => n.kind === "palette" && n.colors?.length);
  const assets = upstream.filter(
    (n) => n.kind === "asset" && Boolean(n.image) && n.role !== "Logo",
  );
  const editNode = upstream.find((n) => (n.kind === "edit" || n.kind === "mix") && Boolean(n.artwork?.image || n.image));
  const styles = upstream.filter((n) => n.kind === "style" && n.images?.length);

  // Build unified candidate list preserving node attribution
  type Candidate = {
    nodeId: number;
    kind: "asset" | "style" | "edit" | "mix";
    name: string;
    role?: string;
    dimensions: BorrowDimension[];
    colors?: string[];
  };
  const candidates: Candidate[] = assets.map((n) => ({
    nodeId: n.id,
    kind: "asset",
    name: shortNodeName(n.name, "参考图"),
    role: n.role,
    dimensions: n.dimensions ?? defaultDimensions,
    colors: n.analyzedColors,
  }));
  if (editNode) {
    const editName = editNode.editLink?.label
      ? `编辑 · ${editNode.editLink.label}`
      : `${editNode.kind === "mix" ? "混搭" : "编辑"} #${editNode.id}`;
    candidates.push({
      nodeId: editNode.id,
      kind: editNode.kind === "mix" ? "mix" : "edit",
      name: editName,
      role: "作为主图",
      dimensions: [],
    });
  }
  const seenImgs = new Set(assets.map((a) => a.image));
  for (const styleNode of styles) {
    const items = boardItems(styleNode);
    for (const item of items) {
      if (seenImgs.has(item.image)) continue;
      seenImgs.add(item.image);
      candidates.push({
        nodeId: styleNode.id,
        kind: "style",
        name: shortNodeName(item.name || styleNode.name, "参考"),
        role: item.role,
        dimensions: item.dimensions ?? defaultDimensions,
        colors: item.analyzedColors,
      });
    }
  }

  // 1. Subject / main image slot if explicitly assigned
  const subject =
    candidates.find((c) => c.role === "已有原稿") ??
    candidates.find((c) => c.role === "作为主图");
  if (subject) {
    slots.push({
      dim: "subject",
      label: subject.role === "已有原稿" ? "原稿" : "主图",
      sourceName: subject.name,
      sourceNodeId: subject.nodeId,
      sourceKind: subject.kind,
      conflictCount: 0,
    });
  }

  // Match referencePlan: a dedicated reference takes priority over the subject.
  const borrowers = subject ? [...candidates.filter((c) => c !== subject), subject] : candidates;
  // 2. Palette slot (explicit palette node takes precedence over asset palette)
  if (paletteNode) {
    slots.push({
      dim: "palette",
      label: BORROW_DIMENSION_META.palette.short,
      sourceName: shortNodeName(paletteNode.name, "独立色板"),
      sourceNodeId: paletteNode.id,
      sourceKind: "palette",
      conflictCount: 0,
      colors: paletteNode.colors?.slice(0, 4),
    });
  } else {
    const palMatches = borrowers.filter((c) => c.dimensions.includes("palette"));
    if (palMatches.length > 0) {
      const first = palMatches[0]!;
      slots.push({
        dim: "palette",
        label: BORROW_DIMENSION_META.palette.short,
        sourceName: first.name,
        sourceNodeId: first.nodeId,
        sourceKind: first.kind,
        conflictCount: palMatches.length > 1 ? palMatches.length : 0,
        colors: first.colors?.slice(0, 4),
      });
    }
  }

  // 3. Remaining borrow dimensions: composition, texture, mood
  const restDims: BorrowDimension[] = ["composition", "texture", "mood"];
  for (const dim of restDims) {
    const matches = borrowers.filter((c) => c.dimensions.includes(dim));
    if (matches.length === 0) continue;
    const first = matches[0]!;
    slots.push({
      dim,
      label: BORROW_DIMENSION_META[dim].short,
      sourceName: first.name,
      sourceNodeId: first.nodeId,
      sourceKind: first.kind,
      conflictCount: matches.length > 1 ? matches.length : 0,
    });
  }

  return slots;
}

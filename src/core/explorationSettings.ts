import { reviewFacts } from "./briefFacts.ts";
import { variants, type LayoutVariant } from "../features/exploration/posterLayouts.ts";
import type { ArtworkSpec } from "./posterSvg.ts";
import type { CanvasNode, DirectionItem } from "./types.ts";
import { hexToHsv, hsvToHex } from "./paletteTools.ts";
import {
  applyLockedPaletteToArtwork,
  collectLockedHexes,
  enforceArtworkContrast,
  isHexLocked,
} from "./artworkQuality.ts";
import { similarPalette } from "./directions.ts";

const axes = {
  smart: "智能发散，改变视觉重心或阅读顺序",
  style: "探索风格，保留主体身份和必留信息",
  composition: "只改构图，保留主体、文字与配色",
  palette: "只改配色，保持构图、文字、图层位置和锁定色",
  texture: "只改材质，保持轮廓、标志与构图",
  concept: "探索创意概念，改变视觉隐喻，保留受众、目标和事实",
  breed: "双源视觉繁衍，按梯度权重在父母参考 A 与 B 之间连续插值配色并按权重切换构图与氛围",
};
const strengths = {
  faithful: "忠于参考，仅作小幅变化",
  balanced: "适度创新",
  bold: "大胆发散，扩大未锁定部分的差异",
};

export function withExplorationSettings(text: string, gen: CanvasNode) {
  return [
    text,
    gen.exploreDimension && axes[gen.exploreDimension],
    gen.divergence && strengths[gen.divergence],
    gen.avoid?.trim() && "避免出现：" + gen.avoid.trim(),
  ].filter(Boolean).join("\n");
}

export function directionLocks(brief?: CanvasNode, palette?: CanvasNode) {
  return {
    lockedFacts: brief?.lockedFacts,
    reviewFacts: reviewFacts(brief),
    lockedSnippets: brief?.lockedSnippets,
    lockColor: palette?.lockColor,
    lockedColors: palette?.lockedColors,
  };
}

function tint(base: ArtworkSpec, locks: DirectionItem["locks"], step: number) {
  const fixed = isHexLocked(collectLockedHexes(locks?.lockColor, locks?.lockedColors));
  const rotate = (hex: string) => {
    if (fixed(hex)) return hex;
    const { h, s, v } = hexToHsv(hex);
    const strength = Math.min(1, Math.abs(step) / 90);
    return hsvToHex(h + step, s + (100 - s) * 0.3 * strength, v + (v > 65 ? -1 : 1) * 9 * strength);
  };
  const bg = rotate(base.bg);
  const layerColors = Object.fromEntries(Object.entries(base.layerColors ?? {})
    .map(([key, hex]) => [key, rotate(hex)]));
  const { artwork, conflicts } = enforceArtworkContrast({
    ...base, bg, fg: rotate(base.fg), accent: rotate(base.accent), colors: base.colors.map(rotate), layerColors,
  }, fixed);
  return {
    artwork,
    warning: conflicts.length ? " · 锁定文字对比度不足，请检查配色" : "",
  };
}

const textures = ["dots", "linen", "lines", "mesh"] as const;
const types = ["display", "compact", "balanced"] as const;
const metaphors = ["轨道", "潮汐", "棱镜", "年轮"];
const layouts: ArtworkSpec["layout"][] = ["hero", "ticket", "split", "grid"];

// Keep manual palette locks and explicit color instructions intact after variation and retry.
export function applyPosterThemes(gen: CanvasNode, dir: DirectionItem, index: number): DirectionItem {
  const themes = dir.locks?.posterThemes;
  if (!themes?.length || dir.error || dir.artwork.mode === "visual") return dir;
  const preserve = gen.exploreDimension === "composition" || gen.exploreDimension === "texture";
  if (preserve && gen.branchBase) return dir;
  const theme = themes[preserve ? 0 : (index + (dir.version ?? 1) - 1) % themes.length]!;
  const checked = applyLockedPaletteToArtwork(
    { ...dir.artwork, ...theme },
    { lockColor: dir.locks?.lockColor, lockedColors: dir.locks?.lockedColors },
  );
  return {
    ...dir,
    concept: gen.exploreDimension === "palette" ? "配色变体 · " + checked.bg : dir.concept,
    artwork: checked,
  };
}

// Constrain the rendered artwork, including model proposals, at the last step.
// For a fresh run the first proposal supplies the shared composition and text.
export function constrainDirection(
  gen: CanvasNode, candidate: DirectionItem, base: DirectionItem, index: number,
  local: boolean,
): DirectionItem {
  const axis = gen.exploreDimension ?? "smart";
  const level = gen.divergence ?? "balanced";
  const slot = index + 4 * ((candidate.version ?? 1) - 1);
  const art = base.artwork;
  const branch = !!gen.branchBase;
  if (candidate.error || art.mode === "visual") return candidate;
  const offset = level === "faithful" ? 12 : level === "bold" ? 128 : 48;
  const step = (slot % 2 ? -1 : 1) * (offset + Math.floor(slot / 2) * (level === "faithful" ? 3 : 17));
  const variant = (artwork: ArtworkSpec, concept: string, rationale: string) =>
    ({ ...candidate, concept, rationale, artwork });
  if (axis === "palette") {
    const { artwork, warning } = tint(art, candidate.locks, step);
    const unchanged = artwork.bg === art.bg && artwork.accent === art.accent &&
      artwork.fg === art.fg && JSON.stringify(artwork.layerColors) === JSON.stringify(art.layerColors ?? {});
    const hint = unchanged ? " · 可见颜色已锁定" :
      similarPalette(art, artwork) ? " · 底色和强调色与原版接近" : "";
    return variant(artwork, "配色变体 · " + artwork.bg,
      "仅色彩变化（配色变体），保留构图、文案和图片，仅调整未锁定颜色" + warning + hint);
  }
  const order = layouts.filter((key) => key !== art.layout);
  if (level === "bold") order.reverse();
  const layout = branch ? [...order, art.layout][(index + (candidate.version ?? 1) - 1) % 4]! : candidate.artwork.layout;
  if (axis === "composition")
    return variant({ ...art, layout }, "构图 · " +
      ({ hero: "大图沉浸", ticket: "票面分区", split: "杂志分栏", grid: "模块网格" })[layout],
      "调整构图，保留文案、图片和色板");
  if (axis === "texture") {
    const i = (index + (candidate.version ?? 1) - 1 + (level === "bold" ? 2 : level === "faithful" ? 1 : 0)) % 4;
    return variant({ ...art, texture: textures[i] }, ["网点", "织纹", "斜纹", "菱格"][i]!, "叠加本机纹理，保留构图和内容");
  }
  if (axis === "breed") return candidate;
  if (axis === "smart" && level === "balanced" && !branch) return candidate;
  const start = branch ? { ...art, layout } : candidate.artwork;
  const { artwork, warning } = tint(start, candidate.locks, step);
  if (axis === "style") {
    artwork.typography = gen.typography || types[slot % types.length];
    return variant(artwork, ["醒目", "紧凑", "均衡"][slot % 3]!, "调整字形层次和色调" + warning);
  }
  if (axis === "concept" && local) {
    const name = metaphors[(index + (candidate.version ?? 1) - 1) % 4]!;
    return variant({ ...artwork, idea: name }, name + " · 视觉隐喻", "以版式与色调模拟概念，未生成新图" + warning);
  }
  if (branch) return variant(artwork, base.concept + " · " + candidate.label, "调整构图与色调，沿用父稿文案" + warning);
  return { ...candidate, artwork, rationale: candidate.rationale + warning };
}

// Reserve sibling positions before retrying a slot. An unchanged family may use
// up to four distinct arrangements without rewriting another direction.
export function assignLayoutVariants(gen: CanvasNode, items: DirectionItem[], retry?: number) {
  if (gen.exploreDimension === "palette" || gen.exploreDimension === "texture") return items;
  const used = new Map<ArtworkSpec["layout"], Set<LayoutVariant>>();
  function reserve(art: ArtworkSpec) {
    const keys = used.get(art.layout) ?? new Set<LayoutVariant>();
    keys.add(art.layoutVariant ?? "classic");
    used.set(art.layout, keys);
  }
  const frozen = (item: DirectionItem, i: number) =>
    item.error || item.artwork.mode === "visual" || (retry !== undefined && i !== retry);
  items.forEach((item, i) => { if (frozen(item, i)) reserve(item.artwork); });
  return items.map((item, i) => {
    if (frozen(item, i)) return item;
    const art = item.artwork;
    const taken = used.get(art.layout);
    const previous = gen.directions?.[i]?.artwork ?? gen.branchBase?.artwork;
    const offset = (i + (item.version ?? 1) - 1) % variants.length;
    const ordered = [...variants.slice(offset), ...variants.slice(0, offset)];
    const available = ordered.filter((key) => !taken?.has(key));
    const layoutVariant = available.find((key) =>
      previous?.layout !== art.layout || (previous.layoutVariant ?? "classic") !== key,
    ) ?? available[0] ?? ordered[0]!;
    const artwork = { ...art, layoutVariant };
    reserve(artwork);
    return { ...item, artwork };
  });
}

/**
 * Converts a 0-based direction index into a unique spreadsheet-style label:
 * 0 -> "A", 1 -> "B", ..., 25 -> "Z", 26 -> "AA", 27 -> "AB", ...
 */
export function directionLabel(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let out = "";
  while (true) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
    if (n < 0) break;
  }
  return out;
}

/**
 * Repairs legacy or corrupted generate nodes whose directions contain duplicate
 * or missing labels (e.g. A, B, C, D, A, A -> A, B, C, D, E, F).
 * Returns the original `nodes` array reference when no repairs are needed.
 */
export function normalizeDirectionLabels(nodes: CanvasNode[]): CanvasNode[] {
  let changed = false;
  const next = nodes.map((n) => {
    if (n.kind !== "generate" || !n.directions?.length) return n;
    const seen = new Set<string>();
    let needsFix = false;
    for (const dir of n.directions) {
      if (!dir.label || seen.has(dir.label)) {
        needsFix = true;
        break;
      }
      seen.add(dir.label);
    }
    if (!needsFix) return n;
    changed = true;
    return {
      ...n,
      directions: n.directions.map((dir, i) => ({
        ...dir,
        label: directionLabel(i),
      })),
    };
  });
  return changed ? next : nodes;
}

export function branchVariants(gen: CanvasNode, retry?: number): DirectionItem[] {
  const base = gen.branchBase!;
  const count = Math.max(1, Math.min(100, gen.directionCount || gen.directions?.length || 2));
  const items = Array.from({ length: count }, (_, index) => {
    const prev = gen.directions?.[index];
    if (retry !== undefined && retry !== index && prev) return prev;
    const version = prev ? (prev.version ?? 1) + 1 : 1;
    const dir = constrainDirection(gen, {
      ...base, error: undefined, id: ["branch", gen.id, index, version, Date.now()].join("-"),
      label: directionLabel(index), version,
    }, base, index, true);
    return applyPosterThemes(gen, dir, index);
  });
  return assignLayoutVariants(gen, items, retry);
}

export function sourceStatus(node: CanvasNode, parent?: CanvasNode) {
  const ref = node.sourceRef;
  if (!ref) return "";
  const title = ref.label ? "来源 " + ref.label + " v" + (ref.version ?? 1) : "来源快照";
  if (ref.detached || !parent || parent.kind !== ref.kind) return title + " · 来源已删除";
  const changed = ref.directionId
    ? !parent.directions?.some((d) => d.id === ref.directionId && (d.version ?? 1) === (ref.version ?? 1))
    : ref.colors && ref.colors.join() !== parent.colors?.join();
  return title + (changed ? " · 来源已更新" : "");
}

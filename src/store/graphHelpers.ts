import { resolvedBriefLocks } from "@core/briefFacts.ts";
import { buildDnaDimensionDirective, dnaFontPersonality, scopedDna } from "@core/designDeconstruct.ts";
import { DNA_DIMENSION_META, DNA_DIMENSION_ORDER } from "@core/types.ts";
import type { MatrixFixedBase } from "@core/variationMatrix.ts";
import { MUTATION_WIDTH, mutationAsset } from "@core/mutation.ts";
import { defaultDimensions } from "@core/references.ts";
import { materialAsset } from "@core/material.ts";
import { contentNodes } from "./positions.ts";
import { indexNodes, indexEdges, selectNodes, selectEdges } from "./graphIndex.ts";
import { computeAssetCardWidth } from "../core/assetTransforms.ts";
import { resolvePacketMode } from "@core/briefPacket.ts";
import { pickUpstreamDirection } from "@core/imageTask.ts";
import { computeCollisionFreePositions } from "../features/exploration/placement.ts";
import type { ArtworkSpec, ExploreMode } from "@core/posterSvg.ts";
import type { BorrowDimension, CanvasEdge, CanvasNode, DnaDimension } from "@core/types.ts";

function mapDnaToBorrowDimension(dim: Exclude<DnaDimension, "typography">): BorrowDimension {
  switch (dim) {
    case "palette":
      return "palette";
    case "composition":
      return "composition";
    case "lighting":
    case "material":
      return "texture";
    case "mood":
      return "mood";
  }
}

/**
 * 仅收集直接输入和参考组中的素材。历史来源、间接需求和取样图不参与生成。
 */
export function collectUpstreamNodes(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  targetId: number,
  indexed?: { nodes: ReturnType<typeof indexNodes>; edges: ReturnType<typeof indexEdges> },
): CanvasNode[] {
  const { byId, members } = indexed?.nodes ?? indexNodes(nodes);
  const { incoming } = indexed?.edges ?? indexEdges(edges);
  const visited = new Set<number>([targetId]);
  const boards: CanvasNode[] = [];
  const result: CanvasNode[] = [];
  // Track direct typed DNA edges into targetId so single-dimension wires (e.g. ● 配色 / ● 光影)
  // strictly narrow the upstream asset to that dimension and never hijack the primary subject slot.
  const directIncoming = incoming.get(targetId) ?? [];
  const directTypedDims = new Map<number, DnaDimension[]>();
  const fullInputs = new Map<number, CanvasEdge>();
  for (const edge of directIncoming) {
    if (edge.dimension) {
      const list = directTypedDims.get(edge.from) ?? [];
      list.push(edge.dimension);
      directTypedDims.set(edge.from, list);
    } else {
      fullInputs.set(edge.from, edge);
    }
  }

  function append(src: CanvasNode, dims?: DnaDimension[], viaBoard = false) {
    if (visited.has(src.id) || src.disabled) return;
    visited.add(src.id);
    const reference = viaBoard && src.kind === "edit"
      ? { ...src, kind: "asset" as const, image: src.artwork?.image ?? src.image,
          analyzedColors: src.artwork?.colors, analyzedLock: src.artwork?.accent }
      : src;
    const base: CanvasNode = viaBoard
      ? { ...reference, role: "只作参考", dimensions: reference.dimensions ?? [...defaultDimensions] }
      : reference;
    if (!dims?.length) {
      // An analysed reference must still respect the user's per-image switches.
      if (base.kind === "style" && base.images?.length && base.imageSettings?.[0]?.dimensions &&
          !base.imageSettings[0].dimensions.includes("mood")) {
        result.push({ ...base, tags: undefined, analyzedMoodTags: undefined });
        return;
      }
      result.push(base.kind === "mutation" ? mutationAsset(base) : materialAsset(base));
      return;
    }
    // Limit both metadata and media, including nested board images.
    const dimensions = [...new Set(dims.filter((d) => d !== "typography").map(mapDnaToBorrowDimension))];
    const palette = dims.includes("palette");
    const composition = dims.includes("composition");
    const mood = dims.includes("mood");
    const settings = base.imageSettings?.[0];
    const scoped = {
      dimensions,
      analyzedColors: palette ? settings?.analyzedColors ?? base.analyzedColors ?? base.colors : undefined,
      analyzedLock: palette ? settings?.analyzedLock ?? base.analyzedLock ?? base.lockColor : undefined,
      analyzedPaletteName: palette ? settings?.analyzedPaletteName ?? base.analyzedPaletteName : undefined,
      analyzedLayouts: composition ? settings?.analyzedLayouts ?? base.analyzedLayouts : undefined,
      analyzedRatio: composition ? settings?.analyzedRatio ?? base.analyzedRatio : undefined,
      analyzedMoodTags: mood ? settings?.analyzedMoodTags ?? base.analyzedMoodTags ?? base.tags : undefined,
    };
    result.push({
      ...base, ...scoped,
      role: "只作参考",
      image: base.kind !== "dna" && dimensions.length ? base.image : undefined,
      colors: palette ? base.colors : undefined,
      lockColor: palette ? base.lockColor : undefined,
      tags: mood ? base.tags : undefined,
      dnaActiveDims: base.kind === "dna" && base.dnaActiveDims
        ? dims.filter((dim) => base.dnaActiveDims!.includes(dim)) : dims,
      decomposition: base.kind === "dna" && base.decomposition ? scopedDna(base.decomposition, dims) : undefined,
      dnaOverrides: undefined,
      dnaAnalysis: undefined,
      styleDna: undefined,
      imageSettings: base.kind === "style" ? [{ ...settings, ...scoped }] : undefined,
    });
  }
  const dimensionsFor = (id: number) => fullInputs.has(id) ? undefined : directTypedDims.get(id);
  // Explicit connections take priority over membership, regardless of wire order.
  for (const { from } of directIncoming) {
    const src = byId.get(from);
    if (!src || src.disabled || visited.has(from)) continue;
    const imageRole = fullInputs.get(from)?.imageRole;
    const override = imageRole && src.kind === "asset" && src.role !== "Logo";
    append(override ? {
      ...src,
      role: imageRole === "main" ? "作为主图" : "只作参考",
      referenceOnly: imageRole === "reference",
      dimensions: src.dimensions ?? [...defaultDimensions],
    } : src, dimensionsFor(from));
    if (src.kind === "style") boards.push(src);
  }
  for (const board of boards) {
    const dims = dimensionsFor(board.id);
    for (const member of members.get(board.id) ?? []) {
      if (member.kind === "asset" || member.kind === "edit") append(member, dims, true);
    }
    for (const { from } of incoming.get(board.id) ?? []) {
      const src = byId.get(from);
      if (src?.kind === "asset" || src?.kind === "edit") append(src, dims, true);
    }
  }
  return result;
}

// Per-card selector. Repeated pan, hover and toast updates leave the graph intact.
export function createInputSelector(targetId: number) {
  let previous: { nodes: CanvasNode[]; edges: CanvasEdge[]; inputs: CanvasNode[] } | undefined;
  return ({ nodes, edges }: { nodes: CanvasNode[]; edges: CanvasEdge[] }) => {
    nodes = contentNodes(nodes);
    if (previous && nodes === previous.nodes && edges === previous.edges) return previous.inputs;
    const inputs = collectUpstreamNodes(nodes, edges, targetId, {
      nodes: selectNodes(nodes), edges: selectEdges(edges),
    });
    previous = { nodes, edges, inputs };
    return inputs;
  };
}

export function inputConflict(
  upstream: CanvasNode[],
  preferredDirectionLabel?: string,
  allowMultiplePrimary = false,
) {
  if (upstream.some((n) => n.kind === "mutation")) return "请先在灵感突变节点采用一个有效方向";
  if (upstream.some((n) => n.kind === "material"))
    return "请先在上游材质转换节点应用最新效果";
  if (upstream.some((n) => n.kind === "mix" && !n.artwork?.image))
    return "混搭尚无可用底图，请先融合生成图片";
  const emptyGen = upstream.find((n) => n.kind === "generate" && !n.directions?.length);
  if (emptyGen) return "上游探索节点还没有生成结果，请先运行上游探索";
  if (upstream.some((n) => (n.kind === "edit" || n.kind === "mix" || n.kind === "generate" || n.kind === "asset") &&
      (n.stale || n.status === "stale" || n.status === "error" || n.status === "running")))
    return "上游预览已过期或尚未就绪，请先更新上游或保存独立稿";
  if (upstream.some((n) => n.kind === "generate" &&
      (pickUpstreamDirection(n, preferredDirectionLabel)?.error ||
       (preferredDirectionLabel && !n.directions?.some((d) => d.label === preferredDirectionLabel)))))
    return "上游方向不可用，请重新选择方向";
  if (upstream.some((n) => n.kind === "generate" && !pickUpstreamDirection(n, preferredDirectionLabel)?.artwork?.image))
    return "所选上游方向没有可用底图，请选择带图方向，或从该方向创建分支";
  if (allowMultiplePrimary && !upstream.some((n) => n.kind === "model3d" && n.image)) return undefined;
  const targets = primaryInputs(upstream, preferredDirectionLabel);
  if (targets.length > 1)
    return "有多个主图或原稿，请在探索输入中将其他图片设为参考，或断开多余的主图连线";
  return undefined;
}

export function primaryInputs(upstream: CanvasNode[], preferredDirectionLabel?: string) {
  return upstream.filter(
    (n) =>
      (n.kind === "asset" && n.image && (n.role === "已有原稿" || n.role === "作为主图")) ||
      (n.kind === "model3d" && !!n.image) ||
      ((n.kind === "edit" || n.kind === "mix") && Boolean(n.artwork?.image || n.image)) ||
      (n.kind === "generate" && Boolean(pickUpstreamDirection(n, preferredDirectionLabel)?.artwork?.image)),
  );
}

/** Preview, cloud scheduling and adoption must sign exactly the same artwork and copy. */
export function buildMatrixFixedBase(gen: CanvasNode, upstream: CanvasNode[]) {
  const primary = primaryInputs(upstream, gen.upstreamDirectionLabel)[0];
  const mainAsset = primary?.kind === "asset" ? primary : undefined;
  const artwork = primary?.kind === "generate"
    ? pickUpstreamDirection(primary, gen.upstreamDirectionLabel)?.artwork
    : primary?.artwork ?? upstream.find((n) => n.kind === "edit")?.artwork;
  const brief = upstream.find((n) => n.kind === "brief");
  const locks = resolvedBriefLocks(brief);
  const poster = gen.matrix?.template === "poster_layout";
  const axes = [gen.matrix?.rowAxis.kind, gen.matrix?.colAxis.kind];
  const cards = upstream.filter((n) => n.kind === "dna" && !n.disabled && n.decomposition);
  const directives: string[] = [];
  const ignored: string[] = [];
  let fontPersonality = artwork?.fontPersonality;
  for (const dim of DNA_DIMENSION_ORDER) {
    const sources = cards.filter((n) => !n.dnaActiveDims || n.dnaActiveDims.includes(dim));
    const card = sources.find((n) => n.dimensions) ?? sources.at(-1);
    if (!card?.decomposition) continue;
    const text = buildDnaDimensionDirective(card.decomposition, dim);
    if (!text) continue;
    if (poster && dim === "typography") {
      fontPersonality = dnaFontPersonality(card.decomposition) ?? fontPersonality;
    } else if (poster || dim === "typography" ||
        ((dim === "palette" || dim === "lighting") && axes.includes(dim))) {
      ignored.push(DNA_DIMENSION_META[dim].label);
    } else {
      directives.push(text);
    }
  }
  const fixedBase: MatrixFixedBase = {
    mode: poster ? "poster" : "visual",
    dnaInstruction: directives.join("\n") || undefined,
    fontPersonality: poster ? fontPersonality : undefined,
    ratio: gen.ratio || artwork?.ratio || (poster ? "3:4" : "1:1"),
    baseImage: primary?.kind === "asset" ? primary.image : artwork?.image || primary?.image,
    productName: primary?.name,
    productProtectionMode: mainAsset?.productProtectionMode,
    productMaskVersion: mainAsset?.productMaskVersion,
    title: locks?.title || brief?.title || artwork?.title,
    sub: locks?.sub || brief?.text || artwork?.sub,
    badge: locks?.badge || artwork?.badge,
    cta: locks?.cta || artwork?.cta,
  };
  const dnaNotice = ignored.length
    ? `当前矩阵未使用风格拆解的「${ignored.join("、")}」。矩阵行列优先，海报预览仅借用字体，商品场景不加字。`
    : undefined;
  return { fixedBase, mainAsset, dnaNotice };
}

export function isIconColorRepairIntent(brief?: CanvasNode, gen?: CanvasNode): boolean {
  const combined = `${brief?.title || ""} ${brief?.text || ""} ${gen?.note || ""}`.toLowerCase();
  const mentionsIconOrColor = /图标|icon|logo|颜色|配色|改色|调色|色彩|偏色|发灰/.test(combined);
  const mentionsBgOnly = /只改背景|换背景色|背景颜色/.test(combined);
  return mentionsIconOrColor && !mentionsBgOnly;
}

export function inferExploreMode(brief?: CanvasNode, gen?: CanvasNode): ExploreMode {
  return resolvePacketMode(brief, gen);
}

export function sourceImage(upstream: CanvasNode[], preferredDirectionLabel?: string) {
  const assets = upstream.filter((n) => n.kind === "asset" && n.image);
  const model3d = upstream.find((n) => n.kind === "model3d" && n.image);
  const edit = upstream.find((n) => (n.kind === "edit" || n.kind === "mix") && (n.artwork?.image || n.image));
  const upstreamGen = upstream.find((n) => n.kind === "generate" && n.directions?.length);
  const genImg = upstreamGen
    ? pickUpstreamDirection(upstreamGen, preferredDirectionLabel)?.artwork?.image
    : undefined;
  // When a user drops an image onto the canvas and wires it straight into Explore,
  // its default role is "只作参考" with no explicit borrow-only dimensions.
  // Treat such directly connected assets as the source image instead of dropping them.
  const directAssetFallback = assets.find(
    (n) => n.role !== "Logo" && !n.referenceOnly && !(n.role === "只作参考" && n.dimensions?.length),
  )?.image;
  return (
    assets.find((n) => n.role === "已有原稿")?.image ??
    assets.find((n) => n.role === "作为主图")?.image ??
    model3d?.image ??
    edit?.artwork?.image ??
    edit?.image ??
    genImg ??
    directAssetFallback
  );
}

// Explicit actions and selections take precedence. Ambiguous targets require selection.
export function chooseNode(
  state: { nodes: CanvasNode[]; selectedIds: number[] },
  eligible: (node: CanvasNode) => boolean,
  id?: number,
) {
  const ids = id === undefined ? state.selectedIds : [id];
  const candidates = state.nodes.filter((n) => (!ids.length || ids.includes(n.id)) && eligible(n));
  return candidates.length === 1 ? candidates[0] : undefined;
}

// Rendered on-canvas card width matching NodeFrame / GenerateNode overrides.
export function estimatedWidth(
  n: Pick<CanvasNode, "kind" | "width" | "analyzedSize" | "directions" | "collapsed">,
): number {
  const base = Math.max(220, Math.round(n.width || 320));
  if (n.kind === "brief") return 320;
  if (n.kind === "palette") return Math.max(base, 428);
  if (n.kind === "asset") return computeAssetCardWidth(n.analyzedSize, n.width);
  if (n.kind === "mutation") return MUTATION_WIDTH;
  if (n.kind === "material") return 380;
  if (n.kind === "mockup") return Math.max(base, 480);
  if (n.kind === "style") return n.collapsed ? Math.max(base, 360) : Math.max(base, 380);
  if (n.kind === "generate") {
    const dirs = n.directions ?? [];
    if (dirs.length > 0) {
      const hasWide = dirs.some((d) => d.artwork?.ratio === "16:9" || d.artwork?.ratio === "4:3");
      if (dirs.length >= 4) return Math.max(base, hasWide ? 920 : 820);
      if (hasWide) return Math.max(base, 780);
    }
    return Math.max(base, 660);
  }
  return base;
}

// Rough on-canvas height. Image cards grow with their ratio; text cards stay compact.
export function estimatedHeight(
  n: Pick<
    CanvasNode,
    "kind" | "height" | "artwork" | "analyzedRatio" | "analyzedSize" | "width" | "directions" | "collapsed"
  >,
) {
  if (n.kind === "generate") {
    const dirs = n.directions ?? [];
    if (dirs.length > 0) {
      const hasPortrait = dirs.some(
        (d) => d.artwork?.ratio === "9:16" || d.artwork?.ratio === "3:4" || d.artwork?.ratio === "4:5",
      );
      return hasPortrait ? 740 : 660;
    }
    return 540;
  }
  if (n.kind === "mutation") return 540;
  if (n.kind === "material") return 510;
  if (n.kind === "mockup") return 480;
  if (n.kind === "mix") {
    const w = estimatedWidth(n);
    const ratio = n.artwork?.ratio || "";
    const [rw, rh] = ratio.split(":").map(Number);
    const media = rw && rh ? Math.round((w * rh) / rw) : 340;
    return Math.max(540, media + 220);
  }
  if (n.kind === "model3d") return 420;
  if (n.kind === "style") {
    if (n.collapsed) return 260;
    if (n.height) return Math.max(n.height, 260);
    return 320;
  }
  if (n.kind === "brief") return 340;
  if (n.kind === "palette") return 340;
  const w = estimatedWidth(n);
  let media = 0;
  if (n.analyzedSize && n.analyzedSize[0] > 0 && n.analyzedSize[1] > 0) {
    media = Math.round((w * n.analyzedSize[1]) / n.analyzedSize[0]);
  } else {
    const ratio = n.artwork?.ratio || n.analyzedRatio || (n.kind === "asset" ? "1:1" : "");
    const [rw, rh] = ratio.split(":").map(Number);
    media = rw && rh ? Math.round((w * rh) / rw) : 0;
  }
  return Math.max(n.kind === "edit" || n.kind === "asset" ? 340 : 300, media + 160);
}

// Use the same rectangle search as the original branch engine, with card heights
// estimated from the rendered media ratio until React Flow measures the new node.
export function editPosition(nodes: CanvasNode[], anchor: CanvasNode, artwork: ArtworkSpec) {
  const rect = (node: CanvasNode) => ({
    x: node.x, y: node.y, width: node.width, height: estimatedHeight(node),
  });
  const width = 280;
  const height = estimatedHeight({ kind: "edit", width, artwork });
  const [position] = computeCollisionFreePositions(rect(anchor), nodes.map(rect), 1, [{ width, height }]);
  return { ...position!, width };
}

// First free spot below (x, y) that does not cover an existing card.
export function freeSlot(nodes: CanvasNode[], x: number, y: number, width: number, height = 360) {
  const gap = 32;
  let top = y;
  for (let pass = 0; pass < 50; pass++) {
    const hit = nodes.find(
      (n) =>
        x < n.x + n.width + gap &&
        n.x < x + width + gap &&
        top < n.y + estimatedHeight(n) + gap &&
        n.y < top + height + gap,
    );
    if (!hit) return top;
    top = hit.y + estimatedHeight(hit) + gap;
  }
  return top;
}

/**
 * Finds a clean spawn position strictly inside the user's currently visible screen viewport.
 * Searches outward from the viewport center to avoid covering existing nodes; if the viewport
 * is densely packed, falls back to a gently cascaded position clamped inside the visible area.
 */
export function findVisibleViewportSlot(
  nodes: CanvasNode[],
  pan: [number, number],
  scale: number,
  viewportW: number,
  viewportH: number,
  width: number,
  height = 300,
): { x: number; y: number } {
  const safeScale = Math.max(0.15, scale || 1);
  const marginLeft = 88;
  const marginRight = 36;
  const marginTop = 72;
  const marginBottom = 112;

  const visLeft = (marginLeft - pan[0]) / safeScale;
  const visTop = (marginTop - pan[1]) / safeScale;
  const visRight = (Math.max(marginLeft + 240, viewportW - marginRight) - pan[0]) / safeScale;
  const visBottom = (Math.max(marginTop + 200, viewportH - marginBottom) - pan[1]) / safeScale;

  const minX = visLeft;
  const maxX = Math.max(visLeft, visRight - width);
  const minY = visTop;
  const maxY = Math.max(visTop, visBottom - height);

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const cx = clamp((visLeft + visRight - width) / 2, minX, maxX);
  const cy = clamp((visTop + visBottom - height) / 2, minY, maxY);

  const freeNodes = nodes.filter((n) => n.groupId == null);
  const gap = 28;
  const collides = (x: number, y: number) =>
    freeNodes.some(
      (n) =>
        x < n.x + n.width + gap &&
        n.x < x + width + gap &&
        y < n.y + estimatedHeight(n) + gap &&
        n.y < y + height + gap,
    );

  // Spiral search inside visible bounds starting from viewport center
  const stepX = Math.max(48, Math.round(width * 0.35));
  const stepY = Math.max(44, Math.round(height * 0.3));
  const maxRing = 6;
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (ring > 0 && Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        const candX = Math.round(cx + dx * stepX);
        const candY = Math.round(cy + dy * stepY);
        if (candX < minX || candX > maxX || candY < minY || candY > maxY) continue;
        if (!collides(candX, candY)) {
          return { x: candX, y: candY };
        }
      }
    }
  }

  // Viewport is densely packed (e.g. right after auto-layout):
  // Never overlap existing cards—place cleanly adjacent to the occupied cluster.
  if (freeNodes.length > 0) {
    const minNodeX = Math.min(...freeNodes.map((n) => n.x));
    const minNodeY = Math.min(...freeNodes.map((n) => n.y));
    const maxNodeX = Math.max(...freeNodes.map((n) => n.x + n.width));
    const maxNodeY = Math.max(...freeNodes.map((n) => n.y + estimatedHeight(n)));
    const perimeterCandidates = [
      { x: Math.round(maxNodeX + gap + 24), y: Math.round(clamp(cy, minNodeY, maxNodeY)) },
      { x: Math.round(clamp(cx, minNodeX, maxNodeX)), y: Math.round(maxNodeY + gap + 24) },
      { x: Math.round(minNodeX), y: Math.round(maxNodeY + gap + 24) },
      { x: Math.round(maxNodeX + gap + 24), y: Math.round(minNodeY) },
    ];
    for (const cand of perimeterCandidates) {
      if (!collides(cand.x, cand.y)) return cand;
    }
    return {
      x: Math.round(minNodeX),
      y: Math.round(freeSlot(freeNodes, minNodeX, maxNodeY + gap + 24, width, height)),
    };
  }

  return { x: Math.round(cx), y: Math.round(cy) };
}

/**
 * Returns true if any edge of `node` falls outside the comfortable visible viewport area.
 */
export function isNodeOutsideViewport(
  node: Pick<CanvasNode, "kind" | "x" | "y" | "width" | "directions">,
  pan: [number, number],
  scale: number,
  viewportW: number,
  viewportH: number,
): boolean {
  const safeScale = Math.max(0.15, scale || 1);
  const h = estimatedHeight(node);
  const left = node.x * safeScale + pan[0];
  const top = node.y * safeScale + pan[1];
  const right = (node.x + node.width) * safeScale + pan[0];
  const bottom = (node.y + h) * safeScale + pan[1];
  const marginLeft = viewportW >= 1024 ? 136 : 80;
  const marginRight = 32;
  const marginTop = 68;
  const clippedBottom = Math.max(0, bottom - (viewportH - (viewportW >= 1024 ? 96 : 32)));
  return (
    left < marginLeft ||
    right > viewportW - marginRight ||
    top < marginTop ||
    clippedBottom > h * 0.12
  );
}

/**
 * Computes a React Flow viewport `{ x, y, zoom }` that frames all visible nodes
 * strictly inside the safe area (clearing Topbar, LeftRail, right edge, and BottomDock).
 */
export function computeSafeFitViewport(
  nodes: Pick<CanvasNode, "id" | "kind" | "x" | "y" | "width" | "directions" | "groupId">[],
  viewportW: number,
  viewportH: number,
  measuredSizes?: Map<number, { width: number; height: number }>,
): { x: number; y: number; zoom: number } | null {
  const visible = nodes.filter((n) => n.groupId == null);
  if (!visible.length || viewportW <= 0 || viewportH <= 0) return null;

  const desktop = viewportW >= 1024;
  const insetLeft = desktop ? 154 : 88;
  const insetRight = 40;
  const insetTop = desktop ? 136 : 112;
  const insetBottom = desktop ? 136 : 172;
  const availW = Math.max(240, viewportW - insetLeft - insetRight);
  const availH = Math.max(200, viewportH - insetTop - insetBottom);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of visible) {
    const m = measuredSizes?.get(n.id);
    // Once measured, center the actual cards. Tall placeholder estimates
    // otherwise push the whole desktop graph toward the upper edge.
    const w = desktop && m ? m.width : Math.max(n.width, m?.width ?? 0);
    // Output nodes expand as soon as they are wired. Leave room for the
    // resulting preview and its controls above the bottom toolbar.
    const expandable = n.kind === "mutation" || n.kind === "material" || n.kind === "mockup" || n.kind === "mix";
    const h = desktop && m && !expandable ? m.height : Math.max(estimatedHeight(n), m?.height ?? 0);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + w);
    maxY = Math.max(maxY, n.y + h);
  }

  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const zoom = Math.min(0.95, Math.max(0.25, Math.min(availW / contentW, availH / contentH)));
  const x = Math.round(insetLeft + (availW - contentW * zoom) / 2 - minX * zoom);
  const y = Math.round(insetTop + (availH - contentH * zoom) / 2 - minY * zoom);
  return { x, y, zoom };
}

export function focusNodePatch(
  prev: { id: number; seq: number } | null | undefined,
  id: number,
) {
  return {
    selectedIds: [id],
    lastAddedNode: { id, seq: (prev?.seq ?? 0) + 1 },
  };
}

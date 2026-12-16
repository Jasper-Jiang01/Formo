import { getGroupMembers } from "./moodboard.ts";
import { explicitLayer, requestedColor, resolveTask, type TaskChoice } from "./imageTask.ts";
import type { LayerKey } from "./posterSvg.ts";
import type { AiConfig } from "./aiClient.ts";
import type { CanvasNode, DirectionItem } from "./types.ts";

export interface SelectedDirectionRef {
  nodeId: number;
  directionId: string;
}

export interface SelectedLayerRef {
  nodeId: number;
  directionId?: string;
  layer: LayerKey;
  fingerprint: string;
}

export type CommandScope =
  | { kind: "none" }
  | { kind: "brief"; nodeId: number; label: string }
  | { kind: "asset"; nodeId: number; label: string }
  | { kind: "assets"; nodeIds: number[]; label: string }
  | { kind: "style"; nodeId: number; label: string; isGrouped: boolean }
  | { kind: "palette"; nodeId: number; label: string }
  | { kind: "generate"; nodeId: number; label: string }
  | {
      kind: "direction";
      nodeId: number;
      directionId: string;
      dirIdx: number;
      label: string;
      concept: string;
      isEditNode?: boolean;
    }
  | {
      kind: "directions";
      nodeId: number;
      items: Array<{ nodeId: number; directionId: string; dirIdx: number; label: string }>;
      label: string;
    }
  | {
      kind: "layer";
      nodeId: number;
      directionId?: string;
      dirIdx?: number;
      layer: LayerKey;
      label: string;
      shortName: string;
      fingerprint: string;
      stale: boolean;
    };

export type CommandChipActionId =
  | "brief.organize"
  | "brief.checkLocks"
  | "asset.extractPalette"
  | "asset.multiSelectHint"
  | "assets.createMoodboard"
  | "assets.clear"
  | "style.pickImageColor"
  | "style.exploreGroup"
  | "style.ungroup"
  | "palette.branchTwo"
  | "palette.viewSource"
  | "generate.bold"
  | "generate.viewDirections"
  | "direction.continueExplore"
  | "direction.tryColor"
  | "direction.localEdit"
  | "direction.combine"
  | "directions.mixFirstTwo"
  | "directions.focusSecond"
  | "layer.coral"
  | "layer.exit"
  | "global.remetaphor"
  | "global.reviewBoard"
  | "global.saveTechnique";

export interface CommandChip {
  id: CommandChipActionId;
  label: string;
  icon:
    | "sparkles"
    | "lock"
    | "pipette"
    | "grid"
    | "x"
    | "pencil"
    | "ungroup"
    | "palette"
    | "image"
    | "gitBranch"
    | "layers";
}

export interface ScopePresentation {
  pillLabel: string | null;
  pillIcon:
    | "brief"
    | "image"
    | "multi"
    | "style"
    | "palette"
    | "explore"
    | "direction"
    | "layer"
    | "stale"
    | null;
  placeholder: string;
  variant: "default" | "layer" | "stale";
  chips: CommandChip[];
}

export interface AmbiguousScopePrompt {
  title: string;
  question: string;
  targetLayer: LayerKey;
  layerButtonLabel: string;
  wholeButtonLabel: string;
  nodeId: number;
  directionId?: string;
  dirIdx?: number;
  phrase: string;
}

export interface CostConfirmationSpec {
  title: string;
  description: string;
  credits?: number;
  confirmLabel: string;
  phrase: string;
  choice: TaskChoice;
}

const LAYER_SHORT_NAMES: Record<LayerKey, string> = {
  bg: "画布底色",
  title: "主标题",
  sub: "时间地点",
  badge: "角标",
  cta: "报名按钮",
};

export function layerShortLabel(layer: LayerKey, artworkCta?: string): string {
  if (layer === "cta") {
    const clean = artworkCta?.replace(/[→\s]+$/g, "").trim();
    if (clean && clean.length <= 6) return `${clean}按钮`;
    return "报名按钮";
  }
  return LAYER_SHORT_NAMES[layer];
}

function findDirectionEntry(
  nodes: CanvasNode[],
  nodeId: number,
  directionId?: string,
): { node: CanvasNode; dir?: DirectionItem; dirIdx?: number } | null {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  if (node.kind === "edit") {
    return node.artwork ? { node } : null;
  }
  if (node.kind === "generate" && directionId) {
    const idx = (node.directions || []).findIndex((d) => d.id === directionId);
    if (idx < 0) return null;
    return { node, dir: node.directions![idx], dirIdx: idx };
  }
  return null;
}

/**
 * Computes a deterministic fingerprint for a target layer on either a GenerateNode direction
 * or an EditNode artwork, so stale edits are blocked if the target mutated out-of-band.
 */
export function computeLayerFingerprint(
  nodes: CanvasNode[],
  nodeId: number,
  directionId: string | undefined,
  layer: LayerKey,
): string | null {
  const entry = findDirectionEntry(nodes, nodeId, directionId);
  if (!entry) return null;
  const art = entry.dir ? entry.dir.artwork : entry.node.artwork;
  if (!art) return null;
  if (art.mode === "visual" && layer !== "bg") return null;
  if (layer !== "bg" && !art[layer]) return null;
  const version = entry.dir ? (entry.dir.version ?? 1) : (entry.node.currentVersion ?? 0);
  const layerText = layer === "bg" ? "" : art[layer] || "";
  const layerColor = art.layerColors?.[layer] || "";
  return [
    entry.node.id,
    entry.dir?.id ?? "edit",
    `v${version}`,
    art.layout,
    art.bg,
    art.fg,
    art.accent,
    layer,
    layerText,
    layerColor,
  ].join("|");
}

export function isLayerSelectionStale(nodes: CanvasNode[], ref: SelectedLayerRef): boolean {
  const current = computeLayerFingerprint(nodes, ref.nodeId, ref.directionId, ref.layer);
  return current === null || current !== ref.fingerprint;
}

export function resolveCommandScope(state: {
  nodes: CanvasNode[];
  selectedIds: number[];
  selectedDirections: SelectedDirectionRef[];
  selectedLayer: SelectedLayerRef | null;
}): CommandScope {
  const { nodes, selectedIds, selectedDirections, selectedLayer } = state;

  if (selectedLayer) {
    const entry = findDirectionEntry(nodes, selectedLayer.nodeId, selectedLayer.directionId);
    const art = entry?.dir?.artwork ?? entry?.node.artwork;
    const shortName = layerShortLabel(selectedLayer.layer, art?.cta);
    const stale = isLayerSelectionStale(nodes, selectedLayer);
    return {
      kind: "layer",
      nodeId: selectedLayer.nodeId,
      directionId: selectedLayer.directionId,
      dirIdx: entry?.dirIdx,
      layer: selectedLayer.layer,
      label: `仅改 · ${shortName}`,
      shortName,
      fingerprint: selectedLayer.fingerprint,
      stale,
    };
  }

  // Deduplicate and verify selected directions still exist
  const validDirections = selectedDirections
    .map((ref) => {
      const entry = findDirectionEntry(nodes, ref.nodeId, ref.directionId);
      if (!entry?.dir || entry.dirIdx === undefined) return null;
      return {
        nodeId: ref.nodeId,
        directionId: entry.dir.id,
        dirIdx: entry.dirIdx,
        label: entry.dir.label,
        concept: entry.dir.concept,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (validDirections.length >= 2) {
    const labels = validDirections.map((d) => d.label);
    return {
      kind: "directions",
      nodeId: validDirections[0]!.nodeId,
      items: validDirections,
      label: `方向 ${labels.join(" + ")}`,
    };
  }

  if (validDirections.length === 1) {
    const d = validDirections[0]!;
    return {
      kind: "direction",
      nodeId: d.nodeId,
      directionId: d.directionId,
      dirIdx: d.dirIdx,
      label: `方向 ${d.label}`,
      concept: d.concept,
    };
  }

  const selectedNodes = selectedIds
    .map((id) => nodes.find((n) => n.id === id))
    .filter((n): n is CanvasNode => Boolean(n));

  if (selectedNodes.length >= 2) {
    const assetNodes = selectedNodes.filter((n) => n.kind === "asset");
    if (assetNodes.length === selectedNodes.length) {
      return {
        kind: "assets",
        nodeIds: assetNodes.map((n) => n.id),
        label: `${assetNodes.length} 张参考图`,
      };
    }
  }

  if (selectedNodes.length === 1) {
    const node = selectedNodes[0]!;
    if (node.kind === "brief") {
      return { kind: "brief", nodeId: node.id, label: "需求" };
    }
    if (node.kind === "asset") {
      return {
        kind: "asset",
        nodeId: node.id,
        label: node.name || "参考图",
      };
    }
    if (node.kind === "style") {
      const isGrouped = getGroupMembers(nodes, node.id).length > 0;
      return {
        kind: "style",
        nodeId: node.id,
        label: node.name || "情绪板",
        isGrouped,
      };
    }
    if (node.kind === "palette") {
      return {
        kind: "palette",
        nodeId: node.id,
        label: node.name || "配色",
      };
    }
    if (node.kind === "generate") {
      return {
        kind: "generate",
        nodeId: node.id,
        label: "创意探索",
      };
    }
    if (node.kind === "edit") {
      const concept = node.artwork?.title || node.reason || "独立稿";
      return {
        kind: "direction",
        nodeId: node.id,
        directionId: "edit",
        dirIdx: 0,
        label: node.origins ? "独立组合稿" : "独立稿",
        concept,
        isEditNode: true,
      };
    }
  }

  return { kind: "none" };
}

export function getScopePresentation(scope: CommandScope): ScopePresentation {
  switch (scope.kind) {
    case "none":
      return {
        pillLabel: null,
        pillIcon: null,
        placeholder: "输入你的想法，或告诉我想做什么…",
        variant: "default",
        chips: [
          { id: "global.remetaphor", label: "换个比喻再探索", icon: "sparkles" },
          { id: "global.reviewBoard", label: "导出评审对比长图", icon: "gitBranch" },
          { id: "global.saveTechnique", label: "存为技法卡", icon: "lock" },
        ],
      };

    case "brief":
      return {
        pillLabel: scope.label,
        pillIcon: "brief",
        placeholder: "想怎样整理这份需求？",
        variant: "default",
        chips: [
          { id: "brief.organize", label: "整理需求", icon: "sparkles" },
          { id: "brief.checkLocks", label: "核对必留项", icon: "lock" },
        ],
      };

    case "asset":
      return {
        pillLabel: scope.label,
        pillIcon: "image",
        placeholder: "想怎么处理这张图？",
        variant: "default",
        chips: [
          { id: "asset.extractPalette", label: "提取配色", icon: "pipette" },
          { id: "asset.multiSelectHint", label: "多选参考", icon: "grid" },
        ],
      };

    case "assets":
      return {
        pillLabel: scope.label,
        pillIcon: "multi",
        placeholder: "想如何使用这组参考？",
        variant: "default",
        chips: [
          { id: "assets.createMoodboard", label: "创建情绪板", icon: "grid" },
          { id: "assets.clear", label: "取消选择", icon: "x" },
        ],
      };

    case "style":
      return {
        pillLabel: scope.label,
        pillIcon: "style",
        placeholder: "想如何使用这张情绪板？",
        variant: "default",
        chips: [
          { id: "style.pickImageColor", label: "单图取色", icon: "pipette" },
          { id: "style.exploreGroup", label: "整组探索", icon: "sparkles" },
          ...(scope.isGrouped
            ? [{ id: "style.ungroup" as const, label: "解散", icon: "ungroup" as const }]
            : []),
        ],
      };

    case "palette":
      return {
        pillLabel: scope.label,
        pillIcon: "palette",
        placeholder: "想把这组颜色调成什么感觉？",
        variant: "default",
        chips: [
          { id: "palette.branchTwo", label: "保留主色，试两组", icon: "palette" },
          { id: "palette.viewSource", label: "查看原图", icon: "image" },
        ],
      };

    case "generate":
      return {
        pillLabel: scope.label,
        pillIcon: "explore",
        placeholder: "这轮探索想改什么？",
        variant: "default",
        chips: [
          { id: "generate.bold", label: "大胆发散", icon: "sparkles" },
          { id: "generate.viewDirections", label: "查看已有方向", icon: "grid" },
        ],
      };

    case "direction":
      return {
        pillLabel: scope.label,
        pillIcon: "direction",
        placeholder: "你希望保留什么，改变什么？",
        variant: "default",
        chips: [
          { id: "direction.continueExplore", label: "继续探索", icon: "sparkles" },
          { id: "direction.tryColor", label: "试新配色", icon: "palette" },
          { id: "direction.localEdit", label: "局部编辑", icon: "pencil" },
          { id: "direction.combine", label: "组合方向", icon: "gitBranch" },
        ],
      };

    case "directions": {
      const first = scope.items[0]?.label ?? "A";
      const second = scope.items[1]?.label ?? "B";
      return {
        pillLabel: scope.label,
        pillIcon: "multi",
        placeholder: "想分别保留这两个方向的哪些部分？",
        variant: "default",
        chips: [
          {
            id: "directions.mixFirstTwo",
            label: `借 ${first} 配色，留 ${second} 版式`,
            icon: "gitBranch",
          },
          { id: "directions.focusSecond", label: `只看方向 ${second}`, icon: "layers" },
        ],
      };
    }

    case "layer":
      if (scope.stale) {
        return {
          pillLabel: "选区失效",
          pillIcon: "stale",
          placeholder: `重新选中${scope.shortName}后才能继续…`,
          variant: "stale",
          chips: [],
        };
      }
      return {
        pillLabel: scope.label,
        pillIcon: "layer",
        placeholder: `描述对这个${scope.shortName.replace(/按钮$/, "按钮")}的修改…`,
        variant: "layer",
        chips: [
          ...(scope.layer === "cta" || scope.layer === "badge" || scope.layer === "bg"
            ? [{ id: "layer.coral" as const, label: "改成珊瑚红", icon: "palette" as const }]
            : []),
          { id: "layer.exit", label: "退出选区", icon: "x" },
        ],
      };
  }
}

const WHOLE_ARTWORK_WORDS = /整张|整稿|整体|全稿|全局|换个风格|换风格|重新生成|大胆发散|试两组/;
const COLOR_INTENT_WORDS = /颜色|配色|色板|色彩|调色|换色|改色|亮|暗|珊瑚|橙|紫|蓝|青|绿|红|粉|黄|白|黑|#[\da-f]{6}/i;

/**
 * Detects whether a modification phrase on a single poster direction (or edit node)
 * is ambiguous between editing only the primary interactive layer (e.g. 报名按钮)
 * vs. trying a new colorway across the whole artwork.
 */
export function detectAmbiguousScope(
  phrase: string,
  scope: CommandScope,
  nodes: CanvasNode[],
): AmbiguousScopePrompt | null {
  if (scope.kind !== "direction") return null;
  const clean = phrase.trim();
  if (!clean) return null;
  if (WHOLE_ARTWORK_WORDS.test(clean)) return null;
  if (explicitLayer(clean)) return null;

  const entry = findDirectionEntry(
    nodes,
    scope.nodeId,
    scope.isEditNode ? undefined : scope.directionId,
  );
  const art = entry?.dir?.artwork ?? entry?.node.artwork;
  if (!art || art.mode === "visual") return null;

  // Poster has a prominent CTA layer (or title) and the user asked for a vague color/style change
  const targetLayer: LayerKey = art.cta ? "cta" : art.title ? "title" : "bg";
  if (!COLOR_INTENT_WORDS.test(clean) && !/改[一下下个]|换[一下下个]|调整/.test(clean)) {
    return null;
  }

  const shortName = layerShortLabel(targetLayer, art.cta);
  return {
    title: "选择修改范围",
    question: COLOR_INTENT_WORDS.test(clean) ? "想要调整哪部分的颜色？" : "想要修改哪个范围？",
    targetLayer,
    layerButtonLabel: `仅修改${shortName}`,
    wholeButtonLabel: COLOR_INTENT_WORDS.test(clean) ? "整张稿尝试新配色" : "整张稿继续探索",
    nodeId: scope.nodeId,
    directionId: scope.isEditNode ? undefined : scope.directionId,
    dirIdx: scope.dirIdx,
    phrase: clean,
  };
}

export function buildCostConfirmation(
  phrase: string,
  scope: CommandScope,
  nodes: CanvasNode[],
  aiConfig: AiConfig,
  choice: TaskChoice,
): CostConfirmationSpec | null {
  const clean = phrase.trim();
  if (!clean) return null;

  // Direct local non-exploration commands don't need an exploration cost confirmation:
  if (scope.kind === "layer") return null;
  if (scope.kind === "brief") return null;
  if (scope.kind === "palette") return null;
  if (scope.kind === "directions") return null;

  // Single image edit ("精准修图") opens PrecisionEditor which has its own preview flow
  if (scope.kind === "asset") {
    const asset = nodes.find((n) => n.id === scope.nodeId);
    const task = resolveTask(clean, choice, Boolean(asset?.image));
    if (task === "edit") return null;
  }

  if (scope.kind === "direction") {
    const entry = findDirectionEntry(
      nodes,
      scope.nodeId,
      scope.isEditNode ? undefined : scope.directionId,
    );
    const art = entry?.dir?.artwork ?? entry?.node.artwork;
    const namedLayer = explicitLayer(clean);
    if (namedLayer && art?.mode !== "visual") return null;
    if (choice === "edit" && art?.image) return null;
  }

  const targetGen =
    scope.kind === "generate" ? nodes.find((n) => n.id === scope.nodeId) : undefined;
  const count =
    scope.kind === "direction"
      ? 2
      : Math.max(1, Math.min(100, targetGen?.directionCount || targetGen?.directions?.length || 3));

  const credits = aiConfig.enabled ? undefined : 0;
  const costNote = aiConfig.enabled
    ? "如需调用模型，发送前会单独确认。"
    : "确认后执行，当前为本机模式（0 积分）。";

  if (scope.kind === "none") {
    return {
      title: `新建需求与探索，生成 ${count} 个方向`,
      description: `仅使用这句话。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  if (scope.kind === "asset") {
    return {
      title: `基于「${scope.label}」探索 ${count} 个方向`,
      description: `仅使用所选参考图与这句话。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  if (scope.kind === "assets") {
    return {
      title: `使用 ${scope.label} 探索 ${count} 个方向`,
      description: `仅使用选中的参考图与这句话。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  if (scope.kind === "style") {
    return {
      title: `使用情绪板「${scope.label}」探索 ${count} 个方向`,
      description: `仅连接这张情绪板与这句话。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  if (scope.kind === "generate") {
    return {
      title: `按新指令重新探索 ${count} 个方向`,
      description: `保留当前上游连接，替换本轮探索说明。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  if (scope.kind === "direction") {
    return {
      title: `从「${scope.label}」延展 ${count} 个子方向`,
      description: `保留原方向在画布原位，新建对比分支。${costNote}`,
      credits,
      confirmLabel: "确认探索",
      phrase: clean,
      choice,
    };
  }
  return null;
}

export function extractFirstQuotedText(phrase: string): string | undefined {
  return phrase.match(/[「“"【](.+?)[」”"】]/)?.[1];
}

export function parsePairMixIntent(
  phrase: string,
  items: Array<{ label: string }>,
): { colorIdx: number; layoutIdx: number } | null {
  if (items.length < 2) return null;
  const clean = phrase.trim();
  const a = items[0]!;
  const b = items[1]!;

  // e.g. "借 A 配色，留 B 版式" or "保留 B 排版，用 A 颜色"
  const colorMatch = clean.match(/(?:借|用|取|保留?)\s*([A-Za-z])\s*(?:的)?(?:配色|色彩|颜色)/i);
  const layoutMatch = clean.match(/(?:借|用|留|保留?)\s*([A-Za-z])\s*(?:的)?(?:版式|排版|构图|布局)/i);
  if (colorMatch || layoutMatch) {
    const cLabel = colorMatch?.[1]?.toUpperCase();
    const lLabel = layoutMatch?.[1]?.toUpperCase();
    let colorIdx = cLabel ? items.findIndex((i) => i.label.toUpperCase() === cLabel) : -1;
    let layoutIdx = lLabel ? items.findIndex((i) => i.label.toUpperCase() === lLabel) : -1;
    if (colorIdx >= 0 && layoutIdx < 0) layoutIdx = colorIdx === 0 ? 1 : 0;
    if (layoutIdx >= 0 && colorIdx < 0) colorIdx = layoutIdx === 0 ? 1 : 0;
    if (colorIdx >= 0 && layoutIdx >= 0) return { colorIdx, layoutIdx };
  }

  // Fallback: if user mentions both concepts/mixing generally, default borrow A color + keep B layout
  if (/组合|混搭|融合|结合|配色|版式|排版/.test(clean)) {
    void a;
    void b;
    return { colorIdx: 0, layoutIdx: 1 };
  }
  return null;
}

export { explicitLayer, requestedColor };

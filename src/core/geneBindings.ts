import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
import type { CanvasNode } from "./types.ts";

export type GeneKey =
  | "palette"
  | "composition"
  | "lighting"
  | "material"
  | "typography"
  | "mood";

/** First-release active source-switching dimensions (Formo P0.2). */
export const ACTIVE_GENE_KEYS: readonly ("palette" | "composition" | "lighting")[] = [
  "palette",
  "composition",
  "lighting",
] as const;

export type GeneScope = "background" | "subject" | "layout" | "whole";
export type GeneOrigin = "sampled" | "inferred" | "vlm" | "manual";

export interface GeneSourceRef {
  nodeId: number;
  directionId?: string;
  version: string;
  label?: string;
}

interface GeneBindingBase {
  source: GeneSourceRef;
  scope: GeneScope;
  /** true = follow upstream edits; false = pin snapshot version */
  follow: boolean;
  origin: GeneOrigin;
  /** True when the binding still requires the upstream image pixels (e.g. composition photo) */
  requiresImage?: boolean;
}

export type PaletteGeneBinding = GeneBindingBase & {
  key: "palette";
  value: {
    colors: string[];
    accent?: string;
    name?: string;
  };
};

export type CompositionGeneBinding = GeneBindingBase & {
  key: "composition";
  value: {
    skeleton?: string;
    focalPoint?: string;
    whitespace?: string;
    ratio?: string;
  };
};

export type LightingGeneBinding = GeneBindingBase & {
  key: "lighting";
  value: {
    description: string;
    direction?: string;
  };
};

export type MaterialGeneBinding = GeneBindingBase & {
  key: "material";
  value: {
    description: string;
  };
};

export type TypographyGeneBinding = GeneBindingBase & {
  key: "typography";
  value: {
    style?: string;
    hierarchy?: string;
  };
};

export type MoodGeneBinding = GeneBindingBase & {
  key: "mood";
  value: {
    tags: string[];
  };
};

export type GeneBinding =
  | PaletteGeneBinding
  | CompositionGeneBinding
  | LightingGeneBinding
  | MaterialGeneBinding
  | TypographyGeneBinding
  | MoodGeneBinding;

export type ResolvedGeneStatus =
  | "active"
  | "pinned"
  | "pinned_stale"
  | "pinned_detached"
  | "fallback"
  | "source_missing";

export interface ResolvedGeneEntry<T extends GeneBinding = GeneBinding> {
  key: T["key"];
  binding: T;
  status: ResolvedGeneStatus;
  explicit: boolean;
  hasNewerVersion: boolean;
  liveVersion?: string;
  statusNote?: string;
  /** Honesty label: only local layer operations / verified pixels can claim "已应用" */
  enforcementLabel: "本机可精确套用" | "已发送参考" | "来源缺失";
}

export interface GeneConflict {
  key: GeneKey;
  pinnedSourceLabel: string;
  incomingSourceLabel: string;
  incomingNodeId: number;
  message: string;
}

export interface ResolvedGeneState {
  entries: Partial<Record<GeneKey, ResolvedGeneEntry>>;
  conflicts: GeneConflict[];
  outboundManifest: string[];
  signaturePart: string;
}

export const GENE_KEY_META: Record<GeneKey, { label: string; activeInV1: boolean }> = {
  palette: { label: "配色", activeInV1: true },
  composition: { label: "构图", activeInV1: true },
  lighting: { label: "光影", activeInV1: true },
  material: { label: "材质", activeInV1: false },
  typography: { label: "字体", activeInV1: false },
  mood: { label: "氛围", activeInV1: false },
};

export function formatGeneOriginLabel(origin: GeneOrigin): string {
  switch (origin) {
    case "sampled":
      return "取色";
    case "inferred":
      return "推断";
    case "vlm":
      return "AI 建议";
    case "manual":
      return "已编辑";
  }
}

export function formatGeneScopeLabel(scope: GeneScope, key: GeneKey): string {
  if (key === "composition") {
    return scope === "layout" ? "保留留白" : "构图参考";
  }
  if (key === "lighting") {
    return scope === "background" ? "仅环境" : "整图布光";
  }
  if (key === "palette") {
    return scope === "background" ? "仅背景" : "整图配色";
  }
  if (scope === "background") return "仅背景";
  if (scope === "subject") return "仅主体";
  if (scope === "layout") return "版式骨架";
  return "整图";
}

export function formatGeneSourceLabel(node: CanvasNode): string {
  if (node.kind === "palette") return `色板 · ${node.name || `#${node.id}`}`;
  if (node.kind === "asset") return node.name || `参考 #${node.id}`;
  if (node.kind === "mix") return `混搭 #${node.id}`;
  if (node.kind === "style") return `情绪板 · ${node.name || `#${node.id}`}`;
  if (node.kind === "generate") return `探索 #${node.id}`;
  if (node.kind === "edit") return `编辑 #${node.id}`;
  return `节点 #${node.id}`;
}

export function computeNodeGeneVersion(node: CanvasNode, key: GeneKey): string {
  switch (key) {
    case "palette":
      if (node.kind === "palette") {
        return fingerprintParts(["pal", node.id, node.name, node.lockColor, node.colors?.join(",")]);
      }
      if (node.kind === "mix") {
        return fingerprintParts([
          "mixpal",
          node.id,
          node.artwork?.accent,
          node.artwork?.colors?.join(","),
        ]);
      }
      return fingerprintParts([
        "assetpal",
        node.id,
        node.analyzedLock,
        node.analyzedColors?.join(","),
        node.decomposition?.palette?.colors?.join(","),
      ]);
    case "composition":
      return fingerprintParts([
        "comp",
        node.id,
        node.analyzedRatio,
        node.analyzedQuietZone,
        node.analyzedLayouts?.join(","),
        node.decomposition?.layout.skeleton,
        node.decomposition?.layout.focalPoint,
        node.decomposition?.layout.whitespace,
        imageFingerprint(node.image),
      ]);
    case "lighting":
      return fingerprintParts([
        "light",
        node.id,
        node.decomposition?.texture.lighting,
        node.decomposition?.dnaTraits?.lighting?.summary,
      ]);
    case "material":
      return fingerprintParts([
        "mat",
        node.id,
        node.decomposition?.texture.material,
        node.decomposition?.dnaTraits?.material?.summary,
      ]);
    case "typography":
      return fingerprintParts([
        "typo",
        node.id,
        node.decomposition?.typography.style,
        node.decomposition?.typography.hierarchy,
      ]);
    case "mood":
      return fingerprintParts([
        "mood",
        node.id,
        node.tags?.join(","),
        node.analyzedMoodTags?.join(","),
      ]);
  }
}

export function extractGeneFromNode(
  node: CanvasNode,
  key: GeneKey,
  options?: { protectProduct?: boolean; follow?: boolean },
): GeneBinding | null {
  if (node.disabled) return null;
  const follow = options?.follow ?? true;
  const protectProduct = Boolean(options?.protectProduct);
  const version = computeNodeGeneVersion(node, key);
  const label = formatGeneSourceLabel(node);

  if (key === "palette") {
    if (node.kind === "palette" && node.colors?.length) {
      return {
        key: "palette",
        source: { nodeId: node.id, version, label },
        scope: protectProduct ? "background" : "whole",
        follow,
        origin: "manual",
        requiresImage: false,
        value: {
          colors: [...node.colors],
          accent: node.lockColor || node.colors[2] || node.colors[0],
          name: node.name,
        },
      };
    }
    if (node.kind === "mix" && node.artwork?.colors?.length) {
      return {
        key: "palette",
        source: { nodeId: node.id, version, label },
        scope: protectProduct ? "background" : "whole",
        follow,
        origin: "sampled",
        requiresImage: false,
        value: {
          colors: [...node.artwork.colors],
          accent: node.artwork.accent || node.artwork.colors[2] || node.artwork.colors[0],
        },
      };
    }
    if (node.kind === "asset") {
      const colors = node.decomposition?.palette?.colors?.length
        ? node.decomposition.palette.colors
        : node.analyzedColors;
      if (!colors?.length) return null;
      return {
        key: "palette",
        source: { nodeId: node.id, version, label },
        scope: protectProduct ? "background" : "whole",
        follow,
        origin: node.decomposition?.source === "vlm" ? "vlm" : "sampled",
        requiresImage: false,
        value: {
          colors: [...colors],
          accent: node.analyzedLock || colors[2] || colors[0],
          name: node.decomposition?.palette?.name || node.analyzedPaletteName || node.name,
        },
      };
    }
    return null;
  }

  if (key === "composition") {
    if (node.kind !== "asset" && node.kind !== "edit" && node.kind !== "generate") return null;
    const layout = node.decomposition?.layout;
    const skeleton = layout?.skeleton || node.analyzedLayouts?.[0] || node.artwork?.layout;
    const focalPoint = layout?.focalPoint;
    const whitespace =
      layout?.whitespace ||
      (node.analyzedQuietZone ? `${node.analyzedQuietZone} 留白` : undefined);
    const ratio = node.analyzedRatio || node.artwork?.ratio;
    if (!skeleton && !focalPoint && !whitespace && !node.image) return null;
    return {
      key: "composition",
      source: { nodeId: node.id, version, label },
      scope: "layout",
      follow,
      origin: node.decomposition?.source === "vlm" ? "vlm" : "inferred",
      requiresImage: Boolean(node.image),
      value: {
        skeleton,
        focalPoint,
        whitespace,
        ratio,
      },
    };
  }

  if (key === "lighting") {
    if (node.kind !== "asset") return null;
    const dnaTrait = node.decomposition?.dnaTraits?.lighting;
    const desc = dnaTrait?.summary?.trim() || node.decomposition?.texture.lighting?.trim();
    if (!desc) return null;
    return {
      key: "lighting",
      source: { nodeId: node.id, version, label },
      scope: protectProduct ? "background" : "whole",
      follow,
      origin: dnaTrait?.summary
        ? "manual"
        : node.decomposition?.source === "vlm"
          ? "vlm"
          : "inferred",
      requiresImage: false,
      value: {
        description: desc,
      },
    };
  }

  if (key === "material") {
    if (node.kind !== "asset") return null;
    const dnaTrait = node.decomposition?.dnaTraits?.material;
    const desc = dnaTrait?.summary?.trim() || node.decomposition?.texture.material?.trim();
    if (!desc) return null;
    return {
      key: "material",
      source: { nodeId: node.id, version, label },
      scope: protectProduct ? "background" : "whole",
      follow,
      origin: dnaTrait?.summary
        ? "manual"
        : node.decomposition?.source === "vlm"
          ? "vlm"
          : "inferred",
      requiresImage: false,
      value: {
        description: desc,
      },
    };
  }

  if (key === "typography") {
    if (node.kind !== "asset" || !node.decomposition?.typography) return null;
    return {
      key: "typography",
      source: { nodeId: node.id, version, label },
      scope: "layout",
      follow,
      origin: node.decomposition.source === "vlm" ? "vlm" : "inferred",
      requiresImage: false,
      value: {
        style: node.decomposition.typography.style,
        hierarchy: node.decomposition.typography.hierarchy,
      },
    };
  }

  if (key === "mood") {
    const tags = node.kind === "style" ? node.tags : node.analyzedMoodTags;
    if (!tags?.length) return null;
    return {
      key: "mood",
      source: { nodeId: node.id, version, label },
      scope: protectProduct ? "background" : "whole",
      follow,
      origin: node.kind === "style" ? "manual" : "inferred",
      requiresImage: false,
      value: {
        tags: [...tags].slice(0, 6),
      },
    };
  }

  return null;
}

function clampScopeForProtection(
  binding: GeneBinding,
  protectProduct: boolean,
): GeneBinding {
  if (!protectProduct) return binding;
  if (
    (binding.key === "palette" || binding.key === "lighting" || binding.key === "mood") &&
    binding.scope !== "background"
  ) {
    return { ...binding, scope: "background" };
  }
  return binding;
}

function findDefaultUpstreamForKey(
  key: "palette" | "composition" | "lighting",
  activeUpstream: CanvasNode[],
  protectProduct: boolean,
): GeneBinding | null {
  if (key === "palette") {
    const pal = activeUpstream.find((n) => n.kind === "palette" && n.colors?.length);
    if (pal) return extractGeneFromNode(pal, "palette", { protectProduct, follow: true });
    const mix = activeUpstream.find((n) => n.kind === "mix" && n.artwork?.colors?.length);
    if (mix) return extractGeneFromNode(mix, "palette", { protectProduct, follow: true });
    const asset = activeUpstream.find(
      (n) =>
        n.kind === "asset" &&
        n.role !== "作为主图" &&
        n.role !== "已有原稿" &&
        (!n.dimensions || n.dimensions.includes("palette")) &&
        (n.analyzedColors?.length || n.decomposition?.palette?.colors?.length),
    );
    if (asset) return extractGeneFromNode(asset, "palette", { protectProduct, follow: true });
    return null;
  }

  if (key === "composition") {
    const ref = activeUpstream.find(
      (n) =>
        n.kind === "asset" &&
        n.role !== "作为主图" &&
        n.role !== "已有原稿" &&
        (!n.dimensions || n.dimensions.includes("composition")),
    );
    if (ref) return extractGeneFromNode(ref, "composition", { protectProduct, follow: true });
    return null;
  }

  if (key === "lighting") {
    const ref = activeUpstream.find(
      (n) =>
        n.kind === "asset" &&
        n.role !== "作为主图" &&
        n.role !== "已有原稿" &&
        (!n.dimensions || n.dimensions.includes("mood") || n.dimensions.includes("texture")) &&
        Boolean(n.decomposition?.texture.lighting || n.decomposition?.dnaTraits?.lighting?.summary),
    );
    if (ref) return extractGeneFromNode(ref, "lighting", { protectProduct, follow: true });
    return null;
  }

  return null;
}

export function resolveGeneBindings(
  explicitBindings: GeneBinding[] | undefined,
  upstreamNodes: CanvasNode[],
  options?: { protectProduct?: boolean },
): ResolvedGeneState {
  const protectProduct = Boolean(options?.protectProduct);
  const activeUpstream = upstreamNodes.filter((n) => !n.disabled);
  const upstreamById = new Map(activeUpstream.map((n) => [n.id, n]));
  const explicitMap = new Map<GeneKey, GeneBinding>();
  for (const b of explicitBindings ?? []) {
    explicitMap.set(b.key, b);
  }

  const entries: Partial<Record<GeneKey, ResolvedGeneEntry>> = {};
  const conflicts: GeneConflict[] = [];

  for (const key of ACTIVE_GENE_KEYS) {
    const explicit = explicitMap.get(key);
    if (explicit) {
      const clampedExplicit = clampScopeForProtection(explicit, protectProduct);
      const srcNode = upstreamById.get(clampedExplicit.source.nodeId);

      // Check conflict: pinned palette binding vs a newly connected dedicated palette node
      if (key === "palette" && !clampedExplicit.follow) {
        const incomingPal = activeUpstream.find(
          (n) =>
            n.kind === "palette" &&
            n.colors?.length &&
            n.id !== clampedExplicit.source.nodeId,
        );
        if (incomingPal) {
          conflicts.push({
            key: "palette",
            pinnedSourceLabel:
              clampedExplicit.source.label || `节点 #${clampedExplicit.source.nodeId}`,
            incomingSourceLabel: formatGeneSourceLabel(incomingPal),
            incomingNodeId: incomingPal.id,
            message: `已固定「${clampedExplicit.source.label || `#${clampedExplicit.source.nodeId}`}」，与新连入的「${formatGeneSourceLabel(incomingPal)}」冲突，请手动选择替换或保留`,
          });
        }
      }

      if (clampedExplicit.follow) {
        if (srcNode) {
          const live = extractGeneFromNode(srcNode, key, { protectProduct, follow: true });
          const effectiveBinding = live
            ? clampScopeForProtection(
                {
                  ...live,
                  // Preserve explicit user scope when not overridden by product protection
                  scope: protectProduct ? live.scope : clampedExplicit.scope,
                } as GeneBinding,
                protectProduct,
              )
            : clampedExplicit;
          entries[key] = {
            key,
            binding: effectiveBinding,
            status: "active",
            explicit: true,
            hasNewerVersion: false,
            liveVersion: effectiveBinding.source.version,
            enforcementLabel: key === "palette" ? "本机可精确套用" : "已发送参考",
          };
        } else {
          // Follow mode + source disconnected: fall back to remaining connected upstream if available
          const fallback = findDefaultUpstreamForKey(key, activeUpstream, protectProduct);
          if (fallback) {
            entries[key] = {
              key,
              binding: fallback,
              status: "fallback",
              explicit: true,
              hasNewerVersion: false,
              liveVersion: fallback.source.version,
              statusNote: `原来源「${clampedExplicit.source.label || `#${clampedExplicit.source.nodeId}`}」已断开，已回退至「${fallback.source.label}」`,
              enforcementLabel: key === "palette" ? "本机可精确套用" : "已发送参考",
            };
          } else {
            entries[key] = {
              key,
              binding: clampedExplicit,
              status: "source_missing",
              explicit: true,
              hasNewerVersion: false,
              statusNote: `来源「${clampedExplicit.source.label || `#${clampedExplicit.source.nodeId}`}」已断开`,
              enforcementLabel: "来源缺失",
            };
          }
        }
      } else {
        // Pinned mode (follow: false)
        if (srcNode) {
          const liveVersion = computeNodeGeneVersion(srcNode, key);
          const hasNewerVersion = liveVersion !== clampedExplicit.source.version;
          entries[key] = {
            key,
            binding: clampedExplicit,
            status: hasNewerVersion ? "pinned_stale" : "pinned",
            explicit: true,
            hasNewerVersion,
            liveVersion,
            statusNote: hasNewerVersion ? "上游有新版本，当前保持固定版本" : "已固定当前版本",
            enforcementLabel: key === "palette" ? "本机可精确套用" : "已发送参考",
          };
        } else if (clampedExplicit.requiresImage) {
          entries[key] = {
            key,
            binding: clampedExplicit,
            status: "source_missing",
            explicit: true,
            hasNewerVersion: false,
            statusNote: `固定来源「${clampedExplicit.source.label || `#${clampedExplicit.source.nodeId}`}」依赖原图且已断开，请重新连接或创建副本`,
            enforcementLabel: "来源缺失",
          };
        } else {
          entries[key] = {
            key,
            binding: clampedExplicit,
            status: "pinned_detached",
            explicit: true,
            hasNewerVersion: false,
            statusNote: "原节点已断开，继续使用已固定的结构化参数",
            enforcementLabel: key === "palette" ? "本机可精确套用" : "已发送参考",
          };
        }
      }
    } else {
      const inferred = findDefaultUpstreamForKey(key, activeUpstream, protectProduct);
      if (inferred) {
        entries[key] = {
          key,
          binding: inferred,
          status: "active",
          explicit: false,
          hasNewerVersion: false,
          liveVersion: inferred.source.version,
          enforcementLabel: key === "palette" ? "本机可精确套用" : "已发送参考",
        };
      }
    }
  }

  // Build transparent outbound manifest
  const outboundManifest: string[] = [];
  const palEntry = entries.palette;
  if (palEntry && palEntry.status !== "source_missing") {
    outboundManifest.push(
      `色卡 1 张（${formatGeneScopeLabel(palEntry.binding.scope, "palette")} · 不附带原参考全彩图）`,
    );
  }
  const compEntry = entries.composition;
  if (compEntry && compEntry.status !== "source_missing") {
    outboundManifest.push(
      compEntry.binding.requiresImage ? "场景构图参考 1 张" : "构图结构描述",
    );
  }
  const lightEntry = entries.lighting;
  if (lightEntry && lightEntry.status !== "source_missing") {
    outboundManifest.push(
      `光影描述（${formatGeneScopeLabel(lightEntry.binding.scope, "lighting")} · 仅传描述不附带材质）`,
    );
  }

  const signaturePart = fingerprintParts(
    ACTIVE_GENE_KEYS.map((key) => {
      const entry = entries[key];
      if (!entry) return `${key}:none`;
      return [
        key,
        entry.status,
        entry.binding.source.nodeId,
        entry.binding.source.version,
        entry.binding.scope,
        entry.binding.follow ? "F" : "P",
        entry.binding.origin,
        JSON.stringify(entry.binding.value),
      ].join(":");
    }),
  );

  return {
    entries,
    conflicts,
    outboundManifest,
    signaturePart,
  };
}

export function upsertGeneBinding(
  existing: GeneBinding[] | undefined,
  next: GeneBinding,
): GeneBinding[] {
  const list = (existing ?? []).filter((b) => b.key !== next.key);
  return [...list, next];
}

export function removeGeneBinding(
  existing: GeneBinding[] | undefined,
  key: GeneKey,
): GeneBinding[] {
  return (existing ?? []).filter((b) => b.key !== key);
}

export function toggleGeneBindingFollow(
  binding: GeneBinding,
  liveNode?: CanvasNode,
  protectProduct = false,
): GeneBinding {
  if (binding.follow) {
    return { ...binding, follow: false };
  }
  if (liveNode) {
    const refreshed = extractGeneFromNode(liveNode, binding.key, {
      protectProduct,
      follow: true,
    });
    if (refreshed) return refreshed;
  }
  return { ...binding, follow: true };
}

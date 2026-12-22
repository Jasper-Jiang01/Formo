import type { CanvasNode } from "./types.ts";
import { describeHexColor, describePalette } from "./paletteSwatch.ts";
import {
  resolveGeneBindings,
  type GeneBinding,
  type GeneScope,
  type ResolvedGeneState,
} from "./geneBindings.ts";

export interface DesignOverrideRecord {
  dimension: "palette" | "composition" | "style" | "copy";
  winner: string;
  overridden: string[];
  reason: string;
}

export interface DesignIR {
  palette?: {
    sourceLabel: string;
    sourceKind: "palette" | "mix" | "asset";
    name?: string;
    colors: string[];
    accent?: string;
    colorNames: string[];
    accentName?: string;
    /** True when an explicit dedicated palette node overrides reference auto-extracted colors. */
    explicitOverride: boolean;
    scope?: GeneScope;
  };
  composition?: {
    sourceLabel: string;
    skeleton?: string;
    focalPoint?: string;
    whitespace?: string;
  };
  lighting?: {
    sourceLabel: string;
    description: string;
    scope: GeneScope;
  };
  style: {
    sources: string[];
    moodTags: string[];
    strength?: string;
    styleDnaSummary?: string;
  };
  copy: {
    lockedFacts?: CanvasNode["lockedFacts"];
    forbidText: boolean;
  };
  overrides: DesignOverrideRecord[];
  geneState: ResolvedGeneState;
}

export interface CompileDesignIROptions {
  isVisual: boolean;
  brief?: CanvasNode;
  styleDnaSummary?: string;
  geneBindings?: GeneBinding[];
  protectProduct?: boolean;
}

/** Called with scoped upstream inputs. Only a connected palette port carries colors. */
export function inputPalette(active: CanvasNode[]) {
  const dedicated = active.find((n) => n.kind === "palette" && n.colors?.length);
  if (dedicated) return dedicated;
  const cards = active.filter((n) => n.kind === "dna" && (n.colors?.length || n.analyzedColors?.length));
  const card = cards.filter((n) => n.dimensions?.includes("palette")).at(-1) ?? cards.at(-1);
  if (!card) return undefined;
  return {
    ...card,
    name: card.analyzedPaletteName || card.name,
    colors: card.colors?.length ? card.colors : card.analyzedColors,
    lockColor: card.lockColor || card.analyzedLock,
  };
}

/**
 * Compiles connected upstream nodes into a single conflict-free Design IR
 * using deterministic priority arbitration:
 *   1. Explicit user locks / dedicated nodes (palette, style moodboard)
 *   2. Upstream mix outputs
 *   3. Reference asset auto-extracted genes
 *
 * Lower-priority conflicting values are pruned before reaching the model so
 * prompts never carry contradictory color or style directives.
 */
export function compileDesignIR(
  upstream: CanvasNode[],
  options: CompileDesignIROptions,
): DesignIR {
  const active = upstream.filter((n) => !n.disabled);
  const overrides: DesignOverrideRecord[] = [];
  const geneState = resolveGeneBindings(options.geneBindings, active, {
    protectProduct: options.protectProduct,
  });

  // 1. Palette arbitration: explicit geneBinding > palette node > mix node > asset with palette dimension
  const palNode = inputPalette(active);
  const mixPalNode = active.find((n) => n.kind === "mix" && n.artwork?.colors?.length);
  const assetPalNodes = active.filter(
    (n) =>
      n.kind === "asset" &&
      n.analyzedColors?.length &&
      (!n.dimensions || n.dimensions.includes("palette")),
  );

  let palette: DesignIR["palette"];
  const explicitPalGene = geneState.entries.palette;
  if (
    explicitPalGene?.explicit &&
    explicitPalGene.status !== "source_missing" &&
    explicitPalGene.binding.key === "palette" &&
    explicitPalGene.binding.value.colors.length > 0
  ) {
    const val = explicitPalGene.binding.value;
    const colors = val.colors;
    const accent = val.accent || colors[2] || colors[0];
    const srcNode = active.find((n) => n.id === explicitPalGene.binding.source.nodeId);
    const sourceKind: "palette" | "mix" | "asset" =
      srcNode?.kind === "palette" ? "palette" : srcNode?.kind === "mix" ? "mix" : "asset";
    palette = {
      sourceLabel: explicitPalGene.binding.source.label || `节点 #${explicitPalGene.binding.source.nodeId}`,
      sourceKind,
      name: val.name,
      colors,
      accent,
      colorNames: describePalette(colors),
      accentName: accent ? describeHexColor(accent) : undefined,
      explicitOverride: true,
      scope: explicitPalGene.binding.scope,
    };
    for (const conflict of geneState.conflicts) {
      if (conflict.key === "palette") {
        overrides.push({
          dimension: "palette",
          winner: conflict.pinnedSourceLabel,
          overridden: [conflict.incomingSourceLabel],
          reason: conflict.message,
        });
      }
    }
  } else if (palNode && palNode.colors?.length) {
    const colors = palNode.colors;
    const accent = palNode.lockColor || colors[2] || colors[0];
    const winner = `配色 · ${palNode.name || "自定色板"}`;
    const suppressed = [
      ...(mixPalNode ? [`混搭 #${mixPalNode.id}`] : []),
      ...assetPalNodes.map((a) => `参考 · ${a.name || `#${a.id}`}`),
    ];
    if (suppressed.length > 0) {
      overrides.push({
        dimension: "palette",
        winner,
        overridden: suppressed,
        reason: "独立配色节点优先于参考图自动取色",
      });
    }
    palette = {
      sourceLabel: winner,
      sourceKind: "palette",
      name: palNode.name,
      colors,
      accent,
      colorNames: describePalette(colors),
      accentName: accent ? describeHexColor(accent) : undefined,
      explicitOverride: true,
    };
  } else if (mixPalNode?.artwork?.colors?.length) {
    const colors = mixPalNode.artwork.colors;
    const accent = mixPalNode.artwork.accent || colors[2] || colors[0];
    palette = {
      sourceLabel: `混搭 #${mixPalNode.id}`,
      sourceKind: "mix",
      colors,
      accent,
      colorNames: describePalette(colors),
      accentName: accent ? describeHexColor(accent) : undefined,
      explicitOverride: true,
    };
  } else if (assetPalNodes[0]?.analyzedColors?.length) {
    const a = assetPalNodes[0];
    const colors = a.analyzedColors!;
    const accent = a.analyzedLock || colors[2] || colors[0];
    palette = {
      sourceLabel: `参考 · ${a.name || `#${a.id}`}`,
      sourceKind: "asset",
      name: a.analyzedPaletteName,
      colors,
      accent,
      colorNames: describePalette(colors),
      accentName: accent ? describeHexColor(accent) : undefined,
      explicitOverride: false,
    };
  }

  // 2. Style & mood arbitration: style moodboard tags take priority, then asset mood tags
  const styleNodes = active.filter((n) => n.kind === "style");
  const moodSet = new Set<string>();
  const styleSources: string[] = [];
  for (const s of styleNodes) {
    styleSources.push(`参考 · ${s.name || "风格"}`);
    for (const tag of s.tags ?? []) {
      if (tag.trim()) moodSet.add(tag.trim());
    }
  }
  for (const a of active) {
    if (a.kind === "asset" && (!a.dimensions || a.dimensions.includes("mood"))) {
      for (const tag of a.analyzedMoodTags ?? []) {
        if (tag.trim()) moodSet.add(tag.trim());
      }
    }
  }

  // 3. Composition & lighting from resolved geneBindings (lighting strictly separated from material)
  const compEntry = geneState.entries.composition;
  const composition: DesignIR["composition"] =
    compEntry && compEntry.status !== "source_missing" && compEntry.binding.key === "composition"
      ? {
          sourceLabel: compEntry.binding.source.label || `节点 #${compEntry.binding.source.nodeId}`,
          skeleton: compEntry.binding.value.skeleton,
          focalPoint: compEntry.binding.value.focalPoint,
          whitespace: compEntry.binding.value.whitespace,
        }
      : undefined;

  const lightEntry = geneState.entries.lighting;
  const lighting: DesignIR["lighting"] =
    lightEntry && lightEntry.status !== "source_missing" && lightEntry.binding.key === "lighting"
      ? {
          sourceLabel: lightEntry.binding.source.label || `节点 #${lightEntry.binding.source.nodeId}`,
          description: lightEntry.binding.value.description,
          scope: lightEntry.binding.scope,
        }
      : undefined;

  // 4. Copy & mode isolation
  const copy: DesignIR["copy"] = options.isVisual
    ? { lockedFacts: undefined, forbidText: true }
    : { lockedFacts: options.brief?.lockedFacts, forbidText: false };

  return {
    palette,
    composition,
    lighting,
    style: {
      sources: styleSources,
      moodTags: [...moodSet].slice(0, 6),
      strength: styleNodes.every((s) => s.strength === styleNodes[0]?.strength) ? styleNodes[0]?.strength : undefined,
      styleDnaSummary: options.styleDnaSummary,
    },
    copy,
    overrides,
    geneState,
  };
}

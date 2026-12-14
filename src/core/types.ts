import type { Kind } from "../features/exploration/graph.ts";
import type { ArtworkSpec, ExploreMode, VisualTarget } from "./posterSvg.ts";

export type { Kind, ArtworkSpec, ExploreMode, VisualTarget };

export type BorrowDimension = "palette" | "composition" | "texture" | "mood";

export const BORROW_DIMENSION_META: Record<BorrowDimension, { label: string; short: string }> = {
  palette: { label: "配色", short: "配色" },
  composition: { label: "构图与排版", short: "构图" },
  texture: { label: "材质质感", short: "质感" },
  mood: { label: "情绪氛围", short: "情绪" },
};

export interface TechniqueItem {
  id: string;
  name: string;
  description: string;
  badge: string;
  layouts: string[];
  ratio: string;
  tags: string[];
  colors: string[];
  lockColor: string;
}

export interface LockedFacts {
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
}

export interface CrossMixSlot {
  nodeId: number;
  dirIdx: number;
  label: string;
  concept: string;
}

export interface CrossMixState {
  color?: CrossMixSlot;
  layout?: CrossMixSlot;
}

export interface DirectionItem {
  error?: string;
  id: string;
  label: string;
  concept: string;
  rationale: string;
  artwork: ArtworkSpec;
}

export interface CanvasNode {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  width: number;
  disabled?: boolean;
  stale?: boolean;
  status?: "idle" | "running" | "ready" | "stale" | "error";
  // Reference (asset)
  name?: string;
  image?: string;
  role?: string;
  dimensions?: BorrowDimension[];
  analyzedColors?: string[];
  analyzedLock?: string;
  analyzedPaletteName?: string;
  analyzedRatio?: string;
  analyzedLayouts?: string[];
  analyzedMoodTags?: string[];
  // Brief
  title?: string;
  text?: string;
  lockedCount?: number;
  lockedFacts?: LockedFacts;
  idea?: string;
  ideas?: string[];
  // Palette
  colors?: string[];
  lockColor?: string;
  // Layout
  layouts?: string[];
  ratio?: string;
  // Moodboard (style)
  images?: string[];
  tags?: string[];
  strength?: string;
  // Explore (generate)
  mode?: ExploreMode;
  visualTarget?: VisualTarget;
  runMessage?: string;
  lastRunMeta?: {
    engine: "ai" | "local" | "fallback";
    model?: string;
    imageModel?: string;
    usedImageGen?: boolean;
    latencyMs?: number;
    error?: string;
  };
  source?: string;
  note?: string;
  directions?: DirectionItem[];
  directionCount?: number;
  borrowIdx?: number;
  keepIdx?: number;
  // Edit
  reason?: string;
  verifiedCount?: number;
  artwork?: ArtworkSpec;
}

export interface CanvasEdge {
  from: number;
  to: number;
}

export interface AlteraRecipeFile {
  schema: "altera.recipe.v1";
  name: string;
  exportedAt: string;
  nodes: ReturnType<typeof import("../features/exploration/graph.ts").template>["nodes"];
  edges: CanvasEdge[];
}

import type { Kind } from "../features/exploration/graph.ts";
import type { ArtworkSpec } from "./posterSvg.ts";

export type { Kind, ArtworkSpec };

export interface DirectionItem {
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
  // Reference (asset)
  name?: string;
  image?: string;
  role?: string;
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
  source?: string;
  note?: string;
  directions?: DirectionItem[];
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

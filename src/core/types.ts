import type { Kind } from "../features/exploration/graph.ts";

export type { Kind };

export interface DirectionItem {
  id: string;
  label: string;
  concept: string;
  rationale: string;
  accent: string;
  bg: string;
  fg: string;
  layout: "hero" | "ticket" | "split" | "grid";
  image?: string;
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

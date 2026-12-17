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

export interface TechniqueStyleRef {
  image: string;
  dimensions?: BorrowDimension[];
  analyzedColors?: string[];
  analyzedLock?: string;
  analyzedMoodTags?: string[];
  analyzedLayouts?: string[];
}

export interface TechniqueItem {
  id: string;
  name: string;
  description: string;
  badge: string;
  mode?: ExploreMode;
  exploreDimension?: CanvasNode["exploreDimension"];
  divergence?: CanvasNode["divergence"];
  directionCount?: number;
  styleStrength?: string;
  styleDnaSummary?: string;
  styleRefs?: TechniqueStyleRef[];
  layouts: string[];
  ratio: string;
  tags: string[];
  colors: string[];
  lockColor: string;
}

export type BriefDocKind = "md" | "pdf" | "txt";

export interface BriefDocument {
  name: string;
  ext: BriefDocKind;
  content: string;
  charCount?: number;
  pageCount?: number;
  status: "ready" | "error";
  error?: string;
}

export interface BriefAiSuggestion {
  text: string;
  sourceLabel: string;
  title?: string;
}

export interface LockedFacts {
  subtitle?: string;
  date?: string;
  time?: string;
  place?: string;
  price?: string;
  quota?: string;
  // sub is the combined copy for legacy workspaces and the poster renderer.
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
}

export type ReferenceSettings = Pick<
  CanvasNode,
  | "name"
  | "dimensions"
  | "analyzedColors"
  | "analyzedLock"
  | "analyzedPaletteName"
  | "analyzedRatio"
  | "analyzedSize"
  | "analyzedLayouts"
  | "analyzedMoodTags"
>;

export interface CrossMixSlot {
  lockedColors?: string[];
  detached?: boolean;
  nodeId: number;
  directionId: string;
  version: number;
  artwork: ArtworkSpec;
  label: string;
  concept: string;
}

export interface CrossMixState {
  color?: CrossMixSlot;
  layout?: CrossMixSlot;
}

export interface DirectionItem {
  // Capture constraints at generation time, even if the live inputs change later.
  locks?: Pick<CanvasNode, "lockedFacts" | "lockedSnippets" | "lockedColors" | "lockColor"> & {
    reviewFacts?: LockedFacts;
    posterThemes?: import("./localSemantics.ts").ThemeSet[];
  };
  version?: number;
  error?: string;
  id: string;
  label: string;
  concept: string;
  rationale: string;
  artwork: ArtworkSpec;
}

export interface StyleDna {
  sourceHash: string;
  summary: string;
  headerStyle?: string;
  cardStyle?: string;
  buttonStyle?: string;
  spacing?: string;
}

export interface DesignDecomposition {
  source: "local" | "vlm";
  updatedAt: number;
  palette: {
    name: string;
    colors: string[];
    lockColor?: string;
    mood?: string;
  };
  layout: {
    skeleton: string;
    ratio: string;
    focalPoint: string;
    whitespace: string;
    summary: string;
  };
  subject: {
    label: string;
    background: string;
    replaceable: boolean;
    cutoutImage?: string;
  };
  typography: {
    style: string;
    hierarchy: string;
    tone: string;
  };
  texture: {
    lighting: string;
    material: string;
    moodTags: string[];
  };
}

export interface CanvasNode {
  versions?: import("./versions.ts").Revision[];
  currentVersion?: number;
  frameMode?: import("./imageFrame.ts").FrameMode;
  styleDna?: StyleDna;
  seriesItems?: import("./seriesEngine.ts").SeriesItem[];
  id: number;
  kind: Kind;
  x: number;
  y: number;
  width: number;
  height?: number;
  groupId?: number;
  collapsed?: boolean;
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
  analyzedSize?: [number, number];
  analyzedLayouts?: string[];
  analyzedMoodTags?: string[];
  decomposition?: DesignDecomposition;
  // Brief
  title?: string;
  text?: string;
  lockedCount?: number;
  lockedFacts?: LockedFacts;
  lockedSnippets?: string[];
  document?: BriefDocument;
  aiSuggestion?: BriefAiSuggestion;
  originalText?: string;
  adoptedSuggestion?: boolean;
  savedAt?: number;
  idea?: string;
  ideas?: string[];
  // Local provenance only. Unlike an input edge it never forwards data or changes.
  sourceRef?: {
    nodeId: number;
    kind: "generate" | "palette";
    directionId?: string;
    label?: string;
    version?: number;
    detached?: boolean;
    colors?: string[];
  };
  branchBase?: DirectionItem;
  // Palette
  colors?: string[];
  lockColor?: string;
  lockedColors?: string[];
  // Layout
  layouts?: string[];
  ratio?: string;
  // Moodboard (style)
  images?: string[];
  imageSettings?: ReferenceSettings[];
  tags?: string[];
  strength?: string;
  // Explore (generate)
  mode?: ExploreMode;
  imageTask?: "style" | "visual" | "poster";
  /** When wired directly from an upstream generate node, picks which direction ("A" | "B" | "C"...) is used as source. */
  upstreamDirectionLabel?: string;
  visualTarget?: VisualTarget;
  exploreDimension?: "smart" | "style" | "composition" | "palette" | "texture" | "concept";
  divergence?: "faithful" | "balanced" | "bold";
  avoid?: string;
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
  typography?: ArtworkSpec["typography"];
  directionCount?: number;
  borrowIdx?: number;
  keepIdx?: number;
  // Mix (cross-direction gene synthesis)
  mixPicks?: {
    layout?: string;
    palette?: string;
    image?: string;
    copy?: string;
  };
  /** Fingerprint of the exact upstream inputs used to produce the last AI result. */
  lastRunInputSignature?: string;
  // Edit
  editLink?: { sourceId?: number; label?: string; version?: number; directionId?: string };
  origins?: Required<CrossMixState>;
  reason?: string;
  verifiedCount?: number;
  artwork?: ArtworkSpec;
}

export interface CanvasEdge {
  from: number;
  to: number;
}

export interface CanvasGroup {
  id: string;
  name: string;
  nodeIds: number[];
  collapsed?: boolean;
  /** Stored anchor coordinates when collapsed so dragging a collapsed group shifts members accurately. */
  x?: number;
  y?: number;
}

export interface AlteraRecipeFile {
  schema: "altera.recipe.v1";
  name: string;
  exportedAt: string;
  nodes: ReturnType<typeof import("../features/exploration/graph.ts").template>["nodes"];
  edges: CanvasEdge[];
}

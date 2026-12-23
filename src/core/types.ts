import type { DnaDimension, Kind } from "../features/exploration/graph.ts";
import type { ArtworkSpec, ExploreMode, VisualTarget } from "./posterSvg.ts";

export type { Kind, DnaDimension, ArtworkSpec, ExploreMode, VisualTarget };

export type BorrowDimension = "palette" | "composition" | "texture" | "mood";

export const BORROW_DIMENSION_META: Record<BorrowDimension, { label: string; short: string }> = {
  palette: { label: "配色", short: "配色" },
  composition: { label: "构图与排版", short: "构图" },
  texture: { label: "材质质感", short: "质感" },
  mood: { label: "情绪氛围", short: "情绪" },
};

/** 6 first-class Design DNA dimensions that can be extracted, previewed, locked, and transplanted independently. */
export const DNA_DIMENSION_ORDER: DnaDimension[] = [
  "palette",
  "composition",
  "lighting",
  "material",
  "typography",
  "mood",
];

export const DNA_DIMENSION_META: Record<
  DnaDimension,
  { label: string; short: string; color: string; hint: string }
> = {
  palette: {
    label: "配色",
    short: "配色",
    color: "#EC4899",
    hint: "提取 OKLab 主辅色与强调色，不带入原图物体",
  },
  composition: {
    label: "构图",
    short: "构图",
    color: "#38BDF8",
    hint: "提取骨架结构、视觉重心与留白节奏",
  },
  lighting: {
    label: "光影",
    short: "光影",
    color: "#F59E0B",
    hint: "提取光源方向、色温与明暗氛围，隔离原图主体",
  },
  material: {
    label: "材质",
    short: "材质",
    color: "#A78BFA",
    hint: "提取表面肌理、反光与触感介质",
  },
  typography: {
    label: "字体",
    short: "字体",
    color: "#34D399",
    hint: "提取字体气质与信息层级（仅海报模式生效）",
  },
  mood: {
    label: "氛围",
    short: "氛围",
    color: "#FB7185",
    hint: "提取整体情绪调性与视觉张力",
  },
};

export interface DnaTraitOverride {
  /** Optional user-edited short summary shown on the DNA row (e.g. "侧逆光 / 霓虹") */
  summary?: string;
  /** Lock this dimension so downstream synthesis treats it as a hard constraint */
  locked?: boolean;
}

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
  | "analyzedFocus"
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
  /** Per-dimension user edits and lock states for the 6 Design DNA slots */
  dnaTraits?: Partial<Record<DnaDimension, DnaTraitOverride>>;
}

export interface CanvasNode {
  versions?: import("./versions.ts").Revision[];
  currentVersion?: number;
  frameMode?: import("./imageFrame.ts").FrameMode;
  styleDna?: StyleDna;
  mutation?: import("./mutation.ts").MutationState;
  mutationResult?: import("./mutation.ts").MutationResult;
  materialSettings?: import("./material.ts").MaterialSettings;
  materialSelection?: { sourceStamp: string; image: string };
  materialResult?: { stamp: string; method: "local" | "ai"; warning?: string };
  mockup?: import("./mockupEngine.ts").MockupState;
  model3d?: import("./model3d.ts").Model3dState;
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
  /** Distinguish an intentional reference from the implicit role in older imports. */
  referenceOnly?: boolean;
  dimensions?: BorrowDimension[];
  analyzedColors?: string[];
  analyzedLock?: string;
  analyzedPaletteName?: string;
  analyzedRatio?: string;
  analyzedSize?: [number, number];
  analyzedFocus?: string;
  analyzedLayouts?: string[];
  analyzedMoodTags?: string[];
  analyzedCrop?: import("./posterSvg.ts").ImageCropStrategy;
  analyzedQuietZone?: "top" | "bottom" | "left" | "right";
  /** Legacy boolean toggle: true -> ai_preserve, false -> creative_redesign, undefined -> auto */
  subjectProtection?: boolean;
  /** Unified product protection mode (Formo P0.1+) */
  productProtectionMode?: import("./productProtection.ts").ProductProtectionMode;
  /** Version tag of user-confirmed local foreground mask (required for preserve_original) */
  productMaskVersion?: string;
  /** User-confirmed local foreground cutout metadata (stored locally, never exported in recipes) */
  productMask?: import("./productComposite.ts").ProductMaskData;
  /** Structured per-dimension design gene bindings (Formo P0.2+) */
  geneBindings?: import("./geneBindings.ts").GeneBinding[];
  /** Active populated dimensions on a standalone `dna` node (empty = blank waiting for connection) */
  dnaActiveDims?: DnaDimension[];
  /** An empty planner palette samples once, then becomes an independent snapshot. */
  pendingSample?: boolean;
  projectDnaSnapshot?: boolean;
  /** Only edits made on this card. Inherited traits continue to follow their wires. */
  dnaOverrides?: DesignDecomposition["dnaTraits"];
  /** Model fields keyed by the current source image. Never store image bytes on the card. */
  dnaAnalysis?: Record<string, import("./designDeconstruct.ts").VlmDeconstructFields>;
  decomposition?: DesignDecomposition;
  // Brief
  title?: string;
  text?: string;
  inspiration?: import("./inspiration.ts").Inspiration;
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
    kind: "generate" | "palette" | "style";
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
  aiWorkflow?: boolean;
  visionWorkflow?: boolean;
  styleDirections?: string[];
  mode?: ExploreMode;
  /** Ordinary exploration gallery vs variable comparison matrix (Formo P0.4+) */
  exploreView?: "normal" | "matrix";
  /** Variable comparison matrix configuration & cell result refs */
  matrix?: import("./variationMatrix.ts").VariationMatrixConfig;
  imageTask?: "style" | "visual" | "poster";
  /** When wired directly from an upstream generate node, picks which direction ("A" | "B" | "C"...) is used as source. */
  upstreamDirectionLabel?: string;
  visualTarget?: VisualTarget;
  exploreDimension?: "smart" | "style" | "composition" | "palette" | "texture" | "concept" | "breed";
  divergence?: "faithful" | "balanced" | "bold";
  /** Visual breeding / dual-source interpolation configuration (Explore breed mode & Mix weights) */
  breedConfig?: import("./breedEngine.ts").BreedConfig;
  avoid?: string;
  runMessage?: string;
  lastRunMeta?: {
    engine: "ai" | "local" | "fallback";
    model?: string;
    imageModel?: string;
    usedImageGen?: boolean;
    missingSlots?: number[];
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
  editLink?: {
    sourceId?: number;
    label?: string;
    version?: number;
    directionId?: string;
    /** The selected direction still exists, but its exploration inputs have changed. */
    retainedDirection?: boolean;
  };
  origins?: Required<CrossMixState>;
  reason?: string;
  verifiedCount?: number;
  artwork?: ArtworkSpec;
}

export interface CanvasEdge {
  /** One-based image position explicitly assigned in the workflow, local to this connection. */
  workflowSlot?: number;
  workflowStep?: boolean;
  optionalInput?: boolean;
  styleIndex?: number;
  /** Explicit role for this asset → exploration only. */
  imageRole?: "main" | "reference";
  from: number;
  to: number;
  /** Optional Design DNA dimension transplanted along this edge (e.g. "lighting", "palette") */
  dimension?: DnaDimension;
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

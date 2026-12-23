import type { AssetRepository } from "@core/assetRepository.ts";
import {
  type Capabilities,
  type CreditBreakdownItem,
  type Quality,
  type ServiceMode,
} from "@core/platform.ts";
import { type AiConfig } from "@core/aiClient.ts";
import {
  type ArtworkSpec,
  type ExploreMode,
  type LayerKey,
  type VisualTarget,
} from "@core/posterSvg.ts";
import { type SelectedDirectionRef, type SelectedLayerRef } from "@core/commandBar.ts";
import type {
  BorrowDimension,
  CanvasEdge,
  CanvasGroup,
  CanvasNode,
  CrossMixState,
  DirectionItem,
  DnaDimension,
  DnaTraitOverride,
  Kind,
  TechniqueItem,
} from "@core/types.ts";
import { type Snapshot } from "./initialGraph.ts";
import type { Collection } from "@core/assetStorage.ts";
import { type DropTarget, type ImageInput, type ReferencePhoto } from "@core/references.ts";
import { type EditScope, type EditSession, type TaskChoice } from "@core/imageTask.ts";
import { type BriefPolishStyle } from "@core/briefDocument.ts";
import { type DeconstructIntent } from "@core/designDeconstruct.ts";
import { type QualityReport } from "@core/imageQuality.ts";
import type { CreativeGraphActions } from "./creativeGraph.ts";
import type { WorkflowRunActions } from "./workflowRunActions.ts";

export interface ApprovalOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  fullImage?: boolean;
  imageNotice?: string;
  attachment?: string;
  breakdown?: CreditBreakdownItem[];
  alreadyConfirmed?: boolean;
}

export interface CanvasState extends CreativeGraphActions, WorkflowRunActions {
  viewVersion: (id: number, version: number) => void;
  imageEdit: EditSession | null;
  openImageEdit: (
    sourceId: number,
    instruction?: string,
    directionId?: string,
    scope?: EditScope,
    targetNodeId?: number,
  ) => void;
  closeImageEdit: () => void;
  saveImageEdit: (
    session: EditSession,
    image: string,
    size: [number, number],
    remote: boolean,
    quality?: QualityReport,
  ) => void;
  approval: (ApprovalOptions & {
    id: number;
    photos: ReferencePhoto[];
    model: string;
    estimate?: number;
    resolve: (allow: boolean, chosen?: number[]) => void;
  }) | null;
  planningWorkflow?: number;
  agentNotes?: import("../core/agentAssist.ts").AgentNotes;
  creativeTask?: import("../core/creativeTask.ts").CreativeTask;
  projectId: string;
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: CanvasGroup[];
  selectedGroupId: string | null;
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  drawerOpen: boolean;
  drawerTab: "nodes" | "assets" | "techniques";
  techniques: TechniqueItem[];
  collections: Collection[];
  assets: AssetRepository;
  saveCollection: (id: number) => void;
  saveDirectionToLibrary: (genNodeId: number, dirIdx: number) => Promise<void>;
  saveEditToLibrary: (editNodeId: number) => Promise<void>;
  importAssetFromUrl: (
    url: string,
    options?: { insertToCanvas?: { x: number; y: number } },
  ) => Promise<boolean>;
  importFilesToLibrary: (files: File[]) => Promise<void>;
  removeCollection: (id: string) => void;
  restoreCollection: (id: string, x: number, y: number) => void;
  crossMix: CrossMixState;
  hydrated: boolean;
  loading: boolean;
  promptFocusTick: number;
  lastAddedNode: { id: number; seq: number; assistant?: boolean; workflow?: boolean } | null;
  editingNodeId: number | null;
  pendingEdit: (CanvasNode & { parentId: number }) | null;
  saveError: string | null;
  saving: boolean;
  /** Transient map of arrived direction images while a generate node is running (never persisted). */
  streamingImages: Record<number, Record<number, string>>;
  settingsOpen: boolean;
  exportOpen: boolean;
  setExportOpen: (open: boolean) => void;
  aiConfig: AiConfig;
  developerConfig: AiConfig;
  serviceMode: ServiceMode;
  quality: Quality;
  service?: Capabilities;
  serviceError?: string;
  refreshPlatform: () => Promise<void>;
  reconnectPlatform: () => Promise<void>;
  requestAi: (
    task: "plan" | "vision" | "mask" | "edit", label: string, signal: AbortSignal, image?: string,
  ) => Promise<AiConfig | null>;
  setService: (mode: ServiceMode, quality: Quality, dev?: AiConfig) => void;
  theme: "dark" | "light";
  toolMode: "select" | "pan";
  toast: string | null;
  toastAction: { label: string; onClick: () => void } | null;
  renamingNodeId: number | null;
  hoveredEdge: { id: string; from: number; to: number } | null;
  selectedDirections: SelectedDirectionRef[];
  selectedLayer: SelectedLayerRef | null;
  past: Snapshot[];
  future: Snapshot[];

  selectNode: (id: number | null, multi?: boolean) => void;
  setSelectedIds: (ids: number[]) => void;
  selectDirectionTarget: (nodeId: number, directionId: string, multi?: boolean) => void;
  selectLayerTarget: (nodeId: number, directionId: string | undefined, layer: LayerKey) => void;
  clearSubSelection: () => void;
  clearCommandScope: () => void;
  applyLayerCommand: (
    nodeId: number,
    directionId: string | undefined,
    layer: LayerKey,
    expectedFingerprint: string,
    phrase: string,
  ) => { ok: boolean; stale?: boolean };
  applyDirectionColorCommand: (
    nodeId: number,
    directionId: string | undefined,
    phrase: string,
  ) => boolean;
  applyBriefCommand: (briefId: number, phrase: string) => Promise<void>;
  setRenamingNodeId: (id: number | null) => void;
  setHoveredEdge: (edge: { id: string; from: number; to: number } | null) => void;
  clearHoveredEdge: (id: string) => void;
  createMoodboardFromAssets: (assetIds: number[], defaultName?: string) => number | null;
  toggleMoodboardCollapse: (boardId: number) => void;
  ungroupMoodboard: (boardId: number) => void;
  connectMoodboardToExplore: (boardId: number) => void;
  selectGroup: (groupId: string | null) => void;
  createCanvasGroup: (nodeIds: number[], defaultName?: string) => string | null;
  ungroupCanvasGroup: (groupId: string) => void;
  renameCanvasGroup: (groupId: string, name: string) => void;
  toggleCanvasGroupCollapse: (groupId: string) => void;
  moveCanvasGroup: (groupId: string, nextX: number, nextY: number) => void;
  duplicateCanvasGroup: (groupId: string) => string | null;
  openEditor: (id: number) => void;
  closeEditor: () => void;
  setSettingsOpen: (open: boolean) => void;
  updateAiConfig: (cfg: AiConfig) => void;
  updateNode: (id: number, patch: Partial<CanvasNode>, toastMsg?: string) => void;
  duplicateNode: (id: number) => void;
  copySelectedNodes: () => boolean;
  pasteCopiedNodes: () => number[];
  hasCopiedNodes: () => boolean;
  toggleTheme: () => void;
  setToolMode: (mode: "select" | "pan") => void;
  moveNode: (id: number, x: number, y: number) => void;
  moveNodesBatch: (updates: Array<{ id: number; x: number; y: number }>) => void;
  pushUndoSnapshot: () => void;
  connectNodes: (fromId: number, toId: number, dimension?: DnaDimension) => boolean;
  transplantDnaToAsset: (fromId: number, targetAssetId: number, dimension: DnaDimension) => number | null;
  selectEditDirection: (id: number, label: string) => void;
  setExploreImageRole: (from: number, to: number, role: "main" | "reference") => void;
  removeEdge: (fromId: number, toId: number, dimension?: DnaDimension) => void;
  setPan: (pan: [number, number]) => void;
  setViewportState: (pan: [number, number], scale: number) => void;
  zoomBy: (factor: number) => void;
  fitView: (vw: number, vh: number) => void;
  toggleDrawer: (open?: boolean, tab?: "nodes" | "assets" | "techniques") => void;
  setDrawerTab: (tab: "nodes" | "assets" | "techniques") => void;
  focusPromptBar: () => void;
  showToast: (msg: string) => void;

  adoptMutation: (id:number, index:number, token?:string)=>Promise<void>;
  attachImageSource: (id: number, file: File) => Promise<void>;
  applyMaterial: (id: number, method: "local" | "ai", confirmation?: string) => Promise<void>;
  uploadAssetImage: (nodeId: number, file: File) => Promise<void>;
  toggleAssetDimension: (nodeId: number, dim: BorrowDimension) => void;
  updateAssetDnaTrait: (nodeId: number, dim: DnaDimension, patch: Partial<DnaTraitOverride>) => void;
  extractPaletteFromAsset: (assetId: number, colors?: string[], lockColor?: string) => void;
  extractDnaFromAsset: (assetId: number) => void;
  updateAssetPalette: (assetId: number, colors: string[], lockColor?: string) => void;
  applyAssetImageTransform: (
    assetId: number,
    nextDataUrl: string,
    label: string,
    ratioLabel?: string,
  ) => Promise<void>;
  startExploreFromAsset: (assetId: number) => void;
  updatePaletteColors: (
    id: number,
    patch: { name?: string; colors?: string[]; lockColor?: string; lockedColors?: string[] },
    toastMsg?: string,
  ) => void;
  shufflePaletteNode: (id: number) => void;
  branchPaletteDirections: (id: number, instruction: string, count: number) => void;
  applyPaletteToExplore: (id: number) => void;
  importImages: (files: File[], target: DropTarget) => Promise<void>;
  insertImages: (images: ImageInput[], target: DropTarget, failed?: string[]) => void;
  toggleGene: (id: number) => void;
  selectIdea: (id: number, idea: string) => void;
  updateBriefText: (id: number, text: string) => void;
  lockBriefFacts: (id: number) => void;
  setBriefFact: (id: number, key: keyof NonNullable<CanvasNode["lockedFacts"]>, value?: string) => void;
  attachBriefDocument: (id: number, file: File) => Promise<void>;
  removeBriefDocument: (id: number) => void;
  organizeBrief: (id: number) => Promise<void>;
  adoptBriefSuggestion: (id: number) => void;
  dismissBriefSuggestion: (id: number) => void;
  restoreBriefOriginal: (id: number) => void;
  lockBriefSnippet: (id: number, snippet: string) => void;
  unlockBriefSnippet: (id: number, snippet: string) => void;
  polishBrief: (id: number, style?: BriefPolishStyle, snippet?: string) => Promise<void>;
  wireBrief: (id: number, useMemory?: boolean, automatic?: boolean, bindings?: (number | undefined)[] | {
    planningImages: number[]; fixedBindings?: (number | undefined)[]; manual?: boolean; fork?: boolean; mainId?: number;
  } | false, localOnly?: boolean) => void;
  saveProjectDna: (id?: number) => void;
  rateDirection: (nodeId: number, directionId: string, reason: import("../core/agentAssist.ts").Feedback) => void;
  startExploreFromBrief: (id: number) => void;
  setMixSelection: (id: number, kind: "borrow" | "keep", idx: number) => void;
  clearCrossMix: () => void;
  composeCrossBranchMix: () => void;
  retryDirectionSlot: (genNodeId: number, dirIdx: number, missing?: boolean) => Promise<void>;
  inlineEditDirectionTitle: (genNodeId: number, dirIdx: number, nextTitle: string) => void;
  snapDirectionToLockedPalette: (genNodeId: number, dirIdx: number) => void;
  updateGenerateConstraint: (
    nodeId: number,
    patch: {
      typography?: ArtworkSpec["typography"];
      mode?: ExploreMode;
      visualTarget?: VisualTarget;
      frameMode?: CanvasNode["frameMode"];
      ratio?: string;
      layouts?: string[];
      note?: string;
      exploreDimension?: CanvasNode["exploreDimension"];
      divergence?: CanvasNode["divergence"];
      breedConfig?: CanvasNode["breedConfig"];
      avoid?: string;
      directionCount?: number;
      upstreamDirectionLabel?: string;
    },
  ) => void;
  cancelExplore: (nodeId: number) => void;
  runMix: (nodeId: number) => Promise<void>;
  extractPaletteFromDirection: (genNodeId: number, dirIdx: number) => void;
  promoteDirectionToAsset: (genNodeId: number, dirIdx: number) => void;
  analyzeDna: (id: number) => Promise<void>;
  decomposeAsset: (id: number | number[], options?: { spawnNodes?: boolean; auto?: boolean }) => Promise<void>;
  cutoutAssetSubject: (id: number, options?: { spawnNode?: boolean }) => Promise<string | null>;
  applyDeconstructIntent: (id: number, intent: DeconstructIntent) => Promise<void>;
  runExplore: (
    nodeId: number,
    trigger?: "start" | "request" | "automatic" | "local-preview",
    pending?: Snapshot & {
      selectedIds: number[];
      onAccepted?: () => void;
      onRejected?: (reason: string) => void;
    },
  ) => Promise<void>;
  createEditCopy: (sourceId: number) => number | null;
  adoptToEdit: (genNodeId: number, overrideIdx?: number) => void;
  createMatrixFromMix: (mixNodeId: number) => number | null;
  adoptMatrixCellToEdit: (genNodeId: number, cellId: string) => number | null;
  runMatrixCells: (
    genNodeId: number,
    cellIds?: string[],
    options?: { forceRegenerate?: boolean },
  ) => Promise<void>;
  retryMatrixCell: (genNodeId: number, cellId: string) => Promise<void>;
  reconcileMatrixPendingCells: (genNodeId: number) => Promise<void>;
  branchDirection: (nodeId: number, dirIdx: number, axis?: CanvasNode["exploreDimension"], position?: { x: number; y: number }) => void;
  review: DirectionItem[] | null;
  closeReview: () => void;
  exportNodeImage: (
    nodeId: number,
    format: "png" | "svg" | "copy",
    index?: number,
    draft?: CanvasNode,
  ) => Promise<void>;
  exportReviewBoard: (genNodeId?: number) => Promise<void>;
  exportPalette: (nodeId?: number) => void;
  addNode: (kind: import("@core/graph.ts").AddEntry, x?: number, y?: number, fromStart?: boolean | "desktop") => number;
  createFromSources: (kind: "mutation" | "material" | "mix" | "mockup", sourceIds: number[]) => number | undefined;
  addNodeConnected: (fromId: number, kind: Kind, x: number, y: number, dimension?: DnaDimension) => number;
  applyTechnique: (techniqueId: string, fromStart?: boolean) => void;
  saveCurrentAsTechnique: (genNodeId?: number) => void;
  importRecipeFile: (file: File) => Promise<void>;
  hydrateFromStorage: () => Promise<void>;
  openProject: (projectId: string, fallbackName?: string) => Promise<void>;
  setProjectName: (name: string) => void;
  quickExploreFromPrompt: (
    phrase: string,
    choice?: TaskChoice,
    onAccepted?: () => void,
    onRejected?: (reason: string) => void,
  ) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  exportRecipe: () => void;
  resetExample: () => void;
}

// Shared lifetime and atomic commits belong to the store. Action modules never
// create additional stores, history stacks, timers, or approval queues.
export interface ActionContext {
  get: () => CanvasState;
  set: (patch: Partial<CanvasState> | ((s: CanvasState) => Partial<CanvasState>)) => void;
  pushHistory: (beforeRun?: CanvasNode) => Partial<CanvasState>;
  notify: (message: string, action?: { label: string; onClick: () => void }) => void;
  begin: (id: number) => AbortSignal;
  cancel: (id: number) => void;
  jobs: Map<number, AbortController>;
  fileReads: Map<number, symbol>;
  getRevision: () => number;
  flushWorkspace: () => Promise<void>;
  approve: (
    photos: ReferencePhoto[], signal: AbortSignal, model: string,
    estimate: number | undefined, options: ApprovalOptions,
  ) => Promise<ReferencePhoto[] | null>;
  exploreTarget: (id: number) => CanvasEdge | null | undefined;
  afterQuickConnect: (id: number) => void;
  scheduleDownstreamExplore: (ids: number[], autoRefresh?: boolean) => void;
}

import {
  capabilities,
  preferences,
  savePreferences,
  effectiveConfig,
  quote,
  qualityNames,
  type Capabilities,
  type Quality,
  type ServiceMode,
} from "@core/platform.ts";
import {
  canFollowEdit,
  editInputChanged,
  snapshotOrigin,
  syncEditInputs,
} from "@core/editInputs.ts";
import { create } from "zustand";
import {
  analyzeImageWithVlm,
  imageRoute,
  generateDirectionsWithAi,
  generateImageWithAi,
  generateImages,
  loadAiConfig,
  saveAiConfig,
  type AiConfig,
} from "@core/aiClient.ts";
import {
  exportArtworkAsPng,
  exportArtworkAsSvg,
  exportPaletteJson,
  copyArtworkSvg,
} from "@core/exportImage.ts";
import { connection, downstream, NODE_META } from "@core/graph.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import {
  settledNodes,
  loadWorkspaceFromIndexedDb,
  saveWorkspaceToIndexedDb,
} from "@core/persistence.ts";
import type {
  ArtworkSpec,
  ExploreMode,
  IconColorMode,
  VisualTarget,
  VisualTreatment,
} from "@core/posterSvg.ts";
import {
  decodeConfiguration,
  buildRecipeFile,
  downloadRecipeJson,
  parseRecipeJson,
} from "@core/recipe.ts";
import type {
  BorrowDimension,
  CanvasEdge,
  CanvasNode,
  CrossMixState,
  DirectionItem,
  Kind,
  TechniqueItem,
} from "@core/types.ts";
import {
  collectUpstreamNodes,
  inferExploreMode,
  isIconColorRepairIntent,
  chooseNode,
  sourceImage,
  freeSlot,
} from "./graphHelpers.ts";
import {
  CONCEPT_INFO,
  createInitialGraph,
  migrateExample,
  DEFAULT_TECHNIQUES,
  ICON_COLOR_INFO,
  LAYOUT_MAP,
  VISUAL_TREATMENT_INFO,
  type Snapshot,
} from "./initialGraph.ts";

import type { Collection } from "@core/assetStorage.ts";
import {
  boardItems,
  boardPatch,
  appendToBoard,
  readImages,
  referencePlan,
  type DropTarget,
  type ImageInput,
  type ReferencePhoto,
} from "@core/references.ts";
import {
  captureDirection,
  mixArtwork,
  planLayouts,
  sourceLabel as versionLabel,
} from "@core/directions.ts";
import {
  visualPlan,
  visualRequest,
  treatments,
  editScope,
  editSource,
  explicitLayer,
  mainAsset,
  requestedColor,
  resolveTask,
  imageInstruction,
  type EditScope,
  type EditSession,
  type TaskChoice,
} from "@core/imageTask.ts";
import { recordVersion, restoreVersion } from "@core/versions.ts";
import { briefSummary, extractBriefFacts } from "@core/briefFacts.ts";
import { checkQuality, type QualityReport } from "@core/imageQuality.ts";
interface CanvasState {
  viewVersion: (id: number, version: number) => void;
  imageEdit: EditSession | null;
  openImageEdit: (
    sourceId: number,
    instruction?: string,
    directionId?: string,
    scope?: EditScope,
  ) => void;
  closeImageEdit: () => void;
  saveImageEdit: (
    session: EditSession,
    image: string,
    size: [number, number],
    remote: boolean,
    quality?: QualityReport,
  ) => void;
  approval: {
    id: number;
    photos: ReferencePhoto[];
    model: string;
    estimate?: number;
    fullImage?: boolean;
    resolve: (allow: boolean, chosen?: number[]) => void;
  } | null;
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  drawerOpen: boolean;
  drawerTab: "nodes" | "techniques";
  techniques: TechniqueItem[];
  collections: Collection[];
  saveCollection: (id: number) => void;
  removeCollection: (id: string) => void;
  restoreCollection: (id: string, x: number, y: number) => void;
  crossMix: CrossMixState;
  hydrated: boolean;
  loading: boolean;
  promptFocusTick: number;
  editingNodeId: number | null;
  pendingEdit: (CanvasNode & { parentId: number }) | null;
  saveError: string | null;
  settingsOpen: boolean;
  aiConfig: AiConfig;
  developerConfig: AiConfig;
  serviceMode: ServiceMode;
  quality: Quality;
  service?: Capabilities;
  serviceError?: string;
  refreshPlatform: () => Promise<void>;
  setService: (mode: ServiceMode, quality: Quality, dev?: AiConfig) => void;
  theme: "dark" | "light";
  toolMode: "select" | "pan";
  toast: string | null;
  past: Snapshot[];
  future: Snapshot[];

  selectNode: (id: number | null, multi?: boolean) => void;
  setSelectedIds: (ids: number[]) => void;
  openEditor: (id: number) => void;
  closeEditor: () => void;
  setSettingsOpen: (open: boolean) => void;
  updateAiConfig: (cfg: AiConfig) => void;
  updateNode: (id: number, patch: Partial<CanvasNode>, toastMsg?: string) => void;
  duplicateNode: (id: number) => void;
  toggleTheme: () => void;
  setToolMode: (mode: "select" | "pan") => void;
  moveNode: (id: number, x: number, y: number) => void;
  moveNodesBatch: (updates: Array<{ id: number; x: number; y: number }>) => void;
  pushUndoSnapshot: () => void;
  connectNodes: (fromId: number, toId: number) => boolean;
  selectEditDirection: (id: number, label: string) => void;
  removeEdge: (fromId: number, toId: number) => void;
  setPan: (pan: [number, number]) => void;
  setViewportState: (pan: [number, number], scale: number) => void;
  zoomBy: (factor: number) => void;
  fitView: (vw: number, vh: number) => void;
  toggleDrawer: (open?: boolean, tab?: "nodes" | "techniques") => void;
  setDrawerTab: (tab: "nodes" | "techniques") => void;
  focusPromptBar: () => void;
  showToast: (msg: string) => void;

  uploadAssetImage: (nodeId: number, file: File) => Promise<void>;
  toggleAssetDimension: (nodeId: number, dim: BorrowDimension) => void;
  importImages: (files: File[], target: DropTarget) => Promise<void>;
  insertImages: (images: ImageInput[], target: DropTarget, failed?: string[]) => void;
  toggleGene: (id: number) => void;
  selectIdea: (id: number, idea: string) => void;
  setMixSelection: (id: number, kind: "borrow" | "keep", idx: number) => void;
  clearCrossMix: () => void;
  composeCrossBranchMix: () => void;
  retryDirectionSlot: (genNodeId: number, dirIdx: number) => Promise<void>;
  inlineEditDirectionTitle: (genNodeId: number, dirIdx: number, nextTitle: string) => void;
  updateGenerateConstraint: (
    nodeId: number,
    patch: {
      typography?: ArtworkSpec["typography"];
      mode?: ExploreMode;
      visualTarget?: VisualTarget;
      frameMode?: CanvasNode["frameMode"];
      ratio?: string;
      layouts?: string[];
    },
  ) => void;
  promoteDirectionToAsset: (genNodeId: number, dirIdx: number) => void;
  decomposeAsset: (id: number) => Promise<void>;
  runExplore: (
    nodeId: number,
    automatic?: boolean,
    pending?: Snapshot & { selectedIds: number[]; onAccepted?: () => void },
  ) => Promise<void>;
  adoptToEdit: (genNodeId: number, overrideIdx?: number) => void;
  branchDirection: (nodeId: number, dirIdx: number) => void;
  review: DirectionItem[] | null;
  closeReview: () => void;
  exportNodeImage: (
    nodeId: number,
    format: "png" | "svg" | "copy",
    index?: number,
  ) => Promise<void>;
  exportReviewBoard: (genNodeId?: number) => Promise<void>;
  exportPalette: (nodeId?: number) => void;
  addNode: (kind: Kind, x?: number, y?: number) => number;
  addNodeConnected: (fromId: number, kind: Kind, x: number, y: number) => number;
  applyTechnique: (techniqueId: string) => void;
  saveCurrentAsTechnique: (genNodeId?: number) => void;
  importRecipeFile: (file: File) => Promise<void>;
  hydrateFromStorage: () => Promise<void>;
  quickExploreFromPrompt: (phrase: string, choice?: TaskChoice, onAccepted?: () => void) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  exportRecipe: () => void;
  resetExample: () => void;
}

const clone = <T>(v: T): T => structuredClone(v);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
// User constraints limit the set. Image analysis only ranks the available layouts.
function allowedLayouts(gen: CanvasNode, layout?: CanvasNode, suggested?: string[]) {
  const locked = gen.layouts?.length ? gen.layouts : layout?.layouts;
  const keys = (locked?.length ? locked : (suggested ?? []))
    .map((name) => LAYOUT_MAP[name])
    .filter((key): key is ArtworkSpec["layout"] => !!key);
  if (!locked?.length || !keys.length) keys.push(...Object.values(LAYOUT_MAP));
  return [...new Set(keys)];
}

// Freeze the task, model and upper bound before asking for consent.
// Managed visual runs send just the source, without a separate text planning call.
function canvasRequest(
  base: AiConfig,
  refs: ReferencePhoto[],
  visual: boolean,
  img?: string,
  extend = false,
  count = 1,
) {
  const p = base.platform;
  if (!p || !base.enabled) return { cfg: base, photos: refs, label: "", directImage: false };
  if (visual) {
    const { offer, label, cost } = quote(p, extend ? "extend" : img ? "edit" : "generate", count);
    const photos = img ? [{ image: img, scope: "编辑主图", required: true }] : [];
    return {
      cost,
      cfg: { ...base, model: offer.model },
      photos,
      label: label + " · " + count + " 张",
      directImage: true,
    };
  }
  if (!p.routes.vision && !p.routes.plan)
    return { cfg: { ...base, enabled: false }, photos: [], label: "", directImage: false };
  const planTask =
    p.routes.vision && (refs.length || !p.routes.plan) ? ("vision" as const) : ("plan" as const);
  const { offer, label, cost } = quote(p, planTask);
  return {
    cost,
    cfg: { ...base, model: offer.model, platform: { ...p, planTask } },
    photos: planTask === "vision" ? refs : [],
    label,
    directImage: false,
  };
}

const autoRefreshTimers = new Map<number, ReturnType<typeof setTimeout>>();

export const useCanvasStore = create<CanvasState>((commit, get) => {
  // Update previews atomically with their inputs, including undo, hydration and asynchronous results.
  const set = (update: Partial<CanvasState> | ((state: CanvasState) => Partial<CanvasState>)) =>
    commit((state) => {
      const patch = typeof update === "function" ? update(state) : update;
      if (patch === state || (!patch.nodes && !patch.edges)) return patch;
      const nodes = patch.nodes ?? state.nodes;
      const synced = syncEditInputs(nodes, patch.edges ?? state.edges);
      return synced === nodes ? patch : { ...patch, nodes: synced };
    });
  const initial = createInitialGraph();
  const developerConfig = loadAiConfig();
  const pref = preferences(developerConfig);
  let refreshing: Promise<void> | undefined;

  // Keep requests and delayed refreshes outside the persisted document.
  const jobs = new Map<number, AbortController>();
  const cancel = (id: number) => {
    jobs.get(id)?.abort();
    jobs.delete(id);
    clearTimeout(autoRefreshTimers.get(id));
    autoRefreshTimers.delete(id);
  };
  const begin = (id: number) => {
    cancel(id);
    const controller = new AbortController();
    jobs.set(id, controller);
    return controller.signal;
  };
  let revision = 0;
  let approvalId = 0;
  const approve = (
    photos: ReferencePhoto[],
    signal: AbortSignal,
    model: string,
    estimate?: number,
    fullImage = false,
  ) => {
    get().approval?.resolve(false);
    return new Promise<ReferencePhoto[] | null>((done) => {
      const abort = () => resolve(false);
      const resolve = (allow: boolean, chosen?: number[]) => {
        signal.removeEventListener("abort", abort);
        if (get().approval?.resolve === resolve) set({ approval: null });
        done(
          allow && !signal.aborted
            ? photos.filter((p, i) => p.required || !chosen || chosen.includes(i))
            : null,
        );
      };
      signal.addEventListener("abort", abort, { once: true });
      set({ approval: { id: ++approvalId, photos, model, estimate, fullImage, resolve } });
    });
  };
  const cancelAll = () => {
    revision++;
    for (const id of jobs.keys()) cancel(id);
    for (const id of autoRefreshTimers.keys()) cancel(id);
  };
  const pushHistory = (beforeRun?: CanvasNode) => {
    const { nodes, edges, past } = get();
    // Undo the completed run without undoing a move or another edit made while it was pending.
    const previous = beforeRun
      ? nodes.map((n) =>
          n.id === beforeRun.id
            ? {
                ...n,
                mode: beforeRun.mode,
                status: beforeRun.status,
                runMessage: beforeRun.runMessage,
              }
            : n,
        )
      : nodes;
    return {
      past: [...past.slice(-39), { nodes: settledNodes(previous), edges }],
      future: [] as Snapshot[],
    };
  };

  const failRun = (id: number, reason: string) => {
    jobs.delete(id);
    const gen = get().nodes.find((n) => n.id === id);
    const model = get().aiConfig.model;
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              status: "stale",
              stale: true,
              runMessage: undefined,
              lastRunMeta: { engine: "fallback", model, error: reason },
            }
          : n,
      ),
    }));
    notify(reason + (gen?.directions?.length ? "，已保留上次结果" : "，未生成新稿"));
  };
  const notify = (msg: string) => {
    clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = setTimeout(() => set({ toast: null }), 3400);
  };

  /**
   * 上游输入源变化时：
   * - 纯本地模式（零延迟零费用）：自动防抖刷新下游「探索」节点；
   * - 云端模型已开启时：仅标记下游「待更新」，由用户确认后再点一次生成，避免连线/勾选时误烧 API。
   */
  const scheduleDownstreamExplore = (changedNodeIds: number[]) => {
    const { nodes, edges, aiConfig } = get();
    const targetGenIds = new Set<number>();
    for (const cid of changedNodeIds) {
      const node = nodes.find((n) => n.id === cid);
      if (node?.kind === "generate") {
        targetGenIds.add(cid);
      }
      for (const did of downstream(edges, cid)) {
        const dnode = nodes.find((n) => n.id === did);
        if (dnode?.kind === "generate") {
          targetGenIds.add(did);
        }
      }
    }
    if (!targetGenIds.size) return;

    for (const id of targetGenIds) cancel(id);
    set((s) => ({
      nodes: s.nodes.map((n) =>
        targetGenIds.has(n.id) ? { ...n, stale: true, status: "stale", runMessage: undefined } : n,
      ),
    }));
    if (aiConfig.enabled) return;
    for (const gid of targetGenIds) {
      const timer = setTimeout(() => {
        autoRefreshTimers.delete(gid);
        if (!get().aiConfig.enabled) void get().runExplore(gid, true);
      }, 240);
      autoRefreshTimers.set(gid, timer);
    }
  };

  return {
    projectName: "月球漫游",
    imageEdit: null,
    openImageEdit: (sourceId, instruction = "", directionId, scope) => {
      const node = get().nodes.find((n) => n.id === sourceId);
      const image = node && editSource(node, directionId);
      if (!image || !node) return notify("请选择可用的原图或已有图片方向");
      set({
        imageEdit: {
          sourceId,
          directionId,
          image,
          name: node.name || "画布图片 #" + sourceId,
          instruction,
          scope: scope ?? editScope(instruction),
        },
        pendingEdit: null,
        editingNodeId: null,
      });
    },
    closeImageEdit: () => set({ imageEdit: null }),
    viewVersion: (id, version) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id);
      if (
        !target ||
        !target.versions?.[version - 1] ||
        target.currentVersion === version ||
        target.status === "running"
      )
        return;
      cancel(id);
      set({
        ...pushHistory(),
        nodes: nodes.map((n) => (n === target ? restoreVersion(n, version) : n)),
        selectedIds: [id],
      });
      notify("已回到版本 " + version + "，继续修改将创建分支");
    },
    saveImageEdit: (session, image, size, remote, quality) => {
      const { nodes, edges, imageEdit } = get();
      const parent = nodes.find((n) => n.id === session.sourceId);
      if (session !== imageEdit) return;
      if (!parent || editSource(parent, session.directionId) !== session.image)
        return notify("原图已变化，请重新开始修图");
      if (
        !image.startsWith("data:image/png;base64,") ||
        !size.every((v) => v > 0 && Number.isSafeInteger(v))
      )
        return notify("图片无效，已保留原稿");
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const x = parent.x + parent.width + 72;
      const y = Math.max(
        parent.y,
        ...nodes.filter((n) => Math.abs(n.x - x) < 280).map((n) => n.y + 490),
      );
      const artwork: ArtworkSpec = {
        mode: "visual",
        nativeSize: size,
        quality,
        isAiGeneratedImage: remote,
        image,
        ratio: size.join(":"),
        layout: "hero",
        bg: "#161615",
        fg: "#FFFFFF",
        accent: "#8B74FF",
        colors: [],
        title: "",
        sub: "",
        badge: "",
        cta: "",
        idea: "",
      };
      const copy: CanvasNode = {
        id,
        kind: "edit",
        x,
        y,
        width: 280,
        artwork,
        status: "ready",
        reason: (remote ? "模型编辑" : "本机调整") + " · 来自 #" + parent.id,
        origins: snapshotOrigin(parent, nodes, session.directionId),
      };
      set({
        ...pushHistory(),
        nodes: [
          ...nodes,
          recordVersion(
            parent.kind === "edit" && parent.artwork?.mode === "visual"
              ? parent
              : {
                  ...copy,
                  reason: "原图",
                  artwork: {
                    ...artwork,
                    image: session.image,
                    quality: undefined,
                    isAiGeneratedImage: false,
                  },
                },
            copy,
            remote ? "模型修图" : "本机调整",
          ),
        ],
        edges: parent.kind === "edit" ? edges : [...edges, { from: parent.id, to: id }],
        selectedIds: [id],
        imageEdit: null,
      });
      notify("已保存独立图片副本，原图保留");
    },
    approval: null,
    nodes: initial.nodes,
    edges: initial.edges,
    selectedIds: [6],
    pan: [64, 48],
    scale: 0.72,
    drawerOpen: false,
    drawerTab: "nodes",
    collections: [],
    saveCollection: (id) => {
      const { nodes, collections } = get();
      const n = nodes.find((node) => node.id === id);
      if (!n || !(n.kind === "style" || n.kind === "asset")) return;
      const items =
        n.kind === "style"
          ? boardItems(n)
          : n.image
            ? [
                {
                  image: n.image,
                  name: n.name,
                  dimensions: n.dimensions,
                  analyzedColors: n.analyzedColors,
                  analyzedLock: n.analyzedLock,
                  analyzedLayouts: n.analyzedLayouts,
                  analyzedPaletteName: n.analyzedPaletteName,
                  analyzedRatio: n.analyzedRatio,
                  analyzedSize: n.analyzedSize,
                  analyzedMoodTags: n.analyzedMoodTags,
                },
              ]
            : [];
      if (!items.length) return notify("请先添加图片");
      const entry = {
        id: crypto.randomUUID(),
        name: n.name || "本机收藏",
        board: n.kind === "style",
        items,
        tags: n.tags,
        strength: n.strength,
      };
      set({ collections: [entry, ...collections], drawerOpen: true, drawerTab: "nodes" });
      notify("已加入本机收藏，原图不随配方导出");
    },
    removeCollection: (id) =>
      set((s) => ({ collections: s.collections.filter((c) => c.id !== id) })),
    restoreCollection: (id, x, y) => {
      const { collections, nodes } = get();
      const entry = collections.find((c) => c.id === id);
      if (!entry) return;
      if (!entry.board) return get().insertImages(entry.items, { x, y });
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const board: CanvasNode = {
        id: newId,
        x,
        y,
        width: 260,
        kind: "style",
        name: entry.name,
        ...boardPatch(entry.items),
        tags: entry.tags,
        strength: entry.strength,
      };
      set({ ...pushHistory(), nodes: [...nodes, board], selectedIds: [newId], drawerOpen: false });
    },
    techniques: DEFAULT_TECHNIQUES,
    crossMix: {},
    hydrated: false,
    loading: false,
    promptFocusTick: 0,
    editingNodeId: null,
    pendingEdit: null,
    saveError: null,
    settingsOpen: false,
    aiConfig: effectiveConfig(pref.mode, pref.quality, developerConfig),
    developerConfig,
    serviceMode: pref.mode,
    quality: pref.quality,
    refreshPlatform: () => {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        let service: Capabilities | undefined, serviceError: string | undefined;
        try {
          service = await capabilities();
        } catch {
          serviceError = "暂时无法连接平台，仍可使用本机工具";
        }
        const { serviceMode, quality, developerConfig } = get();
        set({
          service,
          serviceError,
          ...(serviceMode === "smart"
            ? { aiConfig: effectiveConfig(serviceMode, quality, developerConfig, service) }
            : {}),
        });
      })().finally(() => {
        refreshing = undefined;
      });
      return refreshing;
    },
    setService: (serviceMode, quality, dev) => {
      cancelAll();
      const { service, nodes } = get();
      const developerConfig = dev ? { ...dev, platform: undefined } : get().developerConfig;
      const stored = !dev || saveAiConfig(developerConfig);
      const saved = savePreferences(serviceMode, quality);
      const aiConfig = effectiveConfig(serviceMode, quality, developerConfig, service);
      set({ developerConfig, serviceMode, quality, aiConfig, nodes: settledNodes(nodes) });
      if (!stored || !saved) return notify("配置已生效，但无法保存到浏览器，请检查存储权限");
      notify(
        serviceMode === "smart"
          ? "智能选择 · " + qualityNames[quality] + (aiConfig.enabled ? "" : " · 当前使用本机处理")
          : aiConfig.enabled
            ? "已启用开发者模型（" + aiConfig.model + "）"
            : "已切换为本机处理",
      );
    },
    theme: "dark",
    toolMode: "select",
    toast: null,
    past: [],
    future: [],

    selectNode: (id, multi = false) =>
      set((s) => {
        if (id === null) return { selectedIds: [] };
        if (!multi) return { selectedIds: [id] };
        return {
          selectedIds: s.selectedIds.includes(id)
            ? s.selectedIds.filter((i) => i !== id)
            : [...s.selectedIds, id],
        };
      }),

    setSelectedIds: (ids) =>
      set((s) => {
        if (s.selectedIds.length === ids.length && s.selectedIds.every((id, i) => id === ids[i])) {
          return s;
        }
        return { selectedIds: ids };
      }),

    openEditor: (id) => {
      const item = get().nodes.find((n) => n.id === id);
      if (item?.kind === "edit" && !item.artwork) return notify("请先连接有结果的探索卡或参考图");
      if (item?.artwork?.mode === "visual" && item.artwork.image) return get().openImageEdit(id);
      set({ editingNodeId: id, pendingEdit: null, selectedIds: [id] });
    },

    closeEditor: () => set({ editingNodeId: null, pendingEdit: null }),

    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    updateAiConfig: (cfg) => get().setService("developer", get().quality, cfg),

    updateNode: (id, patch, toastMsg) => {
      const { pendingEdit, nodes, edges } = get();
      if (pendingEdit?.id === id) {
        const { parentId: parent, ...draft } = pendingEdit;
        if (!nodes.some((n) => n.id === parent && n.kind === "generate"))
          return notify("来源节点已删除，请重新选择方向");
        const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        set({
          ...pushHistory(),
          nodes: [
            ...nodes,
            {
              ...draft,
              artwork: patch.artwork ?? draft.artwork,
              reason: patch.reason ?? draft.reason,
              id: newId,
            },
          ],
          edges: [...edges, { from: parent, to: newId }],
          selectedIds: [newId],
          editingNodeId: null,
          pendingEdit: null,
        });
      } else {
        const target = nodes.find((n) => n.id === id);
        if (!target) return;
        if (target.kind === "edit" && patch.artwork && editInputChanged(patch, target))
          return notify("预览方向已变化，未覆盖当前稿件，请重新打开编辑");
        cancel(id);
        set({
          ...pushHistory(),
          nodes: nodes.map((n) =>
            n.id === id
              ? n.kind === "edit" && patch.artwork
                ? recordVersion(
                    n,
                    {
                      ...n,
                      ...patch,
                      stale: false,
                      status: "ready",
                      editLink: undefined,
                      origins: n.origins ?? snapshotOrigin(n, nodes),
                      reason:
                        n.editLink && (!patch.reason || patch.reason === n.reason)
                          ? "已保存独立编辑稿"
                          : (patch.reason ?? n.reason),
                    },
                    "图层修改",
                  )
                : { ...n, ...patch }
              : n,
          ),
        });
        if (target.kind !== "edit") scheduleDownstreamExplore([id]);
      }
      if (toastMsg) notify(toastMsg);
    },

    duplicateNode: (id) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id);
      if (!target) return;
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const copy: CanvasNode = {
        ...settledNodes([target])[0]!,
        ...(target.editLink
          ? { editLink: undefined, origins: snapshotOrigin(target, nodes), reason: "独立副本" }
          : {}),
        id: newId,
        x: target.x + 36,
        y: target.y + 42,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, copy],
        selectedIds: [newId],
      });
      notify(`已复制「${NODE_META[target.kind].label}」节点`);
    },

    toggleTheme: () =>
      set((s) => {
        const next = s.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        document.documentElement.classList.toggle("dark", next === "dark");
        return { theme: next };
      }),

    setToolMode: (toolMode) => set({ toolMode }),

    moveNode: (id, x, y) =>
      commit((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      })),

    moveNodesBatch: (updates) => {
      if (!updates.length) return;
      const map = new Map(updates.map((u) => [u.id, u]));
      commit((s) => ({
        nodes: s.nodes.map((n) => {
          const u = map.get(n.id);
          return u ? { ...n, x: Math.round(u.x), y: Math.round(u.y) } : n;
        }),
      }));
    },

    pushUndoSnapshot: () => set(() => pushHistory()),

    selectEditDirection: (id, label) => {
      const { nodes } = get();
      const edit = nodes.find((n) => n.id === id);
      const parent = nodes.find((n) => n.id === edit?.editLink?.sourceId);
      if (
        !edit ||
        !canFollowEdit(edit) ||
        !parent ||
        parent.disabled ||
        parent.kind !== "generate" ||
        !parent.directions?.some((d) => d.label === label) ||
        label === edit.editLink?.label
      )
        return;
      set({
        ...pushHistory(),
        nodes: nodes.map((n) =>
          n === edit ? { ...n, editLink: { sourceId: parent.id, label } } : n,
        ),
        selectedIds: [id],
      });
    },

    connectNodes: (fromId, toId) => {
      const { nodes, edges } = get();
      const check = connection(nodes, edges, fromId, toId);
      if ("error" in check && check.error) {
        notify(check.error);
        return false;
      }
      const target = nodes.find((n) => n.id === toId);
      if (target?.kind === "edit" && !canFollowEdit(target)) {
        notify("此卡已保存为独立稿，请连接新的编辑卡，原稿已保留");
        return false;
      }
      const nextEdges = check.replace
        ? edges.filter((e) => !(e.from === check.replace!.from && e.to === check.replace!.to))
        : [...edges];
      nextEdges.push({ from: fromId, to: toId });
      set({
        ...pushHistory(),

        edges: nextEdges,
      });
      const fromNode = nodes.find((n) => n.id === fromId);
      const toNode = nodes.find((n) => n.id === toId);
      if (toNode?.kind === "edit") {
        notify(get().nodes.find((n) => n.id === toId)?.reason || "已连接编辑预览");
      } else if (fromNode && toNode) {
        notify(
          `已连接「${NODE_META[fromNode.kind].label}」→「${NODE_META[toNode.kind].label}」，已更新输入`,
        );
      }
      scheduleDownstreamExplore([toId]);
      return true;
    },

    removeEdge: (fromId, toId) => {
      const { edges } = get();
      if (!edges.some((e) => e.from === fromId && e.to === toId)) return;
      const nextEdges = edges.filter((e) => !(e.from === fromId && e.to === toId));
      set((s) => ({
        ...pushHistory(),

        edges: nextEdges,
      }));
      notify("已断开连线，已更新下游输入（⌘Z 可撤销）");
      scheduleDownstreamExplore([toId]);
    },

    setPan: (pan) => set({ pan }),

    setViewportState: (pan, scale) => set({ pan, scale }),

    zoomBy: (factor) =>
      set((s) => ({
        scale: Math.min(2.2, Math.max(0.25, Number((s.scale * factor).toFixed(3)))),
      })),

    fitView: (vw, vh) => {
      const { nodes } = get();
      if (!nodes.length) return set({ pan: [0, 0], scale: 1 });
      const topReserve = 84;
      const bottomReserve = 122;
      const leftReserve = 84;
      const rightReserve = 36;
      const minX = Math.min(...nodes.map((n) => n.x));
      const minY = Math.min(...nodes.map((n) => n.y)) - 44;
      const maxX = Math.max(...nodes.map((n) => n.x + n.width));
      const maxY = Math.max(
        ...nodes.map((n) => n.y + (n.kind === "generate" ? 420 : n.kind === "edit" ? 380 : 260)),
      );
      const w = Math.max(300, maxX - minX);
      const h = Math.max(300, maxY - minY);
      const availW = Math.max(240, vw - leftReserve - rightReserve);
      const availH = Math.max(240, vh - topReserve - bottomReserve);
      const scale = Math.max(0.28, Math.min(1.0, availW / w, availH / h));
      const pan: [number, number] = [
        leftReserve + (availW - w * scale) / 2 - minX * scale,
        topReserve + (availH - h * scale) / 2 - minY * scale,
      ];
      set({ pan, scale });
    },

    toggleDrawer: (open, tab) =>
      set((s) => ({
        drawerOpen: open ?? !s.drawerOpen,
        drawerTab: tab ?? s.drawerTab,
      })),

    setDrawerTab: (drawerTab) => set({ drawerTab, drawerOpen: true }),

    focusPromptBar: () => set((s) => ({ promptFocusTick: s.promptFocusTick + 1 })),

    showToast: notify,

    toggleAssetDimension: (nodeId, dim) => {
      set((s) => {
        const affected = downstream(s.edges, nodeId);
        return {
          ...pushHistory(),
          nodes: s.nodes.map((n) => {
            if (n.id === nodeId) {
              const cur = n.dimensions ?? ["palette", "composition", "mood"];
              const next = cur.includes(dim) ? cur.filter((d) => d !== dim) : [...cur, dim];
              return { ...n, dimensions: next };
            }
            if (affected.has(n.id) && n.kind === "generate") {
              return { ...n, stale: true, status: "stale" };
            }
            return n;
          }),
        };
      });
      scheduleDownstreamExplore([nodeId]);
    },

    importImages: async (files, target) => {
      if (!files.length) return;
      const start = revision;
      notify("正在本机提取参考图色板…");
      const { images, failed } = await readImages(files);
      if (start !== revision) return notify("画布已切换，已取消导入");
      get().insertImages(images, target, failed);
    },
    insertImages: (images, target, failed = []) => {
      const { nodes } = get();
      const board =
        "boardId" in target
          ? nodes.find((n) => n.id === target.boardId && n.kind === "style")
          : undefined;
      if ("boardId" in target && !board) return notify("目标情绪板已删除，请重新选择");
      const result = board ? appendToBoard(board, images) : undefined;
      const loose = result?.overflow ?? images;
      const count = (result?.added ?? 0) + loose.length;
      const duplicates = images.length - count;
      const message = [
        count ? "已导入 " + count + " 张参考图" : "",
        board && loose.length ? "超出容量的 " + loose.length + " 张已放到板旁" : "",
        duplicates ? "已跳过 " + duplicates + " 张重复图" : "",
        failed.length ? "读取失败：" + failed.join("、") : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (!count) return notify(message || "请选择图片");
      const first = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const origin = "x" in target ? target : { x: board!.x + board!.width + 32, y: board!.y };
      const additions: CanvasNode[] = loose.map((image, i) => ({
        ...image,
        id: first + i,
        kind: "asset",
        role: "只作参考",
        width: 260,
        x: origin.x + (i % 3) * 288,
        y: origin.y + Math.floor(i / 3) * 470,
      }));
      set({
        ...pushHistory(),
        nodes: [
          ...nodes.map((n) => (n === board && result ? { ...n, ...result.patch } : n)),
          ...additions,
        ],
        selectedIds: board ? [board.id] : additions.map((n) => n.id),
        drawerOpen: false,
      });
      if (board && result?.added) scheduleDownstreamExplore([board.id]);
      notify(message);
    },

    inlineEditDirectionTitle: (genNodeId, dirIdx, nextTitle) => {
      const clean = nextTitle.trim();
      if (get().nodes.find((n) => n.id === genNodeId)?.status === "running") return;
      if (!clean) return;
      if (
        get().nodes.find((n) => n.id === genNodeId)?.directions?.[dirIdx]?.artwork.mode === "visual"
      )
        return;
      cancel(genNodeId);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.directions?.[dirIdx]) return n;
          const nextDirs = n.directions.map((d, idx) =>
            idx === dirIdx
              ? { ...d, version: (d.version ?? 1) + 1, artwork: { ...d.artwork, title: clean } }
              : d,
          );
          return recordVersion(n, { ...n, directions: nextDirs }, "修改标题");
        }),
      }));
      notify(`已就地微调方向标题为「${clean}」`);
    },

    updateGenerateConstraint: (nodeId, patch) => {
      get().updateNode(nodeId, patch.mode ? { ...patch, imageTask: patch.mode } : patch);
    },

    promoteDirectionToAsset: (genNodeId, dirIdx) => {
      const { nodes, edges } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      const dir = gen?.directions?.[dirIdx];
      if (!gen || !dir?.artwork.image) {
        notify("该方向暂无可作为下一轮参考的图像");
        return;
      }
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const targetX = gen.x + gen.width + 72;
      const targetY = freeSlot(nodes, targetX, gen.y + dirIdx * 48, 260);
      const assetNode: CanvasNode = {
        id: newId,
        kind: "asset",
        x: targetX,
        y: targetY,
        width: 260,
        name: `${dir.label} · ${dir.concept}`,
        image: dir.artwork.image,
        role: "作为主图",
        dimensions: ["palette", "composition", "mood"],
        analyzedColors: dir.artwork.colors,
        analyzedSize: dir.artwork.nativeSize,
        analyzedRatio: dir.artwork.ratio,
        analyzedLock: dir.artwork.accent,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, assetNode],
        edges: [...edges],
        selectedIds: [newId],
      });
      notify(`已将方向 ${dir.label} 转为新「参考」节点，可继续拖线进入下一轮迭代`);
    },

    uploadAssetImage: async (nodeId, file) => {
      try {
        const signal = begin(nodeId);
        notify("正在解析图片色彩与视觉基因…");
        const analyzed = await analyzeImageSource(file);
        if (signal.aborted) return;
        set((s) => {
          const updatedNodes = s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  name: analyzed.name,
                  image: analyzed.dataUrl,
                  analyzedColors: analyzed.colors,
                  analyzedLock: analyzed.lockColor,
                  analyzedPaletteName: analyzed.paletteName,
                  analyzedRatio: analyzed.ratio,
                  analyzedSize: [analyzed.width, analyzed.height] as [number, number],
                  analyzedLayouts: analyzed.layouts,
                  analyzedMoodTags: analyzed.moodTags,
                }
              : n,
          );
          return {
            ...pushHistory(),
            nodes: updatedNodes,
          };
        });
        notify(`已更新参考图「${analyzed.name}」`);
        scheduleDownstreamExplore([nodeId]);
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片读取失败");
      }
    },

    toggleGene: (id) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextDisabled = !target.disabled;
      set((s) => {
        const updatedNodes = s.nodes.map((n) =>
          n.id === id ? { ...n, disabled: nextDisabled } : n,
        );
        return {
          ...pushHistory(),
          nodes: updatedNodes,
        };
      });
      notify(
        nextDisabled
          ? `已暂停「${NODE_META[target.kind].label}」基因卡，已更新输入`
          : `已勾选「${NODE_META[target.kind].label}」参与探索，已更新输入`,
      );
      scheduleDownstreamExplore([id]);
    },

    selectIdea: (id, idea) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextIdea = target.idea === idea ? "" : idea;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, idea: nextIdea } : n)),
      }));
      notify(
        nextIdea ? `已选用创意切入点「${nextIdea}」，已更新输入` : "已取消创意切入点，已更新输入",
      );
      scheduleDownstreamExplore([id]);
    },

    setMixSelection: (id, kind, idx) => {
      const node = get().nodes.find((n) => n.id === id);
      const slot = node && captureDirection(node, idx);
      if (!slot) return;
      const key = kind === "borrow" ? "color" : "layout";
      set((s) => ({ crossMix: { ...s.crossMix, [key]: slot } }));
    },

    clearCrossMix: () => set({ crossMix: {} }),

    composeCrossBranchMix: () => {
      const { crossMix, nodes } = get();
      if (!crossMix.color || !crossMix.layout) {
        notify("请先分别勾选一个方向的「配色」和另一个方向的「版式」");
        return;
      }
      const colorNode = nodes.find((n) => n.id === crossMix.color!.nodeId);
      const layoutNode = nodes.find((n) => n.id === crossMix.layout!.nodeId);
      const { color, layout } = crossMix;
      if (!colorNode || !layoutNode) {
        set({ crossMix: {} });
        return notify("所选来源方向已不存在，请重新选择");
      }
      if (layout.artwork.isAiGeneratedImage || layout.artwork.nativeSize)
        return notify("整张位图无法单独替换配色，请改用可编辑版式");
      const composed = mixArtwork(layout, color);

      const reason = "借 " + versionLabel(color) + " 配色 · 留 " + versionLabel(layout) + " 版式";

      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const anchor = layoutNode.x >= colorNode.x ? layoutNode : colorNode;
      const editNode: CanvasNode = {
        id: newId,
        kind: "edit",
        x: anchor.x + anchor.width + 72,
        y: Math.max(
          Math.round((colorNode.y + layoutNode.y) / 2),
          ...nodes
            .filter((n) => Math.abs(n.x - (anchor.x + anchor.width + 72)) < 280)
            .map((n) => n.y + 510),
        ),
        width: 280,
        status: "ready",
        reason,
        origins: { color, layout },
        artwork: composed,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, editNode],
        selectedIds: [newId],
        crossMix: {},
      });
      notify(`已生成组合稿（${reason}）`);
    },

    retryDirectionSlot: async (genNodeId, dirIdx) => {
      const { nodes, edges, aiConfig: base } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      const curDir = gen?.directions?.[dirIdx];
      if (!gen || !curDir || gen.status === "running") return;
      if (curDir.artwork.mode !== "visual" && gen.mode === "visual")
        return notify("旧稿与当前模式不同，请先按新输入重跑");
      if (gen.stale) return notify("输入已变化，请先按新输入重跑");
      const signal = begin(genNodeId);
      const finishRetry = (message: string) => {
        jobs.delete(genNodeId);
        notify(message);
      };

      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const brief = upstream.find((n) => n.kind === "brief");
      const pal = upstream.find((n) => n.kind === "palette");
      const style = upstream.find((n) => n.kind === "style");
      const isVisual = curDir.artwork.mode === "visual" || gen.mode === "visual";
      const locked = isVisual ? undefined : brief?.lockedFacts;

      const { main, scope, edit, editPrompt, instruction, requiresSource } = visualPlan(
        gen,
        brief,
        upstream,
      );
      const img = main?.image;
      if (isVisual && requiresSource && !img) return finishRetry("换版需要主图，请指定唯一的原稿");
      if (isVisual && edit && main) {
        jobs.delete(genNodeId);
        return get().openImageEdit(main.id, editPrompt, undefined, scope);
      }
      if (isVisual && gen.frameMode === "extend" && !img) return finishRetry("扩图需要主图");
      const retryPlan = referencePlan(upstream);
      let run;
      try {
        run = canvasRequest(base, retryPlan.photos, isVisual, img, gen.frameMode === "extend");
      } catch (e) {
        return finishRetry((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      let model = aiConfig.imageModel;
      if (isVisual && aiConfig.enabled) {
        try {
          model = imageRoute(aiConfig, !!img, false, gen.frameMode === "extend").model;
        } catch (e) {
          return finishRetry((e as Error).message);
        }
      }
      const allLayouts = allowedLayouts(
        gen,
        upstream.find((n) => n.kind === "layout"),
        retryPlan.composition?.analyzedLayouts,
      );
      const usedLayouts = new Set(
        (gen.directions || []).filter((_, i) => i !== dirIdx).map((d) => d.artwork.layout),
      );
      const free = allLayouts.filter((l) => !usedLayouts.has(l));
      const alternatives = free.filter((l) => l !== curDir.artwork.layout);
      const retryLayouts = alternatives.length ? alternatives : free.length ? free : allLayouts;

      const altThemes = [
        { bg: "#14192C", fg: "#F5F7FF", accent: "#8B74FF" },
        { bg: "#FFF2DF", fg: "#211B19", accent: "#FF7749" },
        { bg: "#102320", fg: "#E6FAF6", accent: "#14B8A6" },
        { bg: "#1D1622", fg: "#FBF5FF", accent: "#F472B6" },
      ];
      const nextTheme =
        altThemes.find((t) => t.bg.toLowerCase() !== curDir.artwork.bg.toLowerCase()) ||
        altThemes[0]!;

      const retryPhotos =
        aiConfig.enabled &&
        (aiConfig.platform || run.photos.length) &&
        typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label || aiConfig.model + (isVisual && model ? " + " + model + " × 1" : ""),
              run.cost,
              directImage,
            )
          : run.photos;
      if (!retryPhotos) {
        if (!signal.aborted) finishRetry("已取消，保留上次结果");
        return;
      }
      if (signal.aborted) return;
      let aiPick = null;
      if (aiConfig.enabled && !directImage) {
        notify(`正在为方向 ${curDir.label} 单独换一版…`);
        const outcome = await generateDirectionsWithAi(
          {
            mode: isVisual ? "visual" : "poster",
            visualTarget: gen.visualTarget,
            references: retryPhotos,
            allowedLayouts: retryLayouts,
            briefTitle: isVisual
              ? "无字视觉探索"
              : locked?.title || brief?.title || curDir.artwork.title,
            briefText: isVisual ? instruction : brief?.text || curDir.artwork.sub,
            idea: isVisual ? "" : brief?.idea || curDir.artwork.idea || "换个比喻",
            note: isVisual
              ? "探索另一种视觉处理，禁止新增文字"
              : `${gen.note || ""}（请给出与「${curDir.concept}」明显不同的新构思）`,
            moodTags: [...(style?.tags || []), ...retryPlan.moods],
            paletteName: pal?.name || "定制色系",
            lockedFacts: locked,
          },
          1,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        if (aiConfig.platform && outcome.actualModel) aiConfig.model = outcome.actualModel;
        aiPick = outcome.data?.[0] ?? null;
        if (outcome.error) {
          return finishRetry(`模型调用失败（${outcome.error}），已保留原方向`);
        }
      }
      const choices: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
      const used = new Set(gen.directions?.map((d) => d.artwork.visualTreatment));
      const nextTreat =
        choices.find((t) => !used.has(t)) ??
        choices[(choices.indexOf(curDir.artwork.visualTreatment ?? "clean") + 1) % 4]!;
      let replacement: string | undefined;
      let quality: QualityReport | undefined;
      let replacementSize: [number, number] | undefined;
      if (isVisual && (curDir.artwork.isAiGeneratedImage || (model && aiConfig.enabled))) {
        if (!aiConfig.enabled || !model) return finishRetry("请先开启生图模型，已保留原图");
        const image = await generateImageWithAi(
          imageInstruction(
            visualRequest(instruction, dirIdx, nextTreat, (curDir.version ?? 1) + 1),
            scope,
            !!img,
            dirIdx,
          ),
          aiConfig,
          img,
          signal,
          {
            requireSource:
              requiresSource ||
              curDir.artwork.visualTarget === "subject" ||
              curDir.artwork.visualTarget === "background",
            ratio: gen.ratio,
            frame: img ? gen.frameMode : "crop",
          },
        );
        replacementSize = image.size;
        if (image.actualModel) model = image.actualModel;
        if (signal.aborted) return;
        if (!image.data)
          return finishRetry(`重试失败（${image.error || "未返回图像"}），已保留原图`);
        if (gen.directions?.some((d) => d.artwork.image === image.data))
          return finishRetry("模型返回了重复图片，已保留原方向");
        replacement = image.data;
        if (typeof document !== "undefined") {
          try {
            quality = await checkQuality(replacement, img, signal);
          } catch (e) {
            if (signal.aborted) return;
            return finishRetry((e as Error).message);
          }
          if (signal.aborted) return;
        }
      }
      const layKey = planLayouts(retryLayouts, 1, aiPick ? [aiPick] : null)[0]!;
      const info = isVisual ? VISUAL_TREATMENT_INFO[nextTreat] : CONCEPT_INFO[layKey];
      const baseColors = pal?.colors?.length ? pal.colors : curDir.artwork.colors;
      const nextDir: DirectionItem = {
        id: `retry-${genNodeId}-${dirIdx}-${Date.now()}`,
        label: curDir.label,
        concept:
          (!isVisual && (!aiPick?.layout || aiPick.layout === layKey)
            ? aiPick?.concept
            : undefined) || `${info.name} · 新版`,
        version: (curDir.version ?? 1) + 1,
        rationale:
          (!isVisual && aiPick?.layout === layKey ? aiPick?.rationale : undefined) ||
          `${info.rationale}（已单独替换 ${curDir.label}）`,
        artwork: {
          ...curDir.artwork,
          ...(replacement
            ? {
                image: replacement,
                nativeSize: replacementSize,
                quality,
                isAiGeneratedImage: true,
                iconColorMode: undefined,
              }
            : {}),
          mode: isVisual ? "visual" : "poster",
          visualTreatment: isVisual ? nextTreat : curDir.artwork.visualTreatment,
          layout: layKey,
          typography: gen.typography,
          bg: nextTheme.bg,
          fg: nextTheme.fg,
          accent: pal?.lockColor || nextTheme.accent,
          colors: baseColors,
          title: isVisual ? "" : locked?.title || aiPick?.title || curDir.artwork.title,
          sub: isVisual ? "" : locked?.sub || aiPick?.sub || curDir.artwork.sub,
          badge: isVisual ? "" : locked?.badge || aiPick?.badge || curDir.artwork.badge,
          cta: isVisual ? "" : locked?.cta || aiPick?.cta || curDir.artwork.cta,
          idea: isVisual ? "" : aiPick?.idea || curDir.artwork.idea,
          layerColors: {},
        },
      };

      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === genNodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  directions: (n.directions || []).map((d, i) => (i === dirIdx ? nextDir : d)),
                  lastRunMeta: n.lastRunMeta && {
                    ...n.lastRunMeta,
                    ...(aiConfig.platform && aiConfig.enabled
                      ? { engine: "ai" as const, model: directImage ? model : aiConfig.model }
                      : {}),
                    error:
                      n.directions
                        ?.filter((_, i) => i !== dirIdx)
                        .map((d) => d.error)
                        .filter(Boolean)
                        .join("，") || undefined,
                    usedImageGen: !!replacement || n.lastRunMeta.usedImageGen,
                    imageModel: isVisual ? model : undefined,
                  },
                },
                "换版 " + curDir.label,
              )
            : n,
        ),
      }));
      finishRetry(`已单独替换方向 ${curDir.label}，其余方向保持不变（⌘Z 可撤销）`);
    },

    decomposeAsset: async (id) => {
      const asset = get().nodes.find((n) => n.id === id && n.kind === "asset");
      if (!asset?.image) return notify("请先上传一张参考图");

      const signal = begin(id);
      let colors = asset.analyzedColors;
      let lockColor = asset.analyzedLock;
      let paletteName = asset.analyzedPaletteName;
      let ratio = asset.analyzedRatio;
      let layouts = asset.analyzedLayouts;
      let moodTags = asset.analyzedMoodTags;

      if (!colors?.length) {
        try {
          const analyzed = await analyzeImageSource(asset.image, asset.name || "参考图.png");
          colors = analyzed.colors;
          lockColor = analyzed.lockColor;
          paletteName = analyzed.paletteName;
          ratio = analyzed.ratio;
          layouts = analyzed.layouts;
          moodTags = analyzed.moodTags;
        } catch {
          if (!signal.aborted) notify("图片分析失败，请重新上传参考图");
          return;
        }
      }
      if (signal.aborted) return;

      const base = get().aiConfig;
      const cfg: AiConfig = base.platform
        ? {
            ...base,
            enabled: !!base.platform.routes.vision,
            platform: { ...base.platform, planTask: "vision" },
            model: base.platform.routes.vision?.model ?? "",
          }
        : base;
      let usedVlm = false;
      let vlmError: string | undefined;
      if (cfg.enabled && asset.image) {
        let label = cfg.model;
        let estimate;
        try {
          if (cfg.platform) {
            const q = quote(cfg.platform, "vision");
            label = q.label;
            estimate = q.cost;
          }
        } catch (e) {
          jobs.delete(id);
          return notify((e as Error).message);
        }
        if (
          typeof document !== "undefined" &&
          !(await approve(
            [{ image: asset.image, scope: "拆解参考图", required: true }],
            signal,
            label,
            estimate,
          ))
        ) {
          if (!signal.aborted) jobs.delete(id);
          return;
        }
        if (signal.aborted) return;
        notify(`正在调用 ${cfg.model} 视觉拆解参考图…`);
        const vlmOutcome = await analyzeImageWithVlm(asset.image, cfg, signal);
        if (signal.aborted) return;
        if (cfg.platform && vlmOutcome.actualModel) cfg.model = vlmOutcome.actualModel;
        if (vlmOutcome.data) {
          if (vlmOutcome.data.paletteName) paletteName = vlmOutcome.data.paletteName;
          if (vlmOutcome.data.layouts?.length) layouts = vlmOutcome.data.layouts;
          if (vlmOutcome.data.moodTags?.length) moodTags = vlmOutcome.data.moodTags;
          usedVlm = true;
        } else if (vlmOutcome.error) {
          vlmError = vlmOutcome.error;
        }
      }

      const { nodes, edges } = get();
      jobs.delete(id);
      if (!nodes.some((n) => n.id === id && n.image === asset.image)) return;
      const existingOf = (k: Kind) =>
        edges
          .filter((e) => e.from === asset.id)
          .map((e) => nodes.find((n) => n.id === e.to))
          .find((t) => t?.kind === k);

      const bottomY = Math.max(...nodes.map((n) => n.y + (n.kind === "generate" ? 460 : 280))) + 44;
      let nextNodes = [...nodes];
      let nextEdges = [...edges];
      let nextId = Math.max(0, ...nextNodes.map((n) => n.id)) + 1;

      const upsert = (k: Kind, x: number, patch: Partial<CanvasNode>): number => {
        const found = existingOf(k);
        // Existing boards and palettes may have been edited or paused independently.
        if (found) {
          return found.id;
        }
        const nid = nextId++;
        nextNodes.push({
          id: nid,
          kind: k,
          x,
          y: bottomY,
          width: k === "style" ? 260 : 248,
          ...patch,
        });
        nextEdges.push({ from: asset.id, to: nid });
        return nid;
      };

      // Make analysis available on the source even if its linked assets are user-owned.
      nextNodes = nextNodes.map((n) =>
        n.id === id
          ? {
              ...n,
              analyzedColors: colors,
              analyzedLock: lockColor,
              analyzedPaletteName: paletteName,
              analyzedRatio: ratio,
              analyzedLayouts: layouts,
              analyzedMoodTags: moodTags,
            }
          : n,
      );
      const id1 = upsert("palette", asset.x + 20, { name: paletteName, colors, lockColor });
      const id2 = upsert("style", asset.x + 296, {
        name: `${(asset.name || "参考图").replace(/\.[^.]+$/, "")} · 情绪板`,
        images: [asset.image],
        tags: moodTags,
        strength: "适中融合",
      });

      // Also wire decomposed palette/style to any generate node connected to this asset
      const linkedGenIds = new Set(nextEdges.filter((e) => e.from === asset.id).map((e) => e.to));
      for (const gid of linkedGenIds) {
        const gnode = nextNodes.find((n) => n.id === gid);
        if (gnode?.kind !== "generate") continue;
        for (const from of [id1, id2]) {
          const check = connection(nextNodes, nextEdges, from, gid);
          if (!check.error && !check.replace) nextEdges.push({ from, to: gid });
        }
      }

      set({
        ...pushHistory(),
        nodes: nextNodes,
        edges: nextEdges,
        selectedIds: [id1, id2],
      });
      notify(
        usedVlm
          ? `视觉模型（${cfg.model}）已完成拆解并同步到探索节点`
          : vlmError
            ? `视觉模型调用失败（${vlmError}），已降级为本地算法拆解`
            : "已基于本地算法拆解：配色资产块 + 容器情绪板",
      );
      scheduleDownstreamExplore([id]);
    },

    runExplore: async (nodeId, automatic = false, pending) => {
      const { nodes: currentNodes, edges: currentEdges, aiConfig: base } = get();
      const nodes = pending?.nodes ?? currentNodes;
      const edges = pending?.edges ?? currentEdges;
      const gen = nodes.find((n) => n.id === nodeId);
      if (!gen || gen.kind !== "generate" || (automatic && base.enabled)) return;
      if (gen.status === "running") return;
      if (automatic && gen.directions?.some((d) => d.artwork.isAiGeneratedImage)) return;
      const signal = begin(nodeId);
      const rejectInput = (reason: string) => {
        if (!pending) return failRun(nodeId, reason);
        jobs.delete(nodeId);
        notify(reason);
      };

      // 严格只读取已连线的上游节点（支持 asset -> style/palette -> generate 间接上游），绝不偷取画布上未连线的其他节点
      const upstream = collectUpstreamNodes(nodes, edges, nodeId);

      const brief = upstream.find((n) => n.kind === "brief");
      const pal = upstream.find((n) => n.kind === "palette");
      const lay = upstream.find((n) => n.kind === "layout");
      const style = upstream.find((n) => n.kind === "style");

      const { color: colorAsset, composition: compAsset, moods, photos } = referencePlan(upstream);
      const baseColors = pal?.colors?.length
        ? pal.colors
        : colorAsset?.analyzedColors?.length
          ? colorAsset.analyzedColors
          : ["#12162E", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"];
      const accent = pal?.lockColor || colorAsset?.analyzedLock || baseColors[2] || "#8B74FF";
      const ratio = gen.ratio || lay?.ratio || compAsset?.analyzedRatio || "3:4";
      const layoutSequence = allowedLayouts(gen, lay, compAsset?.analyzedLayouts);

      const resolvedMode = inferExploreMode(brief, gen);
      const isVisual = resolvedMode === "visual";

      const { main, scope, edit, editPrompt, instruction, requiresSource } = visualPlan(
        gen,
        brief,
        upstream,
      );
      const img = isVisual ? main?.image : sourceImage(upstream);
      if (isVisual && requiresSource && !img)
        return rejectInput("视觉处理需要主图，请将一张目标素材设为「作为主图」或「已有原稿」");
      if (isVisual && edit && main) {
        jobs.delete(nodeId);
        if (automatic) return;
        return get().openImageEdit(main.id, editPrompt, undefined, scope);
      }
      const count = Math.max(1, Math.min(4, gen.directionCount || gen.directions?.length || 3));
      let run;
      try {
        run = canvasRequest(base, photos, isVisual, img, gen.frameMode === "extend", count);
      } catch (e) {
        return rejectInput((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      if (isVisual && gen.frameMode === "extend" && !aiConfig.enabled)
        return rejectInput("扩图需要启用遮罩模型");
      let model = aiConfig.imageModel;
      if (isVisual && aiConfig.enabled) {
        if (!instruction.trim()) return rejectInput("请补充要生成的画面内容");
        if (!img && gen.frameMode === "extend") return rejectInput("扩图需要主图");
        try {
          model = imageRoute(aiConfig, !!img, false, gen.frameMode === "extend").model;
        } catch (e) {
          return rejectInput((e as Error).message);
        }
      }
      if (
        isVisual &&
        !aiConfig.enabled &&
        (!img || gen.directions?.some((d) => d.artwork.isAiGeneratedImage))
      )
        return rejectInput("当前仅支持本机原图调整，生成新图需要可用的图片模型");
      const locked = isVisual ? undefined : brief?.lockedFacts;
      const fallbackNameFromUpstream = gen.note?.slice(0, 12);
      const title = isVisual ? "" : locked?.title || brief?.title || "";
      const sub = isVisual ? "" : locked?.sub || (brief?.text ? brief.text.slice(0, 28) : "");
      const badgeDefault = locked?.badge || "";
      const ctaDefault = locked?.cta || "";
      const combinedMoodTags = [...(style?.tags || []), ...moods];
      const uniqueMoodTags = [...new Set(combinedMoodTags)].slice(0, 6);
      const idea = isVisual ? "" : brief?.idea || "";

      const borrowSummaryParts: string[] = [];
      if (pal) borrowSummaryParts.push(`配色:${pal.name || "自定"}`);
      else if (colorAsset) borrowSummaryParts.push(`借色:${colorAsset.name || "参考图"}`);
      if (compAsset) borrowSummaryParts.push(`借构图:${compAsset.name || "参考图"}`);
      if (style) borrowSummaryParts.push(`情绪板:${style.name || "风格"}`);

      const themeSets: { bg: string; fg: string; accent: string; colors: string[] }[] = [
        { bg: baseColors[0] || "#12162E", fg: "#F5F7FF", accent, colors: baseColors },
        {
          bg: baseColors[4] || "#FFF1DA",
          fg: baseColors[0] || "#18181B",
          accent,
          colors: baseColors,
        },
        {
          bg: baseColors[1] || "#102320",
          fg: "#F4F7FA",
          accent: pal?.lockColor || baseColors[3] || accent,
          colors: baseColors,
        },
        {
          bg: "#1A1724",
          fg: "#F8F7FC",
          accent,
          colors: baseColors,
        },
      ];

      const approvedPhotos =
        aiConfig.enabled &&
        (aiConfig.platform || run.photos.length) &&
        typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label ||
                aiConfig.model + (isVisual && model ? " + " + model + " × " + count : ""),
              run.cost,
              directImage,
            )
          : run.photos;
      if (!approvedPhotos) {
        if (!signal.aborted) jobs.delete(nodeId);
        return;
      }
      if (signal.aborted) return;
      if (pending) {
        // Do not publish unconfirmed input to the autosaved graph or undo history.
        if (get().nodes !== currentNodes || get().edges !== currentEdges)
          return rejectInput("画布已有变化，请重新确认生成内容");
        set({ ...pushHistory(), nodes, edges, selectedIds: pending.selectedIds });
        pending.onAccepted?.();
      }
      const t0 = performance.now();
      const setRunStatus = (msg: string) => {
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId ? { ...n, status: "running", mode: resolvedMode, runMessage: msg } : n,
          ),
        }));
      };
      setRunStatus(
        aiConfig.enabled
          ? `正在调用 ${aiConfig.model} 推演 ${Math.max(1, Math.min(4, gen.directionCount || gen.directions?.length || 3))} 个${isVisual ? "纯视觉/图标" : "版式"}方向…`
          : "正在使用本地引擎生成方向…",
      );

      const requestedTarget: VisualTarget = gen.visualTarget || "auto";
      let aiDirs = null;
      let aiError: string | undefined;
      if (aiConfig.enabled && !directImage) {
        notify(
          `正在调用 ${aiConfig.model} 看图推演 ${count} 个${isVisual ? "纯视觉/图标" : "版式"}方向…`,
        );
        const aiOutcome = await generateDirectionsWithAi(
          {
            mode: resolvedMode,
            visualTarget: requestedTarget,
            references: approvedPhotos,
            allowedLayouts: layoutSequence,
            briefTitle: isVisual
              ? "无字视觉探索"
              : brief?.title || fallbackNameFromUpstream || "图标视觉探索",
            briefText: isVisual
              ? instruction
              : brief?.text || gen.note || "保持主体清晰，输出差异化视觉方案",
            idea,
            note: isVisual ? "禁止新增文字" : gen.note || "",
            moodTags: style?.strength ? [style.strength, ...uniqueMoodTags] : uniqueMoodTags,
            paletteName: pal?.name || colorAsset?.analyzedPaletteName || "定制色系",
            lockedFacts: locked,
          },
          count,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        if (aiConfig.platform && aiOutcome.actualModel) aiConfig.model = aiOutcome.actualModel;
        aiDirs = aiOutcome.data;
        aiError = aiOutcome.error;
      }

      if (aiError) return failRun(nodeId, aiError);
      const sizes: ([number, number] | undefined)[] = [];
      let generatedImages: Array<string | null> = Array.from({ length: count }, () => null);
      const imageErrors: (string | undefined)[] = [];
      const styles = treatments(count, aiDirs);
      const reports: (QualityReport | undefined)[] = [];
      if (isVisual && aiConfig.enabled && model && (aiDirs || directImage) && !aiError) {
        setRunStatus(`正在调用 ${model} 生成 ${count} 张图片…`);
        const imgResults = await generateImages(
          Array.from({ length: count }, (_, i) => {
            const request = visualRequest(
              instruction,
              i,
              styles[i],
              (gen.directions?.find((d) => d.label === "ABCD"[i])?.version ?? 0) + 1,
            );
            return imageInstruction(request, scope, !!img, i);
          }),
          aiConfig,
          img,
          signal,
          { requireSource: requiresSource, ratio: gen.ratio, frame: img ? gen.frameMode : "crop" },
        );
        if (signal.aborted) return;
        model = imgResults.find((result) => result.actualModel)?.actualModel ?? model;
        if (directImage) aiConfig.model = model;
        const seen = new Set<string>();
        for (const result of imgResults) {
          if (!result.data) continue;
          if (seen.has(result.data) || result.data === img) {
            result.error = seen.has(result.data) ? "图片与其他方向重复" : "模型原样返回主图";
            result.data = null;
          } else seen.add(result.data);
        }
        if (typeof document !== "undefined") {
          setRunStatus("正在检查成图文字与画面变化…");
          for (const [i, imgResult] of imgResults.entries()) {
            if (!imgResult.data) continue;
            try {
              reports[i] = await checkQuality(imgResult.data, img, signal);
            } catch (e) {
              if (signal.aborted) return;
              imgResult.data = null;
              imgResult.error = (e as Error).message;
            }
            if (signal.aborted) return;
          }
        }
        generatedImages = imgResults.map((r) => r.data);
        imgResults.forEach((result, i) => {
          sizes[i] = result.size;
          if (!result.data) imageErrors[i] = `${"ABCD"[i]} · ${result.error || "未返回图片"}`;
        });
        if (imageErrors.length) {
          const first = imgResults[0]?.error;
          aiError =
            first && imgResults.every((r) => r.error === first)
              ? first
              : imageErrors.filter(Boolean).join("，");
        }
        if (!generatedImages.some(Boolean)) return failRun(nodeId, aiError || "模型没有返回图片");
      }
      const latencyMs = Math.round(performance.now() - t0);
      const usedImageGen = generatedImages.some(Boolean);

      const treatmentSequence: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
      const iconColorSequence: IconColorMode[] = ["vivid", "recolor", "warm", "cool"];
      const iconColorIntent =
        isVisual &&
        (requestedTarget === "subject" ||
          (requestedTarget === "auto" && isIconColorRepairIntent(brief, gen)));

      const assigned = planLayouts(layoutSequence, count, aiDirs);
      const newDirs = Array.from({ length: count }, (_, i): DirectionItem | null => {
        const ai = aiDirs?.[i];
        const layKey = assigned[i]!;
        const treat: VisualTreatment =
          styles[i] || treatmentSequence[i % treatmentSequence.length]!;
        const effectiveTarget: VisualTarget =
          requestedTarget !== "auto"
            ? requestedTarget
            : usedImageGen
              ? "both"
              : ai?.target || (iconColorIntent ? "subject" : "both");
        const iconColorMode: IconColorMode | undefined =
          isVisual && (effectiveTarget === "subject" || effectiveTarget === "both")
            ? iconColorSequence[i % iconColorSequence.length]!
            : undefined;
        const th = themeSets[i % themeSets.length]!;
        const info =
          iconColorMode && !usedImageGen
            ? ICON_COLOR_INFO[iconColorMode]
            : isVisual
              ? VISUAL_TREATMENT_INFO[treat]
              : CONCEPT_INFO[layKey];
        const aiImg = generatedImages[i];
        const previous = gen.directions?.find((d) => d.label === "ABCD"[i]);
        if (
          imageErrors[i] &&
          previous?.artwork.mode === resolvedMode &&
          previous.artwork.isAiGeneratedImage
        ) {
          return { ...previous, error: imageErrors[i] };
        }
        if (imageErrors[i]) return null;
        const finalImg = aiImg || img;
        return {
          error: imageErrors[i],
          id: `exp-${nodeId}-${i}-${Date.now()}`,
          label: "ABCD"[i] || "A",
          version: (previous?.version ?? (previous ? 1 : 0)) + 1,
          concept:
            (!isVisual && (!ai?.layout || ai.layout === layKey) ? ai?.concept : undefined) ||
            info.name,
          rationale:
            (!isVisual && ai?.layout === layKey ? ai?.rationale : undefined) ||
            `${info.rationale}${uniqueMoodTags[0] ? ` · 融入「${uniqueMoodTags[0]}」` : ""}`,
          artwork: {
            mode: resolvedMode,
            visualTreatment: treat,
            visualTarget: effectiveTarget,
            nativeSize: sizes[i],
            quality: reports[i],
            isAiGeneratedImage: Boolean(aiImg),
            iconColorMode: aiImg ? undefined : iconColorMode,
            iconTint: !aiImg && iconColorMode ? accent : undefined,
            layout: layKey,
            typography: gen.typography,
            ratio: isVisual ? gen.ratio || compAsset?.analyzedRatio || "1:1" : ratio,
            bg: isVisual && effectiveTarget === "subject" ? "#161615" : th.bg,
            fg: th.fg,
            accent: th.accent,
            colors: th.colors,
            image: finalImg,
            title: isVisual ? "" : locked?.title || ai?.title || title,
            sub: isVisual ? "" : locked?.sub || ai?.sub || sub,
            badge: isVisual ? "" : badgeDefault || ai?.badge || "",
            cta: isVisual ? "" : locked?.cta || ai?.cta || ctaDefault,
            idea: isVisual ? "" : ai?.idea || idea,
            layerColors: {},
          },
        };
      }).filter((d): d is DirectionItem => d !== null);

      const sourceLabel =
        aiDirs || usedImageGen
          ? `AI 推演 ${newDirs.length} 方向${borrowSummaryParts.length ? ` · ${borrowSummaryParts.slice(0, 2).join(" / ")}` : ""}`
          : borrowSummaryParts.length
            ? `${borrowSummaryParts.slice(0, 2).join(" + ")} · ${count} 方向`
            : `已生成 ${count} 个差异方向`;

      const lastRunMeta: CanvasNode["lastRunMeta"] = aiConfig.enabled
        ? aiDirs || usedImageGen
          ? {
              engine: "ai",
              model: aiConfig.model,
              imageModel: isVisual ? model || undefined : undefined,
              usedImageGen,
              latencyMs,
              error: aiError,
            }
          : {
              engine: "fallback",
              model: aiConfig.model,
              latencyMs,
              error: aiError || "模型未返回有效结果",
            }
        : {
            engine: "local",
            latencyMs,
          };

      if (signal.aborted) return;
      jobs.delete(nodeId);
      set((s) => ({
        ...(automatic ? {} : pushHistory(gen)),
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? recordVersion(
                gen,
                {
                  ...n,
                  mode: resolvedMode,
                  ratio: newDirs[0]?.artwork.ratio,
                  directions: newDirs,
                  directionCount: gen.directionCount ?? count,
                  borrowIdx: 0,
                  keepIdx: Math.min(1, newDirs.length - 1),
                  stale: false,
                  status: "ready",
                  runMessage: undefined,
                  lastRunMeta,
                  source: isVisual && !usedImageGen ? "本机滤镜预览" : sourceLabel,
                },
                isVisual ? "视觉探索" : "海报设计",
                automatic,
              )
            : n,
        ),
      }));
      notify(
        imageErrors.length
          ? `部分方向未完成，未生成的方向保留可用旧稿（${aiError}）`
          : aiDirs || usedImageGen
            ? `AI 模型（${aiConfig.model}）已生成 ${count} 个差异化方向`
            : isVisual
              ? "已生成本机滤镜预览，未调用图片模型"
              : `已结合上游参考与勾选基因卡，生成 ${count} 个差异方向`,
      );
    },

    adoptToEdit: (genNodeId, overrideIdx) => {
      const { nodes } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      if (!gen?.directions?.length) return notify("请先生成至少一个方向");

      const picked = gen.directions[overrideIdx ?? 0];
      if (!picked) return notify("此方向已不存在，请重新选择");
      if (
        (overrideIdx !== undefined || gen.directions.length === 1) &&
        picked?.artwork.mode === "visual" &&
        picked.artwork.image
      )
        return get().openImageEdit(genNodeId, "", picked.id);
      const selection = get().crossMix;
      if (overrideIdx === undefined && (selection.color || selection.layout)) {
        if (!selection.color || !selection.layout) return notify("请选择配色和版式后再组合");
        return get().composeCrossBranchMix();
      }
      const color =
        captureDirection(gen, overrideIdx ?? gen.borrowIdx ?? 0) ?? captureDirection(gen, 0)!;
      const layout =
        captureDirection(gen, overrideIdx ?? gen.keepIdx ?? 0) ?? captureDirection(gen, 0)!;
      if (overrideIdx === undefined && gen.directions.length > 1) {
        set({ crossMix: { layout, color } });
        return;
      }
      const composed = mixArtwork(layout, color);
      const reason =
        color.directionId === layout.directionId
          ? "采用 " + versionLabel(layout)
          : "借 " + versionLabel(color) + " 配色 · 留 " + versionLabel(layout) + " 版式";

      // Negative ID is private to the dialog. Allocate the real node only on save.
      const x = gen.x + gen.width + 68;
      const y = Math.max(
        gen.y,
        ...nodes.filter((n) => Math.abs(n.x - x) < 280).map((n) => n.y + 440),
      );
      const pendingEdit = {
        parentId: gen.id,
        origins: { color, layout },
        id: -1,
        kind: "edit" as const,
        x,
        y,
        width: 280,
        reason,
        artwork: composed,
        status: "ready" as const,
      };
      set({ pendingEdit, editingNodeId: -1, selectedIds: [gen.id] });
    },

    branchDirection: (nodeId, dirIdx) => {
      const { nodes, edges } = get();
      const parent = nodes.find((n) => n.id === nodeId);
      const dir = parent?.directions?.[dirIdx];
      if (!parent || !dir) return;
      if (dir.artwork.mode === "visual" && dir.artwork.image)
        return get().openImageEdit(nodeId, "", dir.id);
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const altLayout: ArtworkSpec["layout"] = dir.artwork.layout === "hero" ? "ticket" : "hero";
      const subDirs: DirectionItem[] = [
        {
          id: `b-${newId}-a`,
          label: "A",
          concept: `${dir.concept} · 克制`,
          rationale: `保留「${dir.concept}」构图，收紧对比度与色彩饱和`,
          artwork: {
            ...clone(dir.artwork),
            bg: "#121827",
            fg: "#F1F5F9",
            accent: "#60A5FA",
          },
        },
        {
          id: `b-${newId}-b`,
          label: "B",
          concept: `${dir.concept} · 撞色`,
          rationale: `延续 ${dir.label} 基因，强化主视觉层次与强调色`,
          artwork: {
            ...clone(dir.artwork),
            layout: altLayout,
            bg: "#1F171A",
            fg: "#FFF4EC",
            accent: "#FB923C",
          },
        },
      ];
      const child: CanvasNode = {
        id: newId,
        kind: "generate",
        x: parent.x,
        y: parent.y + 490,
        width: 472,
        mode: parent.mode || dir.artwork.mode,
        ratio: parent.ratio || dir.artwork.ratio,
        typography: dir.artwork.typography,
        source: `分支自 ${dir.label} · ${dir.concept}`,
        note: `基于 ${dir.label} 继续发散`,
        borrowIdx: 0,
        keepIdx: 1,
        directions: subDirs,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, child],
        edges: [...edges, { from: parent.id, to: newId }],
        selectedIds: [newId],
      });
      notify(`已从方向 ${dir.label} 创建子分支，原方向保留在原位可对比`);
    },

    exportNodeImage: async (nodeId, format, index) => {
      const node = get().nodes.find((n) => n.id === nodeId);
      const artwork = node?.artwork || node?.directions?.[index ?? node.keepIdx ?? 0]?.artwork;
      if (!artwork) return notify("当前节点暂无可导出的画面");
      const baseName = (artwork.title || get().projectName || "altera-design").replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        "-",
      );
      try {
        if (format === "copy") {
          await copyArtworkSvg(artwork);
          notify("已复制 SVG，目标工具的文字支持可能不同");
        } else if (format === "png") {
          await exportArtworkAsPng(artwork, baseName, 2);
          notify(
            artwork.nativeSize
              ? "已按图片实际尺寸导出 PNG"
              : `已导出高清 2× PNG 图片：${baseName}.png`,
          );
        } else {
          await exportArtworkAsSvg(artwork, baseName);
          notify(`已导出可编辑矢量图：${baseName}.svg`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片导出失败");
      }
    },

    review: null,
    closeReview: () => set({ review: null }),
    exportReviewBoard: async (genNodeId) => {
      const { nodes, selectedIds } = get();
      const ids = genNodeId === undefined ? selectedIds : [genNodeId];
      const selected = ids
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is CanvasNode => !!n);
      const candidates = selected.flatMap((n) =>
        n.directions?.length
          ? n.directions
          : n.artwork
            ? [
                {
                  id: "edit-" + n.id,
                  label: "编辑 #" + n.id,
                  concept: n.artwork.title || "编辑稿",
                  rationale: "",
                  artwork: n.artwork,
                },
              ]
            : [],
      );
      if (!candidates.length) return notify("请先选择一个或多个探索、编辑节点");
      set({ review: candidates });
    },

    exportPalette: (nodeId) => {
      const target = chooseNode(
        get(),
        (n) => !!(n.colors?.length || n.artwork || n.directions?.length),
        nodeId,
      );
      if (!target) return notify("请选择一个色板或已有结果的节点");
      const art = target.artwork || target.directions?.[target.keepIdx ?? 0]?.artwork;
      const colors = target.colors || art?.colors;
      if (!colors?.length) return notify("当前节点没有色板");
      exportPaletteJson(target.name || get().projectName, colors, target.lockColor || art?.accent);
      notify("已导出色板 JSON 文件");
    },

    addNode: (kind, x, y) => {
      const { nodes } = get();
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const posX = x ?? 180 + (nodes.length % 4) * 60;
      const posY = y ?? 160 + (nodes.length % 3) * 50;
      const base: CanvasNode = {
        id,
        kind,
        x: posX,
        y: posY,
        width: kind === "generate" ? 668 : 260,
        ...(kind === "brief" && {
          title: "新创意需求",
          text: "输入一句想法，开始探索多个差异方向。",
          lockedCount: 0,
          ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
        }),
        ...(kind === "asset" && {
          name: "未上传参考",
          role: "只作参考",
          dimensions: ["palette", "composition", "mood"] as BorrowDimension[],
        }),
        ...(kind === "palette" && {
          name: "月夜紫",
          colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
          lockColor: "#6247EF",
        }),
        ...(kind === "layout" && { layouts: ["大图沉浸", "票面分区"], ratio: "3:4" }),
        ...(kind === "style" && {
          name: "新情绪板",
          images: [],
          tags: [],
          strength: "适中融合",
        }),
        ...(kind === "generate" && {
          source: "待探索",
          status: "idle",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        }),
        ...(kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, base],
        selectedIds: [id],
        drawerOpen: false,
      });
      notify(`已添加「${NODE_META[kind].label}」节点`);
      return id;
    },

    addNodeConnected: (fromId, kind, x, y) => {
      const newId = get().addNode(kind, x, y);
      get().connectNodes(fromId, newId);
      return newId;
    },

    applyTechnique: (techniqueId) => {
      const { techniques, nodes, edges } = get();
      const tech = techniques.find((t) => t.id === techniqueId);
      if (!tech) return;
      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const baseId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const palId = baseId;
      const styleId = baseId + 1;
      const genId = baseId + 2;

      const palNode: CanvasNode = {
        id: palId,
        kind: "palette",
        x: maxRight + 80,
        y: 64,
        width: 248,
        name: `${tech.name.split("·")[0]?.trim() || tech.name}色板`,
        colors: [...tech.colors],
        lockColor: tech.lockColor,
      };
      const styleNode: CanvasNode = {
        id: styleId,
        kind: "style",
        x: maxRight + 80,
        y: 230,
        width: 260,
        name: tech.name,
        images: [],
        tags: [...tech.tags],
        strength: "适中融合",
      };
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: maxRight + 400,
        y: 64,
        width: 668,
        ratio: tech.ratio,
        layouts: [...tech.layouts],
        status: "idle",
        mode: "poster",
        source: `已套用技法：${tech.name}`,
        note: "",
        directions: [],
        borrowIdx: 0,
        keepIdx: 1,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, palNode, styleNode, genNode],
        edges: [...edges, { from: palId, to: genId }, { from: styleId, to: genId }],
        selectedIds: [genId],
        drawerOpen: false,
      });
      notify(`已套用技法卡「${tech.name}」，点击「结合灵感生成」即可换文案重跑`);
    },

    saveCurrentAsTechnique: (genNodeId) => {
      const { nodes, edges, techniques } = get();
      const gen = chooseNode(get(), (n) => n.kind === "generate", genNodeId);
      if (!gen) {
        notify("请先选择一个「探索」节点");
        return;
      }
      const upstream = collectUpstreamNodes(nodes, edges, gen.id);
      const pal = upstream.find((n) => n.kind === "palette");
      const newTech: TechniqueItem = {
        id: `tech-${Date.now()}`,
        name: `收藏技法 ${techniques.length + 1}`,
        description: "仅保存构图、比例与色板",
        badge: "已收藏",
        layouts: gen.layouts?.length ? [...gen.layouts] : ["大图沉浸", "票面分区", "杂志分栏"],
        ratio: gen.ratio || "3:4",
        tags: [],
        colors: pal?.colors?.length
          ? [...pal.colors]
          : gen.directions?.[0]?.artwork.colors || [
              "#0D1229",
              "#24306B",
              "#6247EF",
              "#A594FF",
              "#EEF0FF",
            ],
        lockColor: pal?.lockColor || gen.directions?.[0]?.artwork.accent || "#6247EF",
      };
      set({
        techniques: [newTech, ...techniques],
        drawerOpen: true,
        drawerTab: "techniques",
      });
      notify(`已将当前探索存为脱敏技法卡「${newTech.name}」`);
    },

    importRecipeFile: async (file) => {
      try {
        const text = await file.text();
        const recipe = parseRecipeJson(text);
        const { nodes, edges } = get();
        const idOffset = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
        const idMap = new Map<number, number>();
        const importedNodes: CanvasNode[] = recipe.nodes.map((rn, idx) => {
          const nid = idOffset + idx;
          idMap.set(rn.id, nid);
          return {
            id: nid,
            kind: rn.kind,
            x: maxRight + 100 + rn.x,
            y: rn.y,
            width: rn.kind === "generate" ? 668 : 260,
            ...(rn.kind === "brief" && {
              title: `${recipe.name} · 新需求`,
              text: "请补齐本次项目的文案与必留信息，再触发探索。",
              lockedCount: 0,
              ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
            }),
            ...(rn.kind === "asset" && {
              name: "待补齐参考图",
              role: "只作参考",
              dimensions: ["palette", "composition", "mood"] as BorrowDimension[],
            }),
            ...(rn.kind === "palette" && {
              name: "月夜紫",
              colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
              lockColor: "#6247EF",
            }),
            ...(rn.kind === "style" && {
              name: `${recipe.name} · 情绪板`,
              images: [],
              tags: ["极简留白"],
              strength: "适中融合",
            }),
            ...(rn.kind === "generate" && {
              source: `导入自「${recipe.name}」`,
              ratio: "3:4",
              layouts: ["大图沉浸", "票面分区", "杂志分栏"],
              status: "idle",
              directions: [],
              borrowIdx: 0,
              keepIdx: 0,
            }),
            ...decodeConfiguration(rn),
            ...(rn.kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
          };
        });
        const importedEdges: CanvasEdge[] = recipe.edges
          .map((re) => {
            const from = idMap.get(re.from);
            const to = idMap.get(re.to);
            return from && to ? { from, to } : null;
          })
          .filter((e): e is CanvasEdge => Boolean(e));

        set({
          ...pushHistory(),
          nodes: [...nodes, ...importedNodes],
          edges: [...edges, ...importedEdges],
          selectedIds: importedNodes.map((n) => n.id),
          drawerOpen: false,
        });
        notify(
          `已导入脱敏配方「${recipe.name}」（${importedNodes.length} 个节点），请补齐新项目内容后运行`,
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : "配方导入失败");
      }
    },

    hydrateFromStorage: async () => {
      if (get().loading || get().hydrated) return;
      set({ loading: true, saveError: null });
      try {
        const saved = await loadWorkspaceFromIndexedDb();
        if (!saved) return set({ hydrated: true, loading: false });
        const techniques = saved.techniques.map(
          (t, i) =>
            DEFAULT_TECHNIQUES.find((item) => item.id === t.id) ?? {
              ...t,
              name: `收藏技法 ${saved.techniques.length - i}`,
              description: "仅保存构图、比例与色板",
              tags: [],
            },
        );
        set({
          projectName: saved.projectName || "月球漫游",
          nodes: settledNodes(migrateExample(saved.nodes, saved.edges, initial)),
          edges: saved.edges,
          selectedIds: [],
          collections: saved.collections ?? [],
          techniques: techniques.length ? techniques : DEFAULT_TECHNIQUES,
          hydrated: true,
          loading: false,
        });
      } catch (err) {
        set({ loading: false, saveError: err instanceof Error ? err.message : "恢复失败" });
      }
    },

    quickExploreFromPrompt: (phrase, choice = "auto", onAccepted) => {
      const clean = phrase.trim();
      if (!clean) return;
      const { nodes, edges, selectedIds } = get();
      const activeNode =
        selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

      const previewFirst = !!get().aiConfig.platform && typeof document !== "undefined";
      const submit = (id: number, proposed: Snapshot & { selectedIds: number[] }) => {
        if (previewFirst) {
          void get().runExplore(id, false, { ...proposed, onAccepted });
          return;
        }
        set({ ...pushHistory(), ...proposed });
        void get().runExplore(id);
      };
      const layer = explicitLayer(clean);
      const hasImage = Boolean(activeNode && editSource(activeNode));
      const task = resolveTask(clean, choice, hasImage);
      if (
        choice === "auto" &&
        activeNode?.artwork?.mode !== "visual" &&
        activeNode?.artwork &&
        layer &&
        task === "poster"
      ) {
        const quoted = clean.match(/[「“"【](.+?)[」”"】]/)?.[1];
        const hex = requestedColor(clean);
        if (!hex && !quoted) return notify("请明确输入颜色或用引号标记新文字");
        const nextArt = clone(activeNode.artwork);
        if (hex) nextArt.layerColors = { ...nextArt.layerColors, [layer]: hex };
        if (quoted && layer !== "bg") nextArt[layer] = quoted;
        return get().updateNode(activeNode.id, { artwork: nextArt }, "已更新指定海报图层");
      }
      if (task === "edit") {
        if (activeNode?.kind === "generate") {
          const upstream = collectUpstreamNodes(nodes, edges, activeNode.id);
          const main = mainAsset(upstream);
          const scope = editScope(clean, activeNode.visualTarget);
          if (activeNode.directions?.some((d) => d.artwork.isAiGeneratedImage)) {
            if (activeNode.directions.length === 1)
              return get().openImageEdit(activeNode.id, clean, activeNode.directions[0]!.id, scope);
            return notify("请在具体方向上点「精准修图」，选择要修改的版本");
          }
          if (main) return get().openImageEdit(main.id, clean, undefined, scope);
        }
        if (activeNode && hasImage) return get().openImageEdit(activeNode.id, clean);
        return notify("精准修图需要一张原图，请先选中要修改的图片");
      }
      const detectedMode: ExploreMode = task === "poster" ? "poster" : "visual";
      if (
        task === "style" &&
        activeNode?.kind !== "generate" &&
        !mainAsset(nodes.filter((n) => selectedIds.includes(n.id)))
      )
        return notify("风格探索需要唯一主图，请在参考卡上指定用途");
      if (choice === "auto" && activeNode?.kind === "edit")
        return notify("请指明海报图层，或选择精准修图");
      if (activeNode?.kind === "generate") {
        if (previewFirst && activeNode.status === "running")
          return notify("当前方向正在生成，请完成或停止后再试");
        cancel(activeNode.id);
        submit(activeNode.id, {
          selectedIds,
          edges,
          nodes: nodes.map((n) =>
            n.id === activeNode.id
              ? {
                  ...n,
                  note: clean,
                  ...(choice !== "auto" ? { visualTarget: "auto" as const } : {}),
                  imageTask: choice !== "auto" || task === "style" ? task : undefined,
                  mode:
                    choice === "auto" && task === "poster" && !/海报|排版|活动卡/.test(clean)
                      ? n.mode
                      : detectedMode,
                  status: "stale",
                  stale: true,
                }
              : n,
          ),
        });
        return;
      }

      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const briefId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genId = briefId + 1;
      // Only facts the user wrote are locked; the card name falls back to a short summary.
      const facts = detectedMode === "poster" ? extractBriefFacts(clean) : {};
      const lockedCount = Object.keys(facts).length;
      const briefNode: CanvasNode = {
        id: briefId,
        kind: "brief",
        x: maxRight + 80,
        y: 60,
        width: 260,
        title: facts.title || briefSummary(clean),
        text: clean,
        lockedCount,
        ...(lockedCount ? { lockedFacts: facts } : {}),
        idea: detectedMode === "visual" ? "纯净修复" : "沉浸氛围",
        ideas:
          detectedMode === "visual"
            ? ["纯净修复", "通透玻璃", "哑光浮雕", "色板重塑"]
            : ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
      };
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: maxRight + 400,
        y: 60,
        width: 668,
        mode: detectedMode,
        imageTask: choice !== "auto" || task === "style" ? task : undefined,
        ratio: detectedMode === "visual" ? "1:1" : "3:4",
        frameMode: hasImage && detectedMode === "visual" ? "original" : "crop",
        layouts: ["大图沉浸", "票面分区", "杂志分栏"],
        status: "idle",
        source: "准备生成…",
        note: clean,
        borrowIdx: 0,
        keepIdx: 1,
        directions: [],
      };
      const newEdges: CanvasEdge[] = [...edges, { from: briefId, to: genId }];
      const sources = nodes.filter(
        (n) =>
          selectedIds.includes(n.id) && !n.disabled && (n.kind === "asset" || n.kind === "style"),
      );
      if (sources.filter((n) => n.kind === "style").length > 1)
        return notify("每次探索只连接一张情绪板，请重新选择");
      for (const source of sources) newEdges.push({ from: source.id, to: genId });
      if (sources.length && detectedMode === "poster") {
        delete genNode.layouts;
        delete genNode.ratio;
      }
      submit(genId, {
        nodes: [...nodes, briefNode, genNode],
        edges: newEdges,
        selectedIds: [genId],
      });
    },

    deleteSelected: () => {
      const { selectedIds, nodes, edges } = get();
      if (!selectedIds.length) return;
      const del = new Set(selectedIds);
      const affected = new Set(
        edges.filter((e) => del.has(e.from) && !del.has(e.to)).map((e) => e.to),
      );
      for (const id of del) cancel(id);
      set({
        ...pushHistory(),
        crossMix:
          del.has(get().crossMix.layout?.nodeId ?? -1) ||
          del.has(get().crossMix.color?.nodeId ?? -1)
            ? {}
            : get().crossMix,
        nodes: nodes
          .filter((n) => !del.has(n.id))
          .map((n) => {
            const origins = n.origins;
            if (!origins) return n;
            const { color, layout } = origins;
            if (!del.has(color.nodeId) && !del.has(layout.nodeId)) return n;
            return {
              ...n,
              origins: {
                color: del.has(color.nodeId) ? { ...color, detached: true } : color,
                layout: del.has(layout.nodeId) ? { ...layout, detached: true } : layout,
              },
            };
          }),
        edges: edges.filter((e) => !del.has(e.from) && !del.has(e.to)),
        selectedIds: [],
      });
      scheduleDownstreamExplore([...affected]);
      notify(`已删除 ${selectedIds.length} 个节点（⌘Z 可撤销）`);
    },

    undo: () => {
      const { past, nodes, edges, future } = get();
      const prev = past.at(-1);
      if (!prev) return notify("没有更多撤销记录");
      cancelAll();
      set({
        imageEdit: null,
        pendingEdit: null,
        editingNodeId: null,
        crossMix: {},
        nodes: prev.nodes,
        edges: prev.edges,
        past: past.slice(0, -1),
        future: [{ nodes: settledNodes(nodes), edges }, ...future],
        selectedIds: [],
      });
    },

    redo: () => {
      const { future, nodes, edges, past } = get();
      const next = future[0];
      if (!next) return notify("没有更多重做记录");
      cancelAll();
      set({
        imageEdit: null,
        pendingEdit: null,
        editingNodeId: null,
        crossMix: {},
        nodes: next.nodes,
        edges: next.edges,
        past: [...past, { nodes: settledNodes(nodes), edges }],
        future: future.slice(1),
        selectedIds: [],
      });
    },

    exportRecipe: () => {
      const { projectName, nodes, edges } = get();
      const recipe = buildRecipeFile(projectName, nodes, edges);
      downloadRecipeJson(recipe);
      notify("已导出 .altera.json 配方文件（已脱敏私人文案与原图）");
    },

    resetExample: () => {
      const fresh = createInitialGraph();
      cancelAll();
      set({
        ...pushHistory(),
        projectName: "月球漫游",
        imageEdit: null,
        pendingEdit: null,
        editingNodeId: null,
        nodes: fresh.nodes,
        edges: fresh.edges,
        selectedIds: [6],
        crossMix: {},
      });
      notify("已重置为「月球漫游 · 3 方向示例」");
    },
  };
});

// Debounced Local-First persistence into IndexedDB (with localStorage fallback)
let pendingWrites = Promise.resolve();
let persistTimer: ReturnType<typeof setTimeout> | undefined;
useCanvasStore.subscribe((state, prevState) => {
  if (!state.hydrated || !prevState.hydrated) return;
  if (
    state.nodes === prevState.nodes &&
    state.edges === prevState.edges &&
    state.collections === prevState.collections &&
    state.techniques === prevState.techniques &&
    state.projectName === prevState.projectName
  ) {
    return;
  }
  clearTimeout(persistTimer);
  const persist = () => {
    pendingWrites = pendingWrites
      .then(() =>
        saveWorkspaceToIndexedDb({
          schema: "altera.workspace.v1",
          projectName: state.projectName,
          nodes: settledNodes(state.nodes),
          edges: state.edges,
          collections: state.collections,
          techniques: state.techniques,
          savedAt: Date.now(),
        }),
      )
      .then(() => useCanvasStore.setState({ saveError: null }))
      .catch(() =>
        useCanvasStore.setState({
          saveError: "保存失败，请检查浏览器权限或存储空间，关闭前请导出稿件",
        }),
      );
  };
  if (
    state.past !== prevState.past ||
    state.collections !== prevState.collections ||
    state.techniques !== prevState.techniques ||
    state.edges !== prevState.edges
  )
    persist();
  else persistTimer = setTimeout(persist, 150);
});

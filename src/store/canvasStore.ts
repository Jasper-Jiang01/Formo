import { create } from "zustand";
import {
  analyzeImageWithVlm,
  generateDirectionsWithAi,
  generateImageWithAi,
  loadAiConfig,
  saveAiConfig,
  type AiConfig,
} from "@core/aiClient.ts";
import {
  exportArtworkAsPng,
  exportArtworkAsSvg,
  exportPaletteJson,
  exportReviewPosterPng,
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
} from "./graphHelpers.ts";
import {
  CONCEPT_INFO,
  createInitialGraph,
  DEFAULT_TECHNIQUES,
  ICON_COLOR_INFO,
  LAYOUT_MAP,
  VISUAL_TREATMENT_INFO,
  type Snapshot,
} from "./initialGraph.ts";

interface CanvasState {
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  drawerOpen: boolean;
  drawerTab: "nodes" | "techniques";
  techniques: TechniqueItem[];
  crossMix: CrossMixState;
  hydrated: boolean;
  loading: boolean;
  promptFocusTick: number;
  editingNodeId: number | null;
  pendingEdit: (CanvasNode & { parentId: number }) | null;
  saveError: string | null;
  settingsOpen: boolean;
  aiConfig: AiConfig;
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
  addImageToMoodboard: (nodeId: number, file: File) => Promise<void>;
  toggleGene: (id: number) => void;
  selectIdea: (id: number, idea: string) => void;
  setMixSelection: (id: number, kind: "borrow" | "keep", idx: number) => void;
  clearCrossMix: () => void;
  composeCrossBranchMix: () => void;
  retryDirectionSlot: (genNodeId: number, dirIdx: number) => Promise<void>;
  inlineEditDirectionTitle: (genNodeId: number, dirIdx: number, nextTitle: string) => void;
  updateGenerateConstraint: (
    nodeId: number,
    patch: { mode?: ExploreMode; visualTarget?: VisualTarget; ratio?: string; layouts?: string[] },
  ) => void;
  promoteDirectionToAsset: (genNodeId: number, dirIdx: number) => void;
  decomposeAsset: (id: number) => Promise<void>;
  runExplore: (nodeId: number, automatic?: boolean) => Promise<void>;
  adoptToEdit: (genNodeId: number, overrideIdx?: number) => void;
  branchDirection: (nodeId: number, dirIdx: number) => void;
  exportNodeImage: (nodeId: number, format: "png" | "svg") => Promise<void>;
  exportReviewBoard: (genNodeId?: number) => Promise<void>;
  exportPalette: (nodeId?: number) => void;
  addNode: (kind: Kind, x?: number, y?: number) => number;
  addNodeConnected: (fromId: number, kind: Kind, x: number, y: number) => number;
  applyTechnique: (techniqueId: string) => void;
  saveCurrentAsTechnique: (genNodeId?: number) => void;
  importRecipeFile: (file: File) => Promise<void>;
  hydrateFromStorage: () => Promise<void>;
  quickExploreFromPrompt: (phrase: string) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  exportRecipe: () => void;
  resetExample: () => void;
}

const clone = <T>(v: T): T => structuredClone(v);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const autoRefreshTimers = new Map<number, ReturnType<typeof setTimeout>>();

export const useCanvasStore = create<CanvasState>((set, get) => {
  const initial = createInitialGraph();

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
  const cancelAll = () => {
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
    nodes: initial.nodes,
    edges: initial.edges,
    selectedIds: [6],
    pan: [64, 48],
    scale: 0.72,
    drawerOpen: false,
    drawerTab: "nodes",
    techniques: DEFAULT_TECHNIQUES,
    crossMix: {},
    hydrated: false,
    loading: false,
    promptFocusTick: 0,
    editingNodeId: null,
    pendingEdit: null,
    saveError: null,
    settingsOpen: false,
    aiConfig: loadAiConfig(),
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

    openEditor: (id) => set({ editingNodeId: id, pendingEdit: null, selectedIds: [id] }),

    closeEditor: () => set({ editingNodeId: null, pendingEdit: null }),

    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    updateAiConfig: (cfg) => {
      cancelAll();
      const saved = saveAiConfig(cfg);
      set({ aiConfig: cfg, nodes: settledNodes(get().nodes) });
      if (!saved) return notify("配置已生效，但无法保存到浏览器，请检查存储权限");
      notify(cfg.enabled ? `已启用 BYOK 模型（${cfg.model}）` : "已切换为纯本地零成本模式");
    },

    updateNode: (id, patch, toastMsg) => {
      const { pendingEdit, nodes, edges } = get();
      if (pendingEdit?.id === id) {
        const { parentId: parent, ...draft } = pendingEdit;
        if (!nodes.some((n) => n.id === parent && n.kind === "generate"))
          return notify("来源节点已删除，请重新选择方向");
        const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        set({
          ...pushHistory(),
          nodes: [...nodes, { ...draft, ...patch, id: newId }],
          edges: [...edges, { from: parent, to: newId }],
          selectedIds: [newId],
          editingNodeId: null,
          pendingEdit: null,
        });
      } else {
        const target = nodes.find((n) => n.id === id);
        if (!target) return;
        cancel(id);
        set({ ...pushHistory(), nodes: nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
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
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      })),

    moveNodesBatch: (updates) => {
      if (!updates.length) return;
      const map = new Map(updates.map((u) => [u.id, u]));
      set((s) => ({
        nodes: s.nodes.map((n) => {
          const u = map.get(n.id);
          return u ? { ...n, x: Math.round(u.x), y: Math.round(u.y) } : n;
        }),
      }));
    },

    pushUndoSnapshot: () => set(() => pushHistory()),

    connectNodes: (fromId, toId) => {
      const { nodes, edges } = get();
      const check = connection(nodes, edges, fromId, toId);
      if ("error" in check && check.error) {
        notify(check.error);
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
      if (fromNode && toNode) {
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

    addImageToMoodboard: async (nodeId, file) => {
      try {
        const target = get().nodes.find((n) => n.id === nodeId);
        if (!target) return;
        if ((target.images?.length ?? 0) >= 4) {
          notify("情绪板最多收纳 4 张参考图，请先在编辑中移除一张");
          return;
        }
        const signal = begin(nodeId);
        notify("正在收纳参考图并提取情绪标签…");
        const analyzed = await analyzeImageSource(file);
        if (signal.aborted) return;
        set((s) => {
          const affected = downstream(s.edges, nodeId);
          return {
            ...pushHistory(),
            nodes: s.nodes.map((n) => {
              if (n.id === nodeId) {
                const imgs = [...(n.images || []), analyzed.dataUrl].slice(0, 4);
                const tags = [...new Set([...(n.tags || []), ...analyzed.moodTags])].slice(0, 6);
                return { ...n, images: imgs, tags };
              }
              if (affected.has(n.id) && n.kind === "generate") {
                return { ...n, stale: true, status: "stale" };
              }
              return n;
            }),
          };
        });
        notify(`已将「${analyzed.name}」收入容器情绪板，已更新下游输入…`);
        scheduleDownstreamExplore([nodeId]);
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片读取失败");
      }
    },

    inlineEditDirectionTitle: (genNodeId, dirIdx, nextTitle) => {
      const clean = nextTitle.trim();
      if (get().nodes.find((n) => n.id === genNodeId)?.status === "running") return;
      if (!clean) return;
      cancel(genNodeId);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.directions?.[dirIdx]) return n;
          const nextDirs = n.directions.map((d, idx) =>
            idx === dirIdx ? { ...d, artwork: { ...d.artwork, title: clean } } : d,
          );
          return { ...n, directions: nextDirs };
        }),
      }));
      notify(`已就地微调方向标题为「${clean}」`);
    },

    updateGenerateConstraint: (nodeId, patch) => {
      get().updateNode(nodeId, patch);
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
      const overlapping = nodes.filter((n) => Math.abs(n.x - targetX) < 280);
      const targetY = overlapping.length
        ? Math.max(...overlapping.map((n) => n.y)) + 340
        : gen.y + dirIdx * 48;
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

    setMixSelection: (id, kind, idx) =>
      set((s) => {
        const node = s.nodes.find((n) => n.id === id);
        const dir = node?.directions?.[idx];
        const nextCrossMix: CrossMixState = { ...s.crossMix };
        if (dir) {
          const slot = { nodeId: id, dirIdx: idx, label: dir.label, concept: dir.concept };
          if (kind === "borrow") nextCrossMix.color = slot;
          else nextCrossMix.layout = slot;
        }
        return {
          ...pushHistory(),
          crossMix: nextCrossMix,
          nodes: s.nodes.map((n) =>
            n.id === id
              ? kind === "borrow"
                ? { ...n, borrowIdx: idx }
                : { ...n, keepIdx: idx }
              : n,
          ),
        };
      }),

    clearCrossMix: () => set({ crossMix: {} }),

    composeCrossBranchMix: () => {
      const { crossMix, nodes, edges } = get();
      if (!crossMix.color || !crossMix.layout) {
        notify("请先分别勾选一个方向的「配色」和另一个方向的「版式」");
        return;
      }
      const colorNode = nodes.find((n) => n.id === crossMix.color!.nodeId);
      const layoutNode = nodes.find((n) => n.id === crossMix.layout!.nodeId);
      const colorDir = colorNode?.directions?.[crossMix.color.dirIdx];
      const layoutDir = layoutNode?.directions?.[crossMix.layout.dirIdx];
      if (!colorNode || !layoutNode || !colorDir || !layoutDir) {
        set({ crossMix: {} });
        notify("所选来源方向已不存在，请重新选择");
        return;
      }

      const composed: ArtworkSpec = {
        ...clone(layoutDir.artwork),
        bg: colorDir.artwork.bg,
        fg: colorDir.artwork.fg,
        accent: colorDir.artwork.accent,
        colors: clone(colorDir.artwork.colors),
        layerColors: {},
      };

      const isCrossBranch = colorNode.id !== layoutNode.id;
      const reason = isCrossBranch
        ? `跨分支组合：借 #${colorNode.id}-${colorDir.label}（${colorDir.concept}）配色，留 #${layoutNode.id}-${layoutDir.label}（${layoutDir.concept}）版式`
        : `借 ${colorDir.label} 的配色，留 ${layoutDir.label} 的版式`;

      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const anchor = layoutNode.x >= colorNode.x ? layoutNode : colorNode;
      const editNode: CanvasNode = {
        id: newId,
        kind: "edit",
        x: anchor.x + anchor.width + 72,
        y: Math.round((colorNode.y + layoutNode.y) / 2),
        width: 280,
        status: "ready",
        reason,
        verifiedCount: 4,
        artwork: composed,
      };
      const newEdges: CanvasEdge[] = [...edges, { from: layoutNode.id, to: newId }];
      if (isCrossBranch) {
        newEdges.push({ from: colorNode.id, to: newId });
      }
      set({
        ...pushHistory(),
        nodes: [...nodes, editNode],
        edges: newEdges,
        selectedIds: [newId],
        crossMix: {},
      });
      notify(`已生成组合稿（${reason}）`);
    },

    retryDirectionSlot: async (genNodeId, dirIdx) => {
      const { nodes, edges, aiConfig } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      const curDir = gen?.directions?.[dirIdx];
      if (!gen || !curDir || gen.status === "running") return;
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

      const allLayouts: ArtworkSpec["layout"][] = gen.layouts?.length
        ? gen.layouts.map((name) => LAYOUT_MAP[name] || "hero")
        : ["hero", "ticket", "split", "grid"];
      const usedLayouts = new Set(
        (gen.directions || []).filter((_, i) => i !== dirIdx).map((d) => d.artwork.layout),
      );
      const nextLayout =
        allLayouts.find((l) => l !== curDir.artwork.layout && !usedLayouts.has(l)) ||
        allLayouts[(allLayouts.indexOf(curDir.artwork.layout) + 1) % allLayouts.length]!;

      const altThemes = [
        { bg: "#14192C", fg: "#F5F7FF", accent: "#8B74FF" },
        { bg: "#FFF2DF", fg: "#211B19", accent: "#FF7749" },
        { bg: "#102320", fg: "#E6FAF6", accent: "#14B8A6" },
        { bg: "#1D1622", fg: "#FBF5FF", accent: "#F472B6" },
      ];
      const nextTheme =
        altThemes.find((t) => t.bg.toLowerCase() !== curDir.artwork.bg.toLowerCase()) ||
        altThemes[0]!;

      let aiPick = null;
      if (aiConfig.enabled) {
        notify(`正在为方向 ${curDir.label} 单独换一版…`);
        const outcome = await generateDirectionsWithAi(
          {
            mode: isVisual ? "visual" : "poster",
            visualTarget: gen.visualTarget,
            referenceImages: upstream
              .filter((n) => n.kind === "asset" && n.image)
              .map((n) => n.image!),
            briefTitle: locked?.title || brief?.title || curDir.artwork.title,
            briefText: brief?.text || curDir.artwork.sub,
            idea: brief?.idea || curDir.artwork.idea || "换个比喻",
            note: `${gen.note || ""}（请给出与「${curDir.concept}」明显不同的新构思）`,
            moodTags: style?.tags || [],
            paletteName: pal?.name || "定制色系",
            lockedFacts: locked,
          },
          1,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        aiPick = outcome.data?.[0] ?? null;
        if (outcome.error) {
          return finishRetry(`模型调用失败（${outcome.error}），已保留原方向`);
        }
      }
      let replacement: string | undefined;
      if (
        isVisual &&
        (curDir.artwork.isAiGeneratedImage || (aiConfig.imageModel && aiConfig.enabled))
      ) {
        if (!aiConfig.enabled || !aiConfig.imageModel)
          return finishRetry("请先开启生图模型，已保留原图");
        const image = await generateImageWithAi(
          aiPick?.imagePrompt ||
            brief?.text ||
            gen.note ||
            "Create a fresh visual variation without text",
          aiConfig,
          sourceImage(upstream),
          signal,
        );
        if (signal.aborted) return;
        if (!image.data)
          return finishRetry(`重试失败（${image.error || "未返回图像"}），已保留原图`);
        replacement = image.data;
      }
      const layKey =
        aiPick?.layout &&
        allLayouts.includes(aiPick.layout) &&
        aiPick.layout !== curDir.artwork.layout
          ? aiPick.layout
          : nextLayout;
      const allTreatments: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
      const nextTreat: VisualTreatment =
        aiPick?.visualTreatment && aiPick.visualTreatment !== curDir.artwork.visualTreatment
          ? aiPick.visualTreatment
          : allTreatments[
              (allTreatments.indexOf(curDir.artwork.visualTreatment || "clean") + 1) %
                allTreatments.length
            ]!;
      const info = isVisual ? VISUAL_TREATMENT_INFO[nextTreat] : CONCEPT_INFO[layKey];
      const baseColors = pal?.colors?.length ? pal.colors : curDir.artwork.colors;
      const nextDir: DirectionItem = {
        id: `retry-${genNodeId}-${dirIdx}-${Date.now()}`,
        label: curDir.label,
        concept: aiPick?.concept || `${info.name} · 新版`,
        rationale: aiPick?.rationale || `${info.rationale}（已单独替换 ${curDir.label}）`,
        artwork: {
          ...curDir.artwork,
          ...(replacement
            ? { image: replacement, isAiGeneratedImage: true, iconColorMode: undefined }
            : {}),
          mode: isVisual ? "visual" : "poster",
          visualTreatment: isVisual ? nextTreat : curDir.artwork.visualTreatment,
          layout: layKey,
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
            ? {
                ...n,
                directions: (n.directions || []).map((d, i) => (i === dirIdx ? nextDir : d)),
                lastRunMeta: n.lastRunMeta && {
                  ...n.lastRunMeta,
                  error:
                    n.directions
                      ?.filter((_, i) => i !== dirIdx)
                      .map((d) => d.error)
                      .filter(Boolean)
                      .join("，") || undefined,
                  usedImageGen: !!replacement || n.lastRunMeta.usedImageGen,
                },
              }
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

      // Optional BYOK VLM enhancement (surfaces error clearly if enabled & fails)
      const cfg = get().aiConfig;
      let usedVlm = false;
      let vlmError: string | undefined;
      if (cfg.enabled && asset.image) {
        notify(`正在调用 ${cfg.model} 视觉拆解参考图…`);
        const vlmOutcome = await analyzeImageWithVlm(asset.image, cfg, signal);
        if (signal.aborted) return;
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
      nextNodes = nextNodes.map((n) =>
        linkedGenIds.has(n.id) && n.kind === "generate"
          ? { ...n, ratio: n.ratio || ratio, layouts: n.layouts?.length ? n.layouts : layouts }
          : n,
      );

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

    runExplore: async (nodeId, automatic = false) => {
      const { nodes, edges, aiConfig } = get();
      const gen = nodes.find((n) => n.id === nodeId);
      if (!gen || gen.kind !== "generate" || (automatic && aiConfig.enabled)) return;
      if (gen.status === "running") return;
      const signal = begin(nodeId);

      // 严格只读取已连线的上游节点（支持 asset -> style/palette -> generate 间接上游），绝不偷取画布上未连线的其他节点
      const upstream = collectUpstreamNodes(nodes, edges, nodeId);

      const brief = upstream.find((n) => n.kind === "brief");
      const upstreamAssets = upstream.filter((n) => n.kind === "asset" && n.image);
      const pal = upstream.find((n) => n.kind === "palette");
      const lay = upstream.find((n) => n.kind === "layout");
      const style = upstream.find((n) => n.kind === "style");

      // Respect explicit 4-dimension toggles across ALL connected reference assets
      const hasDim = (a: CanvasNode, dim: BorrowDimension) =>
        (a.dimensions ?? ["palette", "composition", "mood"]).includes(dim);

      const colorAsset = upstreamAssets.find(
        (a) => hasDim(a, "palette") && a.analyzedColors?.length,
      );
      const compAsset = upstreamAssets.find(
        (a) => hasDim(a, "composition") && a.analyzedLayouts?.length,
      );
      const moodAssets = upstreamAssets.filter((a) => hasDim(a, "mood") || hasDim(a, "texture"));

      const baseColors = pal?.colors?.length
        ? pal.colors
        : colorAsset?.analyzedColors?.length
          ? colorAsset.analyzedColors
          : ["#12162E", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"];
      const accent = pal?.lockColor || colorAsset?.analyzedLock || baseColors[2] || "#8B74FF";
      const ratio = gen.ratio || lay?.ratio || compAsset?.analyzedRatio || "3:4";
      const chosenLayouts: ArtworkSpec["layout"][] = (
        gen.layouts?.length
          ? gen.layouts
          : lay?.layouts?.length
            ? lay.layouts
            : compAsset?.analyzedLayouts?.length
              ? compAsset.analyzedLayouts
              : ["大图沉浸", "票面分区", "杂志分栏"]
      ).map((name) => LAYOUT_MAP[name] || "hero");
      const layoutSequence = [...new Set(chosenLayouts)];

      const resolvedMode = inferExploreMode(brief, gen);
      const isVisual = resolvedMode === "visual";

      const img = sourceImage(upstream);
      if (isVisual && !img && !aiConfig.enabled && upstreamAssets.length) {
        jobs.delete(nodeId);
        set((s) => ({
          nodes: s.nodes.map((n) => (n.id === nodeId ? { ...n, status: "stale", stale: true } : n)),
        }));
        return notify("纯视觉本地处理需要主图，请将目标素材设为「作为主图」或「已有原稿」");
      }
      const locked = isVisual ? undefined : brief?.lockedFacts;
      const fallbackNameFromUpstream = gen.note?.slice(0, 12);
      const title = isVisual ? "" : locked?.title || brief?.title || "";
      const sub = isVisual ? "" : locked?.sub || (brief?.text ? brief.text.slice(0, 28) : "");
      const badgeDefault = locked?.badge || "";
      const ctaDefault = locked?.cta || "";
      const combinedMoodTags = [
        ...(style?.tags || []),
        ...moodAssets.flatMap((a) => a.analyzedMoodTags || []),
      ];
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

      const count = Math.max(1, Math.min(4, gen.directionCount || gen.directions?.length || 3));
      const requestedTarget: VisualTarget = gen.visualTarget || "auto";
      const referenceImages = [
        ...new Set([
          ...upstreamAssets.map((a) => a.image).filter((u): u is string => Boolean(u)),
          ...(style?.images || []),
        ]),
      ].slice(0, 2);

      let aiDirs = null;
      let aiError: string | undefined;
      if (aiConfig.enabled) {
        notify(
          `正在调用 ${aiConfig.model} 看图推演 ${count} 个${isVisual ? "纯视觉/图标" : "版式"}方向…`,
        );
        const aiOutcome = await generateDirectionsWithAi(
          {
            mode: resolvedMode,
            visualTarget: requestedTarget,
            referenceImages,
            briefTitle: brief?.title || fallbackNameFromUpstream || "图标视觉探索",
            briefText: brief?.text || gen.note || "保持主体清晰，输出差异化视觉方案",
            idea,
            note: gen.note || "",
            moodTags: style?.strength ? [style.strength, ...uniqueMoodTags] : uniqueMoodTags,
            paletteName: pal?.name || colorAsset?.analyzedPaletteName || "定制色系",
            lockedFacts: locked,
          },
          count,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        aiDirs = aiOutcome.data;
        aiError = aiOutcome.error;
      }

      if (aiError && gen.directions?.length) {
        jobs.delete(nodeId);
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  status: "stale",
                  stale: true,
                  runMessage: undefined,
                  lastRunMeta: { engine: "fallback", model: aiConfig.model, error: aiError },
                }
              : n,
          ),
        }));
        return notify(`模型调用失败（${aiError}），已保留上次结果`);
      }
      // Real image-to-image / image editing in visual mode when imageModel is configured (e.g. Qwen/Qwen-Image-Edit-2509)
      let generatedImages: Array<string | null> = Array.from({ length: count }, () => null);
      const imageErrors: (string | undefined)[] = [];
      if (isVisual && aiConfig.enabled && aiConfig.imageModel && aiDirs && !aiError) {
        setRunStatus(`正在调用 ${aiConfig.imageModel} 基于原图生成 ${count} 版修复结果…`);
        notify(`正在调用 ${aiConfig.imageModel} 进行原图级像素修复…`);
        const imgResults = await Promise.all(
          Array.from({ length: count }, (_, i) => {
            const scopeClause =
              requestedTarget === "subject"
                ? "ONLY modify the foreground subject/icon colors and lighting; keep the background completely unchanged."
                : requestedTarget === "background"
                  ? "ONLY modify the background and ambient lighting; keep the foreground subject/icon completely unchanged."
                  : "Harmonize both subject and background naturally.";
            const p =
              aiDirs?.[i]?.imagePrompt ||
              `Edit the provided image according to: ${brief?.text || gen.note || "enhance clarity and color vibrancy"}. ${scopeClause} No text, no watermark, high quality studio finish.`;
            return generateImageWithAi(p, aiConfig, img, signal);
          }),
        );
        if (signal.aborted) return;
        generatedImages = imgResults.map((r) => r.data);
        imgResults.forEach((result, i) => {
          if (result.error) imageErrors[i] = `${"ABCD"[i]} · ${result.error}`;
        });
        if (imageErrors.length) aiError = imageErrors.filter(Boolean).join("，");
      }
      const latencyMs = Math.round(performance.now() - t0);
      const usedImageGen = generatedImages.some(Boolean);

      const treatmentSequence: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
      const iconColorSequence: IconColorMode[] = ["vivid", "recolor", "warm", "cool"];
      const iconColorIntent =
        isVisual &&
        (requestedTarget === "subject" ||
          (requestedTarget === "auto" && isIconColorRepairIntent(brief, gen)));

      const newDirs: DirectionItem[] = Array.from({ length: count }, (_, i) => {
        const ai = aiDirs?.[i];
        const layKey = layoutSequence[i % layoutSequence.length]!;
        const treat: VisualTreatment =
          ai?.visualTreatment || treatmentSequence[i % treatmentSequence.length]!;
        const effectiveTarget: VisualTarget =
          requestedTarget !== "auto"
            ? requestedTarget
            : ai?.target || (iconColorIntent ? "subject" : "both");
        const iconColorMode: IconColorMode | undefined =
          isVisual && (effectiveTarget === "subject" || effectiveTarget === "both")
            ? iconColorSequence[i % iconColorSequence.length]!
            : undefined;
        const th = themeSets[i % themeSets.length]!;
        const info = iconColorMode
          ? ICON_COLOR_INFO[iconColorMode]
          : isVisual
            ? VISUAL_TREATMENT_INFO[treat]
            : CONCEPT_INFO[layKey];
        const aiImg = generatedImages[i];
        const previous = gen.directions?.[i];
        if (imageErrors[i] && previous?.artwork.mode === resolvedMode) {
          return { ...previous, error: imageErrors[i] };
        }
        const finalImg = aiImg || img;
        return {
          error: imageErrors[i],
          id: `exp-${nodeId}-${i}-${Date.now()}`,
          label: "ABCD"[i] || "A",
          concept: ai?.concept || info.name,
          rationale:
            ai?.rationale ||
            `${info.rationale}${uniqueMoodTags[0] ? ` · 融入「${uniqueMoodTags[0]}」` : ""}`,
          artwork: {
            mode: resolvedMode,
            visualTreatment: treat,
            visualTarget: effectiveTarget,
            isAiGeneratedImage: Boolean(aiImg),
            iconColorMode: aiImg ? undefined : iconColorMode,
            iconTint: !aiImg && iconColorMode ? accent : undefined,
            layout: layKey,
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
      });

      const sourceLabel = aiDirs
        ? `AI 推演 ${count} 方向${borrowSummaryParts.length ? ` · ${borrowSummaryParts.slice(0, 2).join(" / ")}` : ""}`
        : borrowSummaryParts.length
          ? `${borrowSummaryParts.slice(0, 2).join(" + ")} · ${count} 方向`
          : `已生成 ${count} 个差异方向`;

      const lastRunMeta: CanvasNode["lastRunMeta"] = aiConfig.enabled
        ? aiDirs || usedImageGen
          ? {
              engine: "ai",
              model: aiConfig.model,
              imageModel: aiConfig.imageModel || undefined,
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
            ? {
                ...n,
                mode: resolvedMode,
                ratio: newDirs[0]?.artwork.ratio,
                directions: newDirs,
                borrowIdx: 0,
                keepIdx: Math.min(1, newDirs.length - 1),
                stale: false,
                status: "ready",
                runMessage: undefined,
                lastRunMeta,
                source: sourceLabel,
              }
            : n,
        ),
      }));
      notify(
        imageErrors.length
          ? `部分方向未完成，已保留旧稿或本地预览（${aiError}）`
          : aiDirs
            ? `AI 模型（${aiConfig.model}）已生成 ${count} 个差异化方向`
            : aiError
              ? `模型调用失败（${aiError}），已降级为本地规则生成`
              : `已结合上游参考与勾选基因卡，生成 ${count} 个差异方向`,
      );
    },

    adoptToEdit: (genNodeId, overrideIdx) => {
      const { nodes } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      if (!gen?.directions?.length) return notify("请先生成至少一个方向");

      const borrowIdx = overrideIdx ?? gen.borrowIdx ?? 0;
      const keepIdx = overrideIdx ?? gen.keepIdx ?? 0;
      const colorDir = gen.directions[borrowIdx] || gen.directions[0]!;
      const layoutDir = gen.directions[keepIdx] || gen.directions[0]!;

      const composed: ArtworkSpec = {
        ...clone(layoutDir.artwork),
        bg: colorDir.artwork.bg,
        fg: colorDir.artwork.fg,
        accent: colorDir.artwork.accent,
        colors: clone(colorDir.artwork.colors),
        layerColors: {},
      };

      const reason =
        borrowIdx === keepIdx
          ? `采用方向 ${colorDir.label}（${colorDir.concept}）`
          : `借 ${colorDir.label} 的配色，留 ${layoutDir.label} 的版式`;

      // Negative ID is private to the dialog. Allocate the real node only on save.
      const x = gen.x + gen.width + 68;
      const y = Math.max(
        gen.y,
        ...nodes.filter((n) => Math.abs(n.x - x) < 280).map((n) => n.y + 440),
      );
      const pendingEdit = {
        parentId: gen.id,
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

    exportNodeImage: async (nodeId, format) => {
      const node = get().nodes.find((n) => n.id === nodeId);
      const artwork = node?.artwork || node?.directions?.[node.keepIdx ?? 0]?.artwork;
      if (!artwork) return notify("当前节点暂无可导出的画面");
      const baseName = (artwork.title || get().projectName || "altera-design").replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        "-",
      );
      try {
        if (format === "png") {
          await exportArtworkAsPng(artwork, baseName, 2);
          notify(`已导出高清 2× PNG 图片：${baseName}.png`);
        } else {
          await exportArtworkAsSvg(artwork, baseName);
          notify(`已导出可编辑矢量图：${baseName}.svg`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片导出失败");
      }
    },

    exportReviewBoard: async (genNodeId) => {
      const { projectName } = get();
      const target = chooseNode(
        get(),
        (n) => n.kind === "generate" && !!n.directions?.length,
        genNodeId,
      );
      if (!target?.directions?.length) {
        notify("请选择一个已有结果的探索节点");
        return;
      }
      try {
        notify("正在生成评审对比长图…");
        await exportReviewPosterPng(projectName, target.directions);
        notify("已导出评审对比长图（带概念说明与 Explored with Altera 标识）");
      } catch (err) {
        notify(err instanceof Error ? err.message : "评审对比图导出失败");
      }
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
          tags: ["极简留白"],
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
          nodes: settledNodes(saved.nodes),
          edges: saved.edges,
          selectedIds: [],
          techniques: techniques.length ? techniques : DEFAULT_TECHNIQUES,
          hydrated: true,
          loading: false,
        });
      } catch (err) {
        set({ loading: false, saveError: err instanceof Error ? err.message : "恢复失败" });
      }
    },

    quickExploreFromPrompt: (phrase) => {
      const clean = phrase.trim();
      if (!clean) return;
      const { nodes, edges, selectedIds } = get();
      const activeNode =
        selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

      // Context-aware AI bar: act directly on the selected node when applicable!
      if (activeNode?.kind === "edit" && activeNode.artwork) {
        const colorWords: Record<string, string> = {
          橙: "#FF7749",
          紫: "#8B74FF",
          蓝: "#3B82F6",
          青: "#14B8A6",
          绿: "#10B981",
          红: "#EF4444",
          粉: "#F472B6",
          黄: "#FACC15",
          白: "#FFFFFF",
          黑: "#111217",
        };
        const hex =
          clean.match(/#[0-9a-f]{6}/i)?.[0] ||
          Object.entries(colorWords).find(([w]) => clean.includes(w))?.[1];
        const quoted = clean.match(/[「“"【](.+?)[」”"】]/)?.[1];
        const isIconTarget =
          activeNode.artwork.mode === "visual" &&
          !clean.includes("背景") &&
          !clean.includes("底色");
        const nextArt = clone(activeNode.artwork);
        if (activeNode.artwork.isAiGeneratedImage)
          return notify("该图为合成位图，请在探索节点修改要求后重新生图");
        if (isIconTarget && hex) {
          nextArt.iconColorMode = "recolor";
          nextArt.iconTint = hex;
          set((s) => ({
            ...pushHistory(),
            nodes: s.nodes.map((n) =>
              n.id === activeNode.id
                ? { ...n, artwork: nextArt, reason: `图标本体改色（${hex}）：${clean}` }
                : n,
            ),
          }));
          notify(`已直接调整图标本体颜色为 ${hex}（背景保持不变）`);
          return;
        }
        const layer = clean.includes("副标题")
          ? "sub"
          : clean.includes("标题")
            ? "title"
            : clean.includes("背景") || clean.includes("底色")
              ? "bg"
              : "cta";
        if (hex) nextArt.layerColors = { ...(nextArt.layerColors || {}), [layer]: hex };
        if (quoted && layer !== "bg") nextArt[layer] = quoted.slice(0, 32);
        if (hex || quoted) {
          set((s) => ({
            ...pushHistory(),
            nodes: s.nodes.map((n) =>
              n.id === activeNode.id
                ? { ...n, artwork: nextArt, reason: `AI 局部微调：${clean}` }
                : n,
            ),
          }));
          notify(`已直接微调「编辑」节点：${clean}`);
          return;
        }
      }
      if (activeNode?.kind === "generate") {
        cancel(activeNode.id);
        set((s) => ({
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            n.id === activeNode.id ? { ...n, note: clean, status: "stale", stale: true } : n,
          ),
        }));
        void get().runExplore(activeNode.id);
        return;
      }

      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const briefId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genId = briefId + 1;
      const detectedMode: ExploreMode =
        /图标|icon|logo|修复|修图|图片修改|纯图|无字|不要文字|不需要文字|去字|重绘/i.test(clean)
          ? "visual"
          : "poster";

      const briefNode: CanvasNode = {
        id: briefId,
        kind: "brief",
        x: maxRight + 80,
        y: 60,
        width: 260,
        title: clean.slice(0, 14),
        text: clean,
        lockedCount: 0,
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
        ratio: detectedMode === "visual" ? "1:1" : "3:4",
        layouts: ["大图沉浸", "票面分区", "杂志分栏"],
        status: "idle",
        source: "准备生成…",
        note: clean,
        borrowIdx: 0,
        keepIdx: 1,
        directions: [],
      };
      const newEdges: CanvasEdge[] = [...edges, { from: briefId, to: genId }];
      // If user currently selected an asset node before typing in bottom bar, wire it into the new explore!
      if (activeNode?.kind === "asset") {
        newEdges.push({ from: activeNode.id, to: genId });
      }
      set({
        ...pushHistory(),
        nodes: [...nodes, briefNode, genNode],
        edges: newEdges,
        selectedIds: [genId],
      });
      void get().runExplore(genId);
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
        nodes: nodes.filter((n) => !del.has(n.id)),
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
    state.techniques !== prevState.techniques ||
    state.edges !== prevState.edges
  )
    persist();
  else persistTimer = setTimeout(persist, 150);
});

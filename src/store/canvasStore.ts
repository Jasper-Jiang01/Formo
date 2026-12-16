import { createAutosave } from "./autosave.ts";
import { exploreEdges, selectNodes } from "./graphIndex.ts";
import {
  capabilities,
  preferences,
  savePreferences,
  effectiveConfig,
  qualityNames,
  type Capabilities,
} from "@core/platform.ts";
import { canFollowEdit, editInputChanged, snapshotOrigin, syncEditInputs } from "@core/editInputs.ts";
import { syncMixNodes } from "@core/mixEngine.ts";
import { temporal } from "zundo";
import { create } from "zustand";
import { loadAiConfig, saveAiConfig } from "@core/aiConfig.ts";
import { connection, NODE_META } from "@core/graph.ts";
import {
  settledNodes,
  loadWorkspaceFromIndexedDb,
  saveWorkspaceToIndexedDb,
} from "@core/persistence.ts";
import {
  loadSharedAssetLibrary,
  mergeAssetCollections,
  saveSharedAssetLibrary,
} from "@core/assetLibraryStorage.ts";
import { dehydrateHistoryImages, rehydrateHistoryImages } from "@core/mediaAssets.ts";
import { updateProjectMeta } from "@core/projects.ts";
import { decodeConfiguration, parseRecipeJson } from "@core/recipe.ts";
import type { BorrowDimension, CanvasEdge, CanvasNode, TechniqueItem } from "@core/types.ts";
import { collectUpstreamNodes, chooseNode, findVisibleViewportSlot, freeSlot, inferExploreMode } from "./graphHelpers.ts";
import {
  createInitialGraph,
  migrateExample,
  DEFAULT_TECHNIQUES,
  type Snapshot,
} from "./initialGraph.ts";
import { boardPatch, referencePlan, type ReferencePhoto } from "@core/references.ts";
import { recordVersion } from "@core/versions.ts";
import { contentNodes, moveCards } from "./positions.ts";
import type { CanvasState, ActionContext } from "./canvasState.ts";
import { createExplorationActions } from "./explorationActions.ts";
import { createBriefActions } from "./briefActions.ts";
import { createReferenceActions } from "./referenceActions.ts";
import { createDirectionActions } from "./directionActions.ts";
import { createCommandActions } from "./commandActions.ts";
import { createExportActions } from "./exportActions.ts";
import { createEditorActions } from "./editorActions.ts";
import { createGroupActions } from "./groupActions.ts";
import { pruneGroupsForNodes } from "@core/canvasGroups.ts";

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const autoRefreshTimers = new Map<number, ReturnType<typeof setTimeout>>();

// zundo calls partialize twice even for UI changes. Reuse the result for the
// same immutable snapshot, including running jobs that must settle for redo.
const historyNodes = new WeakMap<CanvasNode[], CanvasNode[]>();
function snapshotNodes(nodes: CanvasNode[]) {
  const cached = historyNodes.get(nodes);
  if (cached) return cached;
  const base = contentNodes(nodes);
  const snapshot =
    historyNodes.get(base) === base ? nodes : dehydrateHistoryImages(settledNodes(nodes));
  historyNodes.set(nodes, snapshot);
  return snapshot;
}

let pendingHistory: { active: boolean; beforeRun?: CanvasNode } = { active: false };

function withBeforeRun(nodes: CanvasNode[], beforeRun?: CanvasNode): CanvasNode[] {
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
  return dehydrateHistoryImages(settledNodes(previous));
}

export const useCanvasStore = create<CanvasState>()(
  temporal(
    (commit, get) => {
      // Update previews atomically with their inputs, including undo, hydration and asynchronous results.
      const set = (update: Partial<CanvasState> | ((state: CanvasState) => Partial<CanvasState>)) =>
        commit((state) => {
          const patch = typeof update === "function" ? update(state) : update;
          if (patch === state || (!patch.nodes && !patch.edges)) return patch;
          const nodes = patch.nodes ?? state.nodes;
          const edges = patch.edges ?? state.edges;
          const synced = syncEditInputs(syncMixNodes(nodes, edges), edges);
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
        attachment?: string,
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
          set({ approval: { id: ++approvalId, photos, model, estimate, fullImage, attachment, resolve } });
        });
      };
      const fileReads = new Map<number, symbol>();
      const cancelAll = () => {
        fileReads.clear();
        revision++;
        for (const id of jobs.keys()) cancel(id);
        for (const id of autoRefreshTimers.keys()) cancel(id);
      };
      const syncTemporalIfReset = () => {
        const t = useCanvasStore.temporal.getState();
        if (!get().past.length && !get().future.length && (t.pastStates.length || t.futureStates.length)) {
          t.clear();
        }
      };
      const pushHistory = (beforeRun?: CanvasNode): Partial<CanvasState> => {
        syncTemporalIfReset();
        pendingHistory = { active: true, beforeRun };
        return {};
      };

      const notify = (msg: string, action?: { label: string; onClick: () => void }) => {
        clearTimeout(toastTimer);
        set({ toast: msg, toastAction: action ?? null });
        toastTimer = setTimeout(() => set({ toast: null, toastAction: null }), action ? 5200 : 3400);
      };

      /**
       * 上游输入源变化时：
       * - 纯本地模式（零延迟零费用）：自动防抖刷新下游「探索」节点；
       * - 云端模型已开启时：仅标记下游「待更新」，由用户确认后再点一次生成，避免连线/勾选时误烧 API。
       */
      const scheduleDownstreamExplore = (changedNodeIds: number[], autoRefresh = true) => {
        const { nodes, edges, aiConfig } = get();
        const { byId } = selectNodes(nodes);
        const expandedIds = new Set<number>(changedNodeIds);
        for (const cid of changedNodeIds) {
          const node = byId.get(cid);
          if (node?.groupId) expandedIds.add(node.groupId);
        }
        // One hop plus moodboard assets. Sampling and provenance never propagate.
        for (const { from, to } of edges) {
          if (expandedIds.has(from) && byId.get(from)?.kind === "asset" && byId.get(to)?.kind === "style")
            expandedIds.add(to);
        }
        const targetGenIds = new Set(changedNodeIds.filter((id) => byId.get(id)?.kind === "generate"));
        for (const { from, to } of edges) {
          if (expandedIds.has(from) && byId.get(from)?.kind !== "generate" && byId.get(to)?.kind === "generate")
            targetGenIds.add(to);
        }
        if (!targetGenIds.size) return;

        for (const id of targetGenIds) cancel(id);
        set((s) => ({
          nodes: s.nodes.map((n) =>
            targetGenIds.has(n.id) ? { ...n, stale: true, status: "stale", runMessage: undefined } : n,
          ),
        }));
        if (aiConfig.enabled || !autoRefresh) return;
        for (const gid of targetGenIds) {
          const timer = setTimeout(() => {
            autoRefreshTimers.delete(gid);
            if (!get().aiConfig.enabled) void get().runExplore(gid, true);
          }, 240);
          autoRefreshTimers.set(gid, timer);
        }
      };

      const exploreTarget = (from: number) => {
        const { nodes, edges, selectedIds } = get();
        const targets = exploreEdges(nodes, edges, from);
        if (targets.length <= 1) return targets[0];
        const selected = targets.filter((e) => selectedIds.includes(e.to));
        if (selected.length === 1) return selected[0];
        notify("已连接多个探索，请在目标探索卡上点击「重新探索」");
        return null;
      };
      const afterQuickConnect = (id: number) => {
        if (!get().aiConfig.enabled) return void get().runExplore(id);
        notify("已定位到探索，点击「开始探索」确认本次模型调用");
      };

      const context: ActionContext = {
        get, set, pushHistory, notify, begin, cancel, jobs, fileReads, getRevision: () => revision,
        approve, exploreTarget, afterQuickConnect, scheduleDownstreamExplore,
      };
      return {
        ...createExplorationActions(context),
        ...createBriefActions(context),
        ...createReferenceActions(context),
        ...createDirectionActions(context),
        ...createCommandActions(context),
        ...createExportActions(context),
        ...createEditorActions(context),
        ...createGroupActions(context),
        projectId: "default",
        projectName: "月球漫游",
        imageEdit: null,
        approval: null,
        nodes: initial.nodes,
        edges: initial.edges,
        groups: [],
        selectedGroupId: null,
        selectedIds: [6],
        pan: [64, 48],
        scale: 0.72,
        drawerOpen: false,
        drawerTab: "nodes",
        collections: [],
        techniques: DEFAULT_TECHNIQUES,
        crossMix: {},
        hydrated: false,
        loading: false,
        promptFocusTick: 0,
        editingNodeId: null,
        pendingEdit: null,
        saveError: null,
        settingsOpen: false,
        exportOpen: false,
        setExportOpen: (exportOpen) => set({ exportOpen }),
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
        toastAction: null,
        renamingNodeId: null,
        hoveredEdge: null,
        selectedDirections: [],
        selectedLayer: null,
        past: [],
        future: [],

        setRenamingNodeId: (renamingNodeId) => set({ renamingNodeId }),
        setHoveredEdge: (hoveredEdge) => set({ hoveredEdge }),
        clearHoveredEdge: (id) =>
          set((s) => (s.hoveredEdge?.id === id ? { hoveredEdge: null } : s)),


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
            scheduleDownstreamExplore([id]);
          }
          if (toastMsg) notify(toastMsg);
        },

        duplicateNode: (id) => {
          const { nodes } = get();
          const target = nodes.find((n) => n.id === id);
          if (!target) return;
          const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const parentGroup = target.groupId
            ? nodes.find((n) => n.id === target.groupId && n.kind === "style")
            : undefined;
          const nextX = parentGroup
            ? Math.round(parentGroup.x + parentGroup.width + 48)
            : Math.round(target.x + Math.max(target.width, 320) + 32);
          const nextY = freeSlot(nodes, nextX, Math.max(36, target.y), Math.max(target.width, 320), 300);
          const copy: CanvasNode = {
            ...settledNodes([target])[0]!,
            groupId: undefined,
            ...(target.editLink
              ? { editLink: undefined, origins: snapshotOrigin(target, nodes), reason: "独立副本" }
              : {}),
            id: newId,
            x: nextX,
            y: nextY,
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

        moveNode: (id, x, y) => {
          const node = selectNodes(get().nodes).byId.get(id);
          if (!node || (node.x === x && node.y === y)) return;
          commit((s) => ({ nodes: s.nodes.map((n) => n === node ? { ...n, x, y } : n) }));
        },

        moveNodesBatch: (updates) => {
          const nodes = get().nodes;
          const moved = moveCards(nodes, updates);
          if (moved !== nodes) commit({ nodes: moved });
        },

        pushUndoSnapshot: () => set(() => pushHistory()),

        connectNodes: (fromId, toId) => {
          const { nodes, edges } = get();
          if (nodes.some((n) => n.id === toId && n.branchBase)) {
            notify("此分支固定使用来源快照。如需连接新输入，请新建探索");
            return false;
          }
          if (nodes.some((n) => n.id === fromId && n.kind === "generate") &&
              nodes.some((n) => n.id === toId && n.kind === "generate")) {
            notify("探索节点包含多个方向，请先连接到编辑节点选定方向，再从编辑节点继续探索");
            return false;
          }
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
          if (check.replace && typeof window !== "undefined" && typeof window.confirm === "function" &&
              !window.confirm("此输入已有连接，是否替换为新来源？")) return false;
          const singleBase = target?.kind === "edit" || target?.kind === "export";
          const nextEdges = check.replace
            ? edges.filter((e) => e.to !== toId || (!singleBase && e.from !== check.replace!.from))
            : [...edges];
          nextEdges.push({ from: fromId, to: toId });
          const fromNode = nodes.find((n) => n.id === fromId);
          const nextNodes =
            target?.kind === "mix" && fromNode
              ? nodes.map((n) => {
                  if (n.id !== toId) return n;
                  const patch =
                    fromNode.kind === "palette"
                      ? { palette: `pal:${fromId}` }
                      : fromNode.kind === "style"
                        ? { palette: `style:${fromId}` }
                        : fromNode.kind === "asset"
                          ? { image: `asset:${fromId}` }
                          : null;
                  return patch ? { ...n, mixPicks: { ...n.mixPicks, ...patch } } : n;
                })
              : nodes;
          set({
            ...pushHistory(),
            nodes: nextNodes,
            edges: nextEdges,
          });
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
          set({ ...pushHistory(), edges: nextEdges });
          notify("已断开连线，已更新下游输入（⌘Z 可撤销）");
          scheduleDownstreamExplore([toId]);
        },

        setPan: (pan) => set({ pan }),

        setViewportState: (pan, scale) => {
          const current = get();
          if (scale !== current.scale || pan[0] !== current.pan[0] || pan[1] !== current.pan[1])
            set({ pan, scale });
        },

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

        review: null,
        addNode: (kind, x, y) => {
          const { nodes, pan, scale } = get();
          const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const width =
            kind === "generate"
              ? 668
              : kind === "palette"
                ? 428
                : kind === "brief"
                  ? 380
                  : kind === "mix"
                    ? 360
                    : kind === "asset"
                      ? 320
                      : 260;
          const estH = kind === "generate" ? 440 : 280;
          let posX: number;
          let posY: number;
          if (x !== undefined && y !== undefined) {
            posX = x;
            posY = y;
          } else if (typeof window !== "undefined" && window.innerWidth > 0 && window.innerHeight > 0) {
            const slot = findVisibleViewportSlot(
              nodes,
              pan,
              scale,
              window.innerWidth,
              window.innerHeight,
              width,
              estH,
            );
            posX = x ?? slot.x;
            posY = y ?? slot.y;
          } else {
            posX = x ?? 120 + (nodes.length % 3) * 48;
            posY = y !== undefined ? y : freeSlot(nodes, posX, 120 + (nodes.length % 2) * 36, width, estH);
          }
          const base: CanvasNode = {
            id,
            kind,
            x: posX,
            y: posY,
            width,
            ...(kind === "brief" && {
              title: "",
              text: "",
              lockedCount: 0,
              lockedSnippets: [],
              ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
            }),
            ...(kind === "asset" && {
              name: "未上传参考",
              role: "只作参考",
              dimensions: ["palette", "composition", "mood"] as BorrowDimension[],
            }),
            ...(kind === "palette" && {
              name: "新色板",
              colors: [],
              lockColor: "",
              lockedColors: [],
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
            ...(kind === "mix" && {
              status: "idle",
              reason: "从左侧「探索 / 配色 / 参考」拖线连入，按维度自由混搭",
              mixPicks: {},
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
          const parent = get().nodes.find((n) => n.id === fromId);
          if (kind === "generate" && parent?.kind === "generate") {
            const dirs = parent.directions ?? [];
            const selected = get().selectedDirections.filter((d) => d.nodeId === fromId);
            const index = dirs.length === 1 ? 0 : selected.length === 1
              ? dirs.findIndex((d) => d.id === selected[0]?.directionId) : -1;
            if (index < 0) {
              notify("请选中一个具体方向，再创建子分支");
              return fromId;
            }
            get().branchDirection(fromId, index, undefined, { x, y });
            return get().selectedIds[0] ?? fromId;
          }
          const newId = get().addNode(kind, x, y);
          get().connectNodes(fromId, newId);
          return newId;
        },

        applyTechnique: (techniqueId) => {
          const { techniques, nodes, edges, selectedIds } = get();
          const tech = techniques.find((t) => t.id === techniqueId);
          if (!tech) return;
          const techMode = tech.mode ?? "poster";
          const activeSubject =
            techMode === "visual" && selectedIds.length === 1
              ? nodes.find(
                  (n) =>
                    n.id === selectedIds[0] &&
                    !n.disabled &&
                    ((n.kind === "edit" && Boolean(n.artwork?.image || n.image)) ||
                      (n.kind === "asset" &&
                        Boolean(n.image) &&
                        (n.role === "作为主图" || n.role === "已有原稿"))),
                )
              : undefined;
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
          const stylePatch = tech.styleRefs?.length
            ? boardPatch(
                tech.styleRefs.slice(0, 4).map((ref) => ({
                  image: ref.image,
                  dimensions: ref.dimensions ? [...ref.dimensions] : undefined,
                  analyzedColors: ref.analyzedColors ? [...ref.analyzedColors] : undefined,
                  analyzedLock: ref.analyzedLock,
                  analyzedMoodTags: ref.analyzedMoodTags ? [...ref.analyzedMoodTags] : undefined,
                  analyzedLayouts: ref.analyzedLayouts ? [...ref.analyzedLayouts] : undefined,
                })),
              )
            : { images: [], imageSettings: undefined };
          const styleNode: CanvasNode = {
            id: styleId,
            kind: "style",
            x: maxRight + 80,
            y: 230,
            width: 260,
            name: tech.name,
            ...stylePatch,
            tags: [...tech.tags],
            strength: tech.styleStrength || "适中融合",
            ...(tech.styleDnaSummary
              ? { styleDna: { sourceHash: `recipe:${tech.id}`, summary: tech.styleDnaSummary } }
              : {}),
          };
          const genNode: CanvasNode = {
            id: genId,
            kind: "generate",
            x: maxRight + 400,
            y: 64,
            width: 668,
            ratio: tech.ratio,
            layouts: techMode === "poster" && tech.layouts.length ? [...tech.layouts] : undefined,
            exploreDimension: tech.exploreDimension,
            divergence: tech.divergence,
            directionCount: tech.directionCount ?? 3,
            status: "idle",
            mode: techMode,
            source: `已套用配方：${tech.name}`,
            note: "",
            directions: [],
            borrowIdx: 0,
            keepIdx: 1,
          };
          const nextEdges: CanvasEdge[] = [
            ...edges,
            { from: palId, to: genId },
            { from: styleId, to: genId },
            ...(activeSubject ? [{ from: activeSubject.id, to: genId }] : []),
          ];
          set({
            ...pushHistory(),
            nodes: [...nodes, palNode, styleNode, genNode],
            edges: nextEdges,
            selectedIds: [genId],
            drawerOpen: false,
          });
          notify(
            activeSubject
              ? `已套用视觉配方「${tech.name}」并自动接入当前主图，点击「开始探索」即可出同系列图`
              : techMode === "visual"
                ? `已套用视觉配方「${tech.name}」，连入任意主图或编辑稿即可生成同系列风格`
                : `已套用技法卡「${tech.name}」，点击「结合灵感生成」即可换文案重跑`,
          );
        },

        saveCurrentAsTechnique: (genNodeId) => {
          const { nodes, edges, techniques } = get();
          const gen = chooseNode(get(), (n) => n.kind === "generate", genNodeId);
          if (!gen) {
            notify("请先选择一个「探索」节点");
            return;
          }
          const upstream = collectUpstreamNodes(nodes, edges, gen.id);
          const brief = upstream.find((n) => n.kind === "brief");
          const pal = upstream.find((n) => n.kind === "palette");
          const style = upstream.find((n) => n.kind === "style");
          const plan = referencePlan(upstream);
          const resolvedMode = inferExploreMode(brief, gen);
          const isVisual = resolvedMode === "visual";
          const tags = [...new Set([...(style?.tags ?? []), ...plan.moods])].slice(0, 6);
          const dimLabelMap: Record<string, string> = {
            smart: "智能发散",
            style: "风格",
            composition: "构图",
            palette: "配色",
            texture: "材质",
            concept: "创意概念",
          };
          const dimLabel = dimLabelMap[gen.exploreDimension || "smart"] || "智能发散";
          const count = gen.directionCount || gen.directions?.length || 3;
          const styleRefs = plan.refs
            .filter((r) => r.role !== "作为主图" && r.role !== "已有原稿" && r.role !== "Logo")
            .slice(0, 4)
            .map((r) => ({
              image: r.image,
              dimensions: r.dimensions ? [...r.dimensions] : undefined,
              analyzedColors: r.analyzedColors ? [...r.analyzedColors] : undefined,
              analyzedLock: r.analyzedLock,
              analyzedMoodTags: r.analyzedMoodTags ? [...r.analyzedMoodTags] : undefined,
              analyzedLayouts: r.analyzedLayouts ? [...r.analyzedLayouts] : undefined,
            }));
          const descParts = [
            isVisual ? "纯视觉配方" : "海报配方",
            dimLabel,
            `${count} 方向`,
            styleRefs.length ? `${styleRefs.length} 张风格参考图` : undefined,
            !styleRefs.length && style?.styleDna?.summary ? "含风格 DNA" : undefined,
            tags.length ? tags.slice(0, 2).join(" / ") : "含色板与画幅",
          ].filter(Boolean);
          const newTech: TechniqueItem = {
            id: `tech-${Date.now()}`,
            name: `${isVisual ? "视觉配方" : "收藏技法"} ${techniques.length + 1}`,
            description: descParts.join(" · "),
            badge: isVisual ? "视觉配方" : "海报配方",
            mode: resolvedMode,
            exploreDimension: gen.exploreDimension,
            divergence: gen.divergence,
            directionCount: count,
            styleStrength: style?.strength,
            styleDnaSummary: style?.styleDna?.summary,
            styleRefs: styleRefs.length ? styleRefs : undefined,
            layouts: isVisual
              ? []
              : gen.layouts?.length
                ? [...gen.layouts]
                : ["大图沉浸", "票面分区", "杂志分栏"],
            ratio: gen.ratio || (isVisual ? "1:1" : "3:4"),
            tags,
            colors: pal?.colors?.length
              ? [...pal.colors]
              : plan.color?.analyzedColors?.length
                ? [...plan.color.analyzedColors]
                : gen.directions?.[0]?.artwork.colors || [
                    "#0D1229",
                    "#24306B",
                    "#6247EF",
                    "#A594FF",
                    "#EEF0FF",
                  ],
            lockColor:
              pal?.lockColor ||
              plan.color?.analyzedLock ||
              gen.directions?.[0]?.artwork.accent ||
              "#6247EF",
          };
          set({
            techniques: [newTech, ...techniques],
            drawerOpen: true,
            drawerTab: "techniques",
          });
          notify(`已将当前探索存为脱敏${isVisual ? "视觉配方" : "技法卡"}「${newTech.name}」`);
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
            const pid = get().projectId;
            const [saved, sharedAssets] = await Promise.all([
              loadWorkspaceFromIndexedDb(pid),
              loadSharedAssetLibrary(),
            ]);
            if (!saved) {
              return set({
                collections: mergeAssetCollections(get().collections, sharedAssets),
                hydrated: true,
                loading: false,
              });
            }
            const techniques = saved.techniques.map(
              (t, i) =>
                DEFAULT_TECHNIQUES.find((item) => item.id === t.id) ?? {
                  ...t,
                  name: `收藏技法 ${saved.techniques.length - i}`,
                  description: "仅保存构图、比例与色板",
                  tags: [],
                },
            );
            const restoredNodes = settledNodes(migrateExample(saved.nodes, saved.edges, initial));
            set({
              projectName: saved.projectName || "月球漫游",
              nodes: restoredNodes,
              edges: saved.edges,
              groups: pruneGroupsForNodes(saved.groups ?? [], restoredNodes),
              selectedGroupId: null,
              selectedIds: [],
              collections: mergeAssetCollections(saved.collections ?? [], sharedAssets),
              techniques: techniques.length ? techniques : DEFAULT_TECHNIQUES,
              hydrated: true,
              loading: false,
            });
          } catch (err) {
            set({ loading: false, saveError: err instanceof Error ? err.message : "恢复失败" });
          }
        },

        openProject: async (projectId, fallbackName) => {
          if (get().hydrated && get().projectId === projectId) return;
          if (get().hydrated) {
            await workspaceSave.flush().catch(() => undefined);
          }
          cancelAll();
          useCanvasStore.temporal.getState().clear();
          set({
            projectId,
            hydrated: false,
            loading: true,
            saveError: null,
            selectedIds: [],
            selectedDirections: [],
            selectedLayer: null,
            editingNodeId: null,
            imageEdit: null,
            pendingEdit: null,
            crossMix: {},
          });
          try {
            const [saved, sharedAssets] = await Promise.all([
              loadWorkspaceFromIndexedDb(projectId),
              loadSharedAssetLibrary(),
            ]);
            if (!saved) {
              const fresh = createInitialGraph();
              set({
                projectId,
                projectName: fallbackName || "月球漫游",
                nodes: fresh.nodes,
                edges: fresh.edges,
                groups: [],
                selectedGroupId: null,
                collections: sharedAssets,
                techniques: DEFAULT_TECHNIQUES,
                hydrated: true,
                loading: false,
              });
              return;
            }
            const techniques = saved.techniques.map(
              (t, i) =>
                DEFAULT_TECHNIQUES.find((item) => item.id === t.id) ?? {
                  ...t,
                  name: `收藏技法 ${saved.techniques.length - i}`,
                  description: "仅保存构图、比例与色板",
                  tags: [],
                },
            );
            const restoredNodes = settledNodes(migrateExample(saved.nodes, saved.edges, initial));
            set({
              projectId,
              projectName: saved.projectName || fallbackName || "未命名探索",
              nodes: restoredNodes,
              edges: saved.edges,
              groups: pruneGroupsForNodes(saved.groups ?? [], restoredNodes),
              selectedGroupId: null,
              collections: mergeAssetCollections(saved.collections ?? [], sharedAssets),
              techniques: techniques.length ? techniques : DEFAULT_TECHNIQUES,
              hydrated: true,
              loading: false,
            });
          } catch (err) {
            set({ loading: false, saveError: err instanceof Error ? err.message : "恢复项目失败" });
          }
        },

        setProjectName: (name) => {
          const clean = name.trim();
          if (!clean) return;
          set({ projectName: clean });
          try {
            updateProjectMeta(get().projectId, { name: clean, updatedAt: Date.now() });
          } catch {
            // ignore in headless test environments
          }
        },

        deleteSelected: () => {
          const { selectedIds, selectedGroupId, nodes, edges, groups } = get();
          if (!selectedIds.length) {
            if (selectedGroupId) get().ungroupCanvasGroup(selectedGroupId);
            return;
          }
          const del = new Set(selectedIds);
          const affected = new Set(
            edges.filter((e) => del.has(e.from) && !del.has(e.to)).map((e) => e.to),
          );
          for (const id of del) {
            fileReads.delete(id);
            cancel(id);
          }
          const nextNodes = nodes
            .filter((n) => !del.has(n.id))
            .map((n) => {
              let next = n.groupId && del.has(n.groupId) ? { ...n, groupId: undefined } : n;
              if (next.sourceRef && del.has(next.sourceRef.nodeId))
                next = { ...next, sourceRef: { ...next.sourceRef, detached: true } };
              const origins = next.origins;
              if (!origins) return next;
              const { color, layout } = origins;
              if (!del.has(color.nodeId) && !del.has(layout.nodeId)) return next;
              return {
                ...next,
                origins: {
                  color: del.has(color.nodeId) ? { ...color, detached: true } : color,
                  layout: del.has(layout.nodeId) ? { ...layout, detached: true } : layout,
                },
              };
            });
          set({
            ...pushHistory(),
            crossMix:
              del.has(get().crossMix.layout?.nodeId ?? -1) ||
              del.has(get().crossMix.color?.nodeId ?? -1)
                ? {}
                : get().crossMix,
            nodes: nextNodes,
            edges: edges.filter((e) => !del.has(e.from) && !del.has(e.to)),
            groups: pruneGroupsForNodes(groups, nextNodes),
            selectedGroupId: null,
            selectedIds: [],
            selectedDirections: [],
            selectedLayer: null,
          });
          scheduleDownstreamExplore([...affected]);
          notify(`已删除 ${selectedIds.length} 个节点（⌘Z 可撤销）`);
        },

        undo: () => {
          syncTemporalIfReset();
          const t = useCanvasStore.temporal.getState();
          if (!t.pastStates.length) return notify("没有更多撤销记录");
          cancelAll();
          t.undo();
          set({
            imageEdit: null,
            pendingEdit: null,
            editingNodeId: null,
            crossMix: {},
            nodes: rehydrateHistoryImages(get().nodes),
            edges: get().edges,
            selectedIds: [],
            selectedDirections: [],
            selectedLayer: null,
          });
        },

        redo: () => {
          syncTemporalIfReset();
          const t = useCanvasStore.temporal.getState();
          if (!t.futureStates.length) return notify("没有更多重做记录");
          cancelAll();
          t.redo();
          set({
            imageEdit: null,
            pendingEdit: null,
            editingNodeId: null,
            crossMix: {},
            nodes: rehydrateHistoryImages(get().nodes),
            edges: get().edges,
            selectedIds: [],
            selectedDirections: [],
            selectedLayer: null,
          });
        },

        resetExample: () => {
          const fresh = createInitialGraph();
          cancelAll();
          set({
            ...pushHistory(),
            projectId: "default",
        projectName: "月球漫游",
            imageEdit: null,
            pendingEdit: null,
            editingNodeId: null,
            nodes: fresh.nodes,
            edges: fresh.edges,
            groups: [],
            selectedGroupId: null,
            selectedIds: [6],
            selectedDirections: [],
            selectedLayer: null,
            crossMix: {},
          });
          notify("已重置为「月球漫游 · 3 方向示例」");
        },
      };
    },
    {
      limit: 40,
      partialize: (state): Snapshot => ({
        nodes: snapshotNodes(state.nodes),
        edges: state.edges,
        groups: state.groups,
      }),
      handleSet: (handle) => (pastState, replace, currentState, deltaState) => {
        if (!pendingHistory.active) return;
        const { beforeRun } = pendingHistory;
        pendingHistory = { active: false };
        const snap = typeof pastState === "function" ? undefined : (pastState as Partial<Snapshot>);
        const adjusted: Snapshot = {
          nodes: withBeforeRun(snap?.nodes ?? [], beforeRun),
          edges: snap?.edges ?? [],
          groups: snap?.groups ?? [],
        };
        (
          handle as (
            past: Snapshot,
            replace: unknown,
            current: Snapshot,
            delta?: Partial<Snapshot> | null,
          ) => void
        )(adjusted, replace, currentState, deltaState);
      },
    },
  ),
);

useCanvasStore.temporal.subscribe((tState, prevTState) => {
  if (
    tState.pastStates === prevTState.pastStates &&
    tState.futureStates === prevTState.futureStates
  ) {
    return;
  }
  useCanvasStore.setState({
    past: tState.pastStates as Snapshot[],
    future: [...tState.futureStates].reverse() as Snapshot[],
  });
});

export const workspaceSave = createAutosave(
  async () => {
    const state = useCanvasStore.getState();
    if (!state.hydrated) return;
    const now = Date.now();
    await saveWorkspaceToIndexedDb(
      {
        schema: "altera.workspace.v1",
        graphVersion: 2,
        projectName: state.projectName,
        nodes: settledNodes(state.nodes),
        edges: state.edges,
        groups: state.groups,
        collections: state.collections,
        techniques: state.techniques,
        savedAt: now,
      },
      state.projectId,
    );
    try {
      if (typeof localStorage !== "undefined") {
        updateProjectMeta(state.projectId, {
          name: state.projectName,
          updatedAt: now,
          nodeCount: state.nodes.length,
        });
      }
    } catch {
      // ignore in headless environments
    }
  },
  (saveError) => {
    if (useCanvasStore.getState().saveError !== saveError) useCanvasStore.setState({ saveError });
  },
);

useCanvasStore.subscribe((state, previous) => {
  if (!state.hydrated || !previous.hydrated) return;
  if (state.collections !== previous.collections) {
    void saveSharedAssetLibrary(state.collections);
  }
  const immediate = state.edges !== previous.edges ||
    state.groups !== previous.groups ||
    state.collections !== previous.collections || state.techniques !== previous.techniques;
  if (immediate || state.nodes !== previous.nodes || state.projectName !== previous.projectName)
    workspaceSave.changed(immediate);
});

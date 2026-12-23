import { sampleWorkflowPalettes } from "@core/workflowPlan.ts";
import { canvasStarter } from "./canvasStarter.ts";
import { inspirationText, rollInspiration } from "@core/inspiration.ts";
import { createAutosave } from "./autosave.ts";
import { exploreEdges, selectNodes } from "./graphIndex.ts";
import {
  capabilities,
  configForTask,
  creditShortfall,
  needsCloudAuth,
  reportCreditShortfall,
  quote,
  preferences,
  savePreferences,
  effectiveConfig,
  qualityNames,
  type Capabilities,
} from "@core/platform.ts";
import { canFollowEdit, editInputChanged, snapshotOrigin, syncEditInputs } from "@core/editInputs.ts";
import { liveCreativeTask } from "@core/creativeTask.ts";
import { normalizeDirectionLabels } from "@core/explorationSettings.ts";
import { mixInputStamp, mixPicksForNewSource, syncMixNodes } from "@core/mixEngine.ts";
import { syncDnaNodes, dnaInputError } from "@core/designDeconstruct.ts";
import { temporal } from "zundo";
import { create } from "zustand";
import { loadAiConfig, saveAiConfig } from "@core/aiConfig.ts";
import { connection, NODE_META } from "@core/graph.ts";
import { createDefaultModel3dState } from "@core/model3d.ts";
import { createDefaultMockupState } from "@core/mockupEngine.ts";
import {
  checkpointWorkspace,
  type PersistedWorkspace,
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
import { resolveProjectName, updateProjectMeta } from "@core/projects.ts";
import { DNA_DIMENSION_META, type CanvasEdge, type CanvasNode } from "@core/types.ts";
import { collectUpstreamNodes, primaryInputs, estimatedWidth, estimatedHeight, findVisibleViewportSlot, focusNodePatch, freeSlot } from "./graphHelpers.ts";
import {
  createInitialGraph,
  migrateExample,
  DEFAULT_TECHNIQUES,
  type Snapshot,
} from "./initialGraph.ts";
import { type ReferencePhoto } from "@core/references.ts";
import { recordVersion } from "@core/versions.ts";
import { contentNodes, moveCards } from "./positions.ts";
import type { CanvasState, ActionContext, ApprovalOptions } from "./canvasState.ts";
import { createExplorationActions } from "./explorationActions.ts";
import { createBriefActions } from "./briefActions.ts";
import { DEFAULT_MATERIAL, syncMaterialInputs } from "@core/material.ts";
import { MUTATION_WIDTH, mutationState, syncMutationInputs } from "@core/mutation.ts";
import { createMutationActions } from "./mutationActions.ts";
import { createImageNodeActions } from "./imageNodeActions.ts";
import { createMaterialActions } from "./materialActions.ts";
import { createReferenceActions } from "./referenceActions.ts";
import { createDirectionActions } from "./directionActions.ts";
import { createMatrixActions } from "./matrixActions.ts";
import { createCommandActions } from "./commandActions.ts";
import { createCreativeGraphActions } from "./creativeGraph.ts";
import { createExportActions } from "./exportActions.ts";
import { createEditorActions } from "./editorActions.ts";
import { createWorkflowRunActions } from "./workflowRunActions.ts";
import { createGroupActions } from "./groupActions.ts";
import { createTechniqueActions } from "./techniqueActions.ts";
import { EXPLORATION_CARD_WIDTH,pruneGroupsForNodes } from "@core/canvasGroups.ts";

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

export function openCreditPacks() {
  useCanvasStore.getState().setSettingsOpen(true);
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
          let synced = sampleWorkflowPalettes(normalizeDirectionLabels(nodes), edges);
          let previous = patch.projectId !== undefined || patch.hydrated !== undefined || patch.projectName !== undefined
            ? synced : state.nodes;
          // Settle the DAG before publishing. A changed preview can feed another tool
          // in any order, but each pass advances at least one edge.
          for (let step = 0; step <= nodes.length; step++) {
            const before = synced;
            synced = syncMaterialInputs(synced, edges);
            synced = syncMutationInputs(synced, edges);
            synced = syncEditInputs(synced, edges);
            synced = syncDnaNodes(synced, edges);
            // Cancel before composing previews, including during the confirmation dialog.
            for (const id of jobs.keys()) {
              const old = selectNodes(state.nodes).byId.get(id);
              if (old?.kind !== "mix") continue;
              const current = selectNodes(synced).byId.get(id);
              if (!current || current.disabled ||
                  mixInputStamp(old, state.nodes, state.edges) !== mixInputStamp(current, synced, edges)) {
                cancel(id);
                if (current?.status === "running") {
                  synced = synced.map((n) => n.id === id
                    ? { ...n, status: n.artwork ? "ready" : "idle", runMessage: undefined }
                    : n);
                }
              }
            }
            synced = syncMixNodes(synced, edges);
            if (previous !== synced) {
              const prior = selectNodes(previous).byId;
              const changedOutputs = new Set<number>();
              for (const n of synced) {
                const old = prior.get(n.id);
                if (!old || n === old || old.kind !== n.kind) continue;
                if (n.kind !== "edit" && n.kind !== "generate" && n.kind !== "dna" && n.kind !== "mix") continue;
                if (n.artwork !== old.artwork || n.disabled !== old.disabled || !!n.stale !== !!old.stale ||
                    n.decomposition !== old.decomposition || n.directions !== old.directions ||
                    (n.kind === "generate" && n.status !== old.status && (n.status === "error" || n.status === "running"))) {
                  changedOutputs.add(n.id);
                }
              }
              if (changedOutputs.size) {
                const byId = selectNodes(synced).byId;
                for (const { from, to } of edges) {
                  if (changedOutputs.has(from) && byId.get(to)?.kind === "style") changedOutputs.add(to);
                }
                const invalidate = new Set(edges.filter((e) => changedOutputs.has(e.from) &&
                  byId.get(e.to)?.kind === "generate" && !byId.get(e.to)?.branchBase).map((e) => e.to));
                for (const id of invalidate) cancel(id);
                if (invalidate.size) synced = synced.map((n) =>
                  invalidate.has(n.id) && (!n.stale || n.status !== "stale")
                    ? { ...n, status: "stale", stale: true, runMessage: undefined } : n);
              }
            }
            if (before === synced) break;
            previous = before;
          }
          if (jobs.size && synced !== nodes) {
            for (const id of jobs.keys()) {
              if (synced.some((n,i) => n.id === id && n.kind === "generate" &&
                n.status === "stale" && nodes[i]?.status !== "stale"))
                cancel(id);
            }
          }
          const result = synced === nodes ? patch : { ...patch, nodes: synced };
          // Remove dead pointers before a future node can reuse a deleted ID.
          if (state.creativeTask && !("creativeTask" in patch) && synced.length < state.nodes.length)
            return { ...result, creativeTask: liveCreativeTask(state.creativeTask, synced) };
          return result;
        });
      const initial = createInitialGraph();
      const developerConfig = loadAiConfig();
      // The old quality selector has been retired. Never revive a hidden premium selection.
      const savedQuality = preferences(developerConfig).quality;
      const preferredQuality = savedQuality === "high" ? "balanced" : savedQuality;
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
      let clipboard: { nodes: CanvasNode[]; edges: CanvasEdge[]; pasteCount: number } | null = null;
      let revision = 0;
      let openProjectSeq = 0;
      let approvalId = 0;
      const approve = (
        photos: ReferencePhoto[],
        signal: AbortSignal,
        model: string,
        estimate: number | undefined,
        options: ApprovalOptions,
      ) => {
        if (signal.aborted) return Promise.resolve(null);
        const service = get().service;
        return new Promise<ReferencePhoto[] | null>((done) => {
          const abort = () => resolve(false);
          const resolve = (allow: boolean, chosen?: number[]) => {
            signal.removeEventListener("abort", abort);
            const current = get().service;
            if (allow && service && current !== service &&
                (!current || JSON.stringify(current.catalog) !== JSON.stringify(service.catalog) ||
                  JSON.stringify(current.tier) !== JSON.stringify(service.tier) ||
                  current.maxTask !== service.maxTask || current.authenticated !== service.authenticated)) {
              allow = false;
              notify("平台报价或权限已变化，请重新确认");
            }
            if (allow && current && creditShortfall(estimate, current.usage.available)) {
              allow = false;
              reportCreditShortfall(options.title, estimate, current.usage.available);
            }
            if (get().approval?.resolve === resolve) set({ approval: null });
            done(
              allow && !signal.aborted
                ? photos.filter((p, i) => p.required || !chosen || chosen.includes(i))
                : null,
            );
          };
          // Reuse the final balance check without opening or replacing a pending dialog.
          // Login is handled by ImageApproval so it can route to the auth screen.
          if (options.alreadyConfirmed && !needsCloudAuth(service)) {
            resolve(true);
            return;
          }
          get().approval?.resolve(false);
          signal.addEventListener("abort", abort, { once: true });
          set({
            approval: {
              id: ++approvalId,
              ...options,
              photos,
              model,
              estimate,
              resolve,
            },
          });
        });
      };
      const fileReads = new Map<number, symbol>();
      const cancelAll = () => {
        get().approval?.resolve(false);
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
        // Follow only live inputs, stopping at independent edits and palette snapshots.
        for (const id of expandedIds) {
          for (const edge of edges) {
            if (edge.from !== id) continue;
            const next = byId.get(edge.to);
            if (next && (canFollowEdit(next) || next.kind === "style" || next.kind === "dna"))
              expandedIds.add(next.id);
          }
        }
        const targetGenIds = new Set(changedNodeIds.filter((id) => byId.get(id)?.kind === "generate"));
        for (const { from, to } of edges) {
          const toKind = byId.get(to)?.kind;
          if (expandedIds.has(from) && byId.get(from)?.kind !== "generate" && toKind === "generate")
            targetGenIds.add(to);
        }
        if (!targetGenIds.size) return;

        for (const id of targetGenIds) cancel(id);
        set((s) => ({
          nodes: s.nodes.map((n) =>
            targetGenIds.has(n.id)
              ? { ...n, stale: true, status: "stale", runMessage: undefined }
              : n,
          ),
        }));
        if (aiConfig.enabled || !autoRefresh) return;
        for (const gid of targetGenIds) {
          const timer = setTimeout(() => {
            autoRefreshTimers.delete(gid);
            if (!get().aiConfig.enabled && get().nodes.find((n) => n.id === gid)?.exploreView !== "matrix") void get().runExplore(gid, "automatic");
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
        flushWorkspace: async () => {
          await workspaceSave.flush();
          if (get().saveError) throw new Error("任务编号保存失败，未提交生成。请检查本机存储空间");
        },
        approve, exploreTarget, afterQuickConnect, scheduleDownstreamExplore,
      };
      return {
        ...createExplorationActions(context),
        ...createBriefActions(context),
        ...createReferenceActions(context),
        ...createImageNodeActions(context),
        ...createMutationActions(context),
        ...createMaterialActions(context),
        ...createDirectionActions(context),
        ...createMatrixActions(context),
        ...createCommandActions(context),
        ...createCreativeGraphActions(context),
        ...createExportActions(context),
        ...createEditorActions(context),
        ...createWorkflowRunActions(context),
        ...createGroupActions(context),
        ...createTechniqueActions(context),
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
        lastAddedNode: null,
        editingNodeId: null,
        pendingEdit: null,
        saveError: null,
        saving: false,
        streamingImages: {},
        settingsOpen: false,
        exportOpen: false,
        setExportOpen: (exportOpen) => set({ exportOpen }),
        aiConfig: effectiveConfig("smart", preferredQuality, developerConfig),
        developerConfig,
        serviceMode: "smart",
        quality: preferredQuality,
        requestAi: async (task, label, signal, image) => {
          const project = get().projectId;
          if (!get().service) await get().refreshPlatform();
          if (signal.aborted || project !== get().projectId) return null;
          const cfg = configForTask(get().aiConfig, task);
          if (!cfg.platform) throw new Error(get().serviceError || "平台模型暂不可用，请稍后重试");
          const price = quote(cfg.platform, task);
          const photos = image ? [{ image, scope: label, required: true }] : [];
          const ok = await approve(photos, signal, price.label, price.cost, {
            title: label,
            description: task === "plan" ? "根据提示调整配色，保留锁定色" :
              task === "vision" ? "发送 1 张缩略图，分析画面风格" :
              task === "mask" ? "发送原图与选区，生成 1 张预览" : "发送原图，生成 1 张精修预览",
            fullImage: task === "edit" || task === "mask",
            confirmLabel: task === "vision" ? "确认分析" : "确认生成",
          });
          return ok && !signal.aborted && project === get().projectId ? cfg : null;
        },
        refreshPlatform: () => {
          if (refreshing) return refreshing;
          refreshing = (async () => {
            let service: Capabilities | undefined, serviceError: string | undefined;
            try {
              service = await capabilities();
            } catch (err) {
              const rawMsg = err instanceof Error ? err.message : String(err ?? "");
              if (import.meta.env?.DEV) {
                console.warn("[refreshPlatform] failed:", err);
              }
              serviceError =
                err instanceof Error &&
                (rawMsg.includes("内测邀请") ||
                  rawMsg.includes("登录") ||
                  rawMsg.includes("令牌") ||
                  rawMsg.includes("JWKS") ||
                  rawMsg.includes("验签"))
                  ? rawMsg
                  : import.meta.env?.DEV && rawMsg
                    ? `暂时无法连接平台（${rawMsg}）`
                    : "暂时无法连接平台，仍可使用本机工具";
            }
            const { serviceMode, quality, developerConfig } = get();
            const nextAiConfig = effectiveConfig(serviceMode, quality, developerConfig, service);
            set({
              service,
              serviceError,
              ...(serviceMode === "smart" || nextAiConfig.platform
                ? {
                    serviceMode: nextAiConfig.platform ? "smart" : serviceMode,
                    aiConfig: nextAiConfig,
                  }
                : {}),
            });
          })().finally(() => {
            refreshing = undefined;
          });
          return refreshing;
        },
        reconnectPlatform: async () => {
          const projectId = get().projectId;
          notify("正在重新连接平台…");
          await get().refreshPlatform();
          if (projectId !== get().projectId) return;
          const { service, serviceError, aiConfig } = get();
          if (serviceError) {
            notify(serviceError, { label: "重新连接平台", onClick: get().reconnectPlatform });
          } else if (needsCloudAuth(service)) {
            notify("平台已连接，请先登录后使用 AI");
          } else if (aiConfig.platform) {
            notify("平台已连接，可以重新发起生成");
          } else {
            notify("当前没有可用的平台模型，仍可使用本机工具");
          }
        },
        setService: (serviceMode, quality, dev) => {
          cancelAll();
          const { service, nodes } = get();
          const developerConfig = dev ? { ...dev, platform: undefined } : get().developerConfig;
          const stored = !dev || saveAiConfig(developerConfig);
          const saved = savePreferences(serviceMode, quality);
          const aiConfig = effectiveConfig(serviceMode, quality, developerConfig, service);
          set({ developerConfig, serviceMode, quality, aiConfig, nodes: settledNodes(nodes) });
          if (serviceMode === "smart" && !service) {
            void get().refreshPlatform();
          }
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
            if (target.kind === "asset" && patch.role !== undefined)
              patch = { ...patch, referenceOnly: patch.role === "只作参考" };
            if (target.kind === "edit" && patch.artwork && editInputChanged(patch, target))
              return notify("预览方向已变化，未覆盖当前稿件，请重新打开编辑");
            // The graph synchronizer cancels mix jobs on changed inputs and clears
            // the running state together. Removing the job here would skip that reset.
            if (target.kind !== "mix") cancel(id);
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
            // Mutation previews are local drafts. Only adoption changes the published image.
            if (target.kind === "brief" && "inspiration" in patch) {
              if (patch.text !== undefined && patch.text !== target.text) scheduleDownstreamExplore([id], false);
            } else if (target.kind === "generate" && (patch.matrix || patch.exploreView)) {
              if (patch.exploreView === "normal" && patch.exploreDimension !== target.exploreDimension)
                scheduleDownstreamExplore([id], false);
            } else if (target.kind !== "mutation" || !patch.mutation)
              scheduleDownstreamExplore([id], target.kind !== "material" && target.kind !== "mutation");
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

        hasCopiedNodes: () => Boolean(clipboard && clipboard.nodes.length > 0),

        copySelectedNodes: () => {
          const { nodes, edges, selectedIds } = get();
          if (!selectedIds.length) return false;
          const picked = new Set(selectedIds);
          // Include member assets when a style container node is copied
          for (const n of nodes) {
            if (n.groupId !== undefined && picked.has(n.groupId)) {
              picked.add(n.id);
            }
          }
          const sourceNodes = nodes.filter((n) => picked.has(n.id));
          if (!sourceNodes.length) return false;
          const settled = settledNodes(sourceNodes).map((n) => {
            const orig = nodes.find((item) => item.id === n.id)!;
            const cloned = structuredClone(n);
            if (cloned.groupId !== undefined && !picked.has(cloned.groupId)) {
              cloned.groupId = undefined;
            }
            if (cloned.editLink && (cloned.editLink.sourceId === undefined || !picked.has(cloned.editLink.sourceId))) {
              cloned.editLink = undefined;
              cloned.origins = cloned.origins ?? snapshotOrigin(orig, nodes);
              cloned.reason = "独立副本";
            }
            return cloned;
          });
          const internalEdges = edges
            .filter((e) => picked.has(e.from) && picked.has(e.to))
            .map((e) => ({ ...e }));
          clipboard = { nodes: settled, edges: internalEdges, pasteCount: 0 };
          const primaryCount = selectedIds.length;
          notify(
            primaryCount === 1
              ? `已复制「${NODE_META[sourceNodes[0]!.kind].label}」节点，按 ⌘V / Ctrl+V 粘贴`
              : `已复制 ${primaryCount} 个节点，按 ⌘V / Ctrl+V 粘贴`,
          );
          return true;
        },

        pasteCopiedNodes: () => {
          if (!clipboard || !clipboard.nodes.length) return [];
          const { nodes, edges } = get();
          clipboard.pasteCount += 1;
          const offset = 44 * clipboard.pasteCount;
          let nextId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const idMap = new Map<number, number>();
          for (const n of clipboard.nodes) {
            idMap.set(n.id, nextId++);
          }
          const pastedNodes: CanvasNode[] = clipboard.nodes.map((src) => {
            const cloned = structuredClone(src);
            const mappedId = idMap.get(src.id)!;
            const mappedGroupId =
              cloned.groupId !== undefined ? idMap.get(cloned.groupId) : undefined;
            const mappedEditLink =
              cloned.editLink && cloned.editLink.sourceId !== undefined && idMap.has(cloned.editLink.sourceId)
                ? { ...cloned.editLink, sourceId: idMap.get(cloned.editLink.sourceId)! }
                : cloned.editLink;
            return {
              ...cloned,
              id: mappedId,
              x: Math.round(cloned.x + offset),
              y: Math.round(cloned.y + offset),
              groupId: mappedGroupId,
              editLink: mappedEditLink,
            };
          });
          const pastedEdges: CanvasEdge[] = clipboard.edges
            .map((e) => {
              const from = idMap.get(e.from);
              const to = idMap.get(e.to);
              return from !== undefined && to !== undefined
                ? { ...e, from, to }
                : null;
            })
            .filter((e): e is CanvasEdge => e !== null);
          const topLevelIds = pastedNodes
            .filter((n) => n.groupId === undefined)
            .map((n) => n.id);
          const newSelected = topLevelIds.length ? topLevelIds : pastedNodes.map((n) => n.id);
          set((s) => ({
            ...pushHistory(),
            ...focusNodePatch(s.lastAddedNode, newSelected[0]!),
            nodes: [...nodes, ...pastedNodes],
            edges: [...edges, ...pastedEdges],
            selectedIds: newSelected,
          }));
          notify(
            newSelected.length === 1
              ? `已粘贴「${NODE_META[pastedNodes[0]!.kind].label}」节点`
              : `已粘贴 ${newSelected.length} 个节点`,
          );
          return newSelected;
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

        connectNodes: (fromId, toId, dimension) => {
          const { nodes, edges } = get();
          if (nodes.some((n) => n.id === toId && n.branchBase)) {
            notify("此分支固定使用来源快照。如需连接新输入，请新建探索");
            return false;
          }
          const check = connection(nodes, edges, fromId, toId, dimension);
          if ("error" in check && check.error) {
            notify(check.error);
            return false;
          }
          const target = nodes.find((n) => n.id === toId);
          if (target?.kind === "edit" && !canFollowEdit(target)) {
            notify("此卡已保存为独立稿，请连接新的编辑卡，原稿已保留");
            return false;
          }
          if (
            check.replace &&
            typeof window !== "undefined" &&
            typeof window.confirm === "function" &&
            !window.confirm(dimension
              ? `「${DNA_DIMENSION_META[dimension].label}」已有来源，是否替换？`
              : "此输入已有连接，是否替换为新来源？")
          )
            return false;
          const singleBase = target?.kind === "palette" || target?.kind === "dna" || target?.kind === "mockup" || target?.kind === "edit" || target?.kind === "export" || target?.kind === "material" || target?.kind === "mutation";
          const nextEdges = check.replace
            ? edges.filter((e) => {
                if (e.to !== toId) return true;
                if (dimension) return e.dimension !== dimension;
                return !!e.dimension || (!singleBase && e.from !== check.replace!.from);
              })
            : [...edges];
          nextEdges.push(dimension ? { from: fromId, to: toId, dimension } : { from: fromId, to: toId });
          const fromNode = nodes.find((n) => n.id === fromId);
          const selectedSlot = fromNode?.directions?.find((dir) =>
            get().selectedDirections.some((sel) => sel.nodeId === fromId && sel.directionId === dir.id));
          // keepIdx is the mix layout pick, not the user's current canvas selection.
          const preferred = selectedSlot ?? (target?.kind === "mockup" ? fromNode?.directions?.[fromNode.keepIdx ?? 0] : undefined);
          const slot = preferred ?? fromNode?.directions?.find((d) => !d.error);
          const nextNodes =
            (target?.kind === "material" || target?.kind === "mutation" || ((target?.kind === "generate" || target?.kind === "dna" || target?.kind === "mockup") && fromNode?.kind === "generate")) && fromNode
              ? nodes.map((n) => n.id === toId ? {
                  ...n, upstreamDirectionLabel: slot?.label,
                } : n)
              : target?.kind === "mockup" && target.upstreamDirectionLabel
              ? nodes.map((n) => n.id === toId ? { ...n, upstreamDirectionLabel: undefined } : n)
              : target?.kind === "mix" && fromNode
              ? nodes.map((n) => {
                  if (n.id !== toId) return n;
                  const selected = get().selectedDirections.filter((d) => d.nodeId === fromId);
                  const nextPicks = mixPicksForNewSource(fromNode, n.mixPicks, dimension,
                    selected.map((d) => d.directionId));
                  return nextPicks ? { ...n, mixPicks: nextPicks } : n;
                })
              : target?.kind === "edit" && fromNode
                ? nodes.map((n) =>
                    n.id === toId
                      ? {
                          ...n,
                          artwork: n.editLink?.sourceId === fromNode.id ? n.artwork : undefined,
                          image: undefined,
                          editLink: { sourceId: fromNode.id, label: slot?.label, directionId: slot?.id },
                        }
                      : n,
                  )
                : nodes;
          set({
            ...pushHistory(),
            nodes: nextNodes,
            edges: nextEdges,
          });
          const toNode = nodes.find((n) => n.id === toId);
          if (dimension && fromNode && toNode) {
            const dimLabel = DNA_DIMENSION_META[dimension].label;
            const hint = dnaInputError(nodes, [{ from: fromId, to: toId, dimension }], toId, false);
            notify(hint ?? `已连接「${dimLabel}」到「${NODE_META[toNode.kind].label}」${dimension === "typography" ? "，仅海报模式生效" : ""}`);
          } else if (toNode?.kind === "edit") {
            notify(get().nodes.find((n) => n.id === toId)?.reason || "已连接编辑预览");
          } else if (toNode?.kind === "palette") {
            notify("已记录取色来源，色板独立保存，点击「从连线取色」可更新颜色");
          } else if (fromNode && toNode) {
            notify(
              `已连接「${NODE_META[fromNode.kind].label}」→「${NODE_META[toNode.kind].label}」，已更新输入`,
            );
          }
          if (toNode?.kind === "generate" && toNode.exploreDimension !== "breed" &&
              primaryInputs(collectUpstreamNodes(get().nodes, nextEdges, toId), toNode.upstreamDirectionLabel).length > 1) {
            notify("有多个主图，请在探索输入中选择哪张图片只作参考");
            scheduleDownstreamExplore([toId], false);
            return true;
          }
          scheduleDownstreamExplore([toId], target?.kind !== "material" && target?.kind !== "mutation");
          return true;
        },

        transplantDnaToAsset: (fromId, targetAssetId, dimension) => {
          const { nodes, edges } = get();
          if (fromId === targetAssetId) return null;
          const fromNode = nodes.find((n) => n.id === fromId && ["asset", "dna", "style"].includes(n.kind));
          const targetAsset = nodes.find((n) => n.id === targetAssetId && n.kind === "asset");
          if (!fromNode || !targetAsset) return null;
          // Reuse an existing downstream mix node if targetAsset already feeds one, otherwise spawn one.
          const existingMixEdge = edges.find(
            (e) =>
              e.from === targetAssetId &&
              !e.dimension &&
              nodes.some((n) => n.id === e.to && n.kind === "mix"),
          );
          if (existingMixEdge) {
            return get().connectNodes(fromId, existingMixEdge.to, dimension) ? existingMixEdge.to : null;
          }
          const mixId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const mixX = targetAsset.x + (targetAsset.width || 280) + 110;
          const mixY = freeSlot(nodes, mixX, Math.max(36, targetAsset.y), 360, 320);
          const mixNode: CanvasNode = {
            id: mixId,
            kind: "mix",
            x: mixX,
            y: mixY,
            width: 360,
            status: "idle",
            mixPicks: mixPicksForNewSource(fromNode, { image: `asset:${targetAssetId}` }, dimension) ?? {
              image: `asset:${targetAssetId}`,
            },
          };
          set({
            ...pushHistory(),
            nodes: [...nodes, mixNode],
            edges: [
              ...edges,
              { from: targetAssetId, to: mixId },
              { from: fromId, to: mixId, dimension },
            ],
            selectedIds: [mixId],
          });
          const hint = dnaInputError(nodes, [{ from: fromId, to: mixId, dimension }], mixId, true);
          notify(hint ?? `已连接「${DNA_DIMENSION_META[dimension].label}」到混搭，可继续拖入其他分项或点击融合`);
          scheduleDownstreamExplore([mixId]);
          return mixId;
        },

        setExploreImageRole: (from, to, role) => {
          const { nodes, edges } = get();
          const edge = edges.find((e) => e.from === from && e.to === to && !e.dimension);
          if (!edge || edge.imageRole === role ||
              !nodes.some((n) => n.id === from && n.kind === "asset" && n.role !== "Logo") ||
              !nodes.some((n) => n.id === to && n.kind === "generate" && !n.branchBase)) return;
          set({ ...pushHistory(), edges: edges.map((e) => e === edge ? { ...e, imageRole: role } : e) });
          scheduleDownstreamExplore([to]);
        },

        removeEdge: (fromId, toId, dimension) => {
          const { nodes, edges } = get();
          const match = (e: CanvasEdge) =>
            e.from === fromId &&
            e.to === toId &&
            e.dimension === dimension;
          if (!edges.some(match)) return;
          const nextEdges = edges.filter((e) => !match(e));
          const fromNode = nodes.find((n) => n.id === fromId);
          const toNode = nodes.find((n) => n.id === toId);
          const nextNodes =
            fromNode?.kind === "generate" && toNode?.kind === "generate" && toNode.upstreamDirectionLabel
              ? nodes.map((n) => (n.id === toId ? { ...n, upstreamDirectionLabel: undefined } : n))
              : undefined;
          set({ ...pushHistory(), ...(nextNodes ? { nodes: nextNodes } : {}), edges: nextEdges });
          notify("已断开连线，已更新下游输入（⌘Z 可撤销）");
          scheduleDownstreamExplore([toId], toNode?.kind !== "material" && toNode?.kind !== "mutation");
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
        addNode: (entry, x, y, fromStart) => {
          const kind = entry === "inspiration" ? "brief" : entry;
          if (!Object.hasOwn(NODE_META, kind)) throw new Error("无法添加不支持的节点");
          const inspiration = entry === "inspiration" ? rollInspiration() : undefined;
          const starter = fromStart && canvasStarter(get());
          if (starter && fromStart === "desktop" && !inspiration && (kind === "brief" || kind === "generate")) {
            const id = kind === "brief" ? starter.brief.id : starter.explore.id;
            set({ ...focusNodePatch(get().lastAddedNode, id), drawerOpen: false });
            return id;
          }
          const replaceStarter = inspiration && starter;
          const { nodes, pan, scale } = get();
          const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const width =
            kind === "generate"
              ? EXPLORATION_CARD_WIDTH
                : kind === "mutation" ? MUTATION_WIDTH
                : kind === "material"
                  ? 380
                : kind === "mockup"
                  ? 480
                  : kind === "model3d"
                  ? 340
                  : kind === "palette"
                  ? 428
                  : kind === "brief"
                    ? 320
                    : kind === "mix"
                      ? 360
                      : kind === "asset"
                        ? 320
                        : 260;
          const estH = estimatedHeight({ kind, width });
          let posX: number;
          let posY: number;
          if (x !== undefined && y !== undefined) {
            posX = x;
            posY = kind === "material" || kind === "mutation" ? freeSlot(nodes, x, y, width, estH) : y;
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
              text: inspiration ? inspirationText(inspiration) : "",
              inspiration,
              lockedCount: 0,
              lockedSnippets: [],
              ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
            }),
            ...(kind === "asset" && {
              name: "未上传主图",
              role: "作为主图",
            }),
            ...(kind === "palette" && {
              name: "新色板",
              colors: [],
              lockColor: "",
              lockedColors: [],
            }),
            ...(kind === "layout" && { layouts: ["大图沉浸", "票面分区"], ratio: "3:4" }),
            ...(kind === "style" && {
              name: "新参考",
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
              reason: "从左侧「探索 / 配色 / 主图」拖线连入，按维度自由混搭",
              mixPicks: {},
            }),
            ...(kind === "mockup" && {
              status: "idle",
              mockup: createDefaultMockupState("lightbox"),
            }),
            ...(kind === "mutation" && {status:"idle",mutation:mutationState()}),
            ...(kind === "material" && {
              status: "idle",
              materialSettings: { ...DEFAULT_MATERIAL },
            }),
            ...(kind === "model3d" && {
              name: "护肤滴管瓶",
              role: "作为主图" as const,
              model3d: createDefaultModel3dState("bottle"),
            }),
            ...(kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
          };
          set({
            ...pushHistory(),
            nodes: replaceStarter ? [base] : [...nodes, base],
            ...(replaceStarter && { edges: [] }),
            selectedIds: [id],
            lastAddedNode: { id, seq: (get().lastAddedNode?.seq ?? 0) + 1 },
            drawerOpen: false,
          });
          notify(inspiration ? "已生成一组随机灵感，可锁定喜欢的条件" : `已添加「${NODE_META[kind].label}」节点`);
          return id;
        },

        // A toolbar action creates its result and all wires in one undo step.
        createFromSources: (kind, sourceIds) => {
          const { nodes, edges, selectedDirections } = get();
          const sources = sourceIds.map((id) => selectNodes(nodes).byId.get(id)).filter((n) => !!n);
          if (!sources.length || sources.length !== sourceIds.length || sources.some((n) => n.disabled || n.status === "running")) {
            notify("请先选择可用的素材或方案");
            return;
          }
          const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
          const width = { mutation: MUTATION_WIDTH, material: 380, mix: 360, mockup: 480 }[kind];
          const x = Math.max(...sources.map((n) => n.x + estimatedWidth(n))) + 80;
          const y = freeSlot(nodes, x, Math.min(...sources.map((n) => n.y)), width, estimatedHeight({ kind, width }));
          const result: CanvasNode = {
            id, kind, x, y, width, status: "idle",
            ...(kind === "mutation" && { mutation: mutationState() }),
            ...(kind === "material" && { materialSettings: { ...DEFAULT_MATERIAL } }),
            ...(kind === "mockup" && { mockup: createDefaultMockupState("lightbox") }),
          };
          const nextNodes = [...nodes, result];
          const nextEdges = [...edges];
          for (const source of sources) {
            const check = connection(nextNodes, nextEdges, source.id, id);
            if (check.error || check.replace) {
              notify(check.error || "这项操作只支持一个来源");
              return;
            }
            const selected = selectedDirections.filter((d) => d.nodeId === source.id)
              .map((d) => source.directions?.find((dir) => dir.id === d.directionId));
            if (selected.some((d) => !d || d.error) || (kind !== "mix" && selected.length > 1)) {
              notify("请先选择一个可用方向");
              return;
            }
            const dir = selected[0];
            if (kind === "mix") {
              const picks = mixPicksForNewSource(source, result.mixPicks, undefined,
                selected.slice(0, sources.length === 1 ? 2 : 1).map((d) => d!.id));
              if (picks) result.mixPicks = picks;
            } else if (source.kind === "generate") {
              result.upstreamDirectionLabel = dir?.label ?? source.directions?.find((d) => !d.error)?.label;
            }
            nextEdges.push({ from: source.id, to: id });
          }
          set({
            ...pushHistory(), nodes: nextNodes, edges: nextEdges, selectedIds: [id],
            selectedDirections: [], selectedLayer: null,
            lastAddedNode: { id, seq: (get().lastAddedNode?.seq ?? 0) + 1 }, drawerOpen: false,
          });
          return id;
        },

        addNodeConnected: (fromId, kind, x, y, dimension) => {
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
          const nextY = parent?.kind === "material" || parent?.kind === "mutation"
            ? freeSlot(get().nodes, x, y, kind === "generate" ? EXPLORATION_CARD_WIDTH : 360, 540)
            : y;
          const newId = get().addNode(kind, x, nextY);
          get().connectNodes(fromId, newId, dimension);
          return newId;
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
            const validNodeIds = new Set(restoredNodes.map((n) => n.id));
            const restoredCrossMix = saved.crossMix
              ? {
                  ...(saved.crossMix.layout && validNodeIds.has(saved.crossMix.layout.nodeId)
                    ? { layout: saved.crossMix.layout }
                    : {}),
                  ...(saved.crossMix.color && validNodeIds.has(saved.crossMix.color.nodeId)
                    ? { color: saved.crossMix.color }
                    : {}),
                }
              : {};
            set({
              projectName: saved.projectName || "月球漫游",
              nodes: restoredNodes,
              agentNotes: saved.agentNotes,
              creativeTask: saved.creativeTask,
              edges: saved.edges,
              groups: pruneGroupsForNodes(saved.groups ?? [], restoredNodes),
              crossMix: restoredCrossMix,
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
          const seq = ++openProjectSeq;
          if (get().hydrated) {
            await workspaceSave.flush().catch(() => undefined);
          }
          if (seq !== openProjectSeq) return;
          cancelAll();
          useCanvasStore.temporal.getState().clear();
          set({
            projectId,
            agentNotes: undefined,
            creativeTask: undefined,
            hydrated: false,
            loading: true,
            saveError: null,
            saving: false,
            streamingImages: {},
            selectedIds: [],
            selectedDirections: [],
            selectedLayer: null,
            editingNodeId: null,
            imageEdit: null,
            pendingEdit: null,
            crossMix: {},
            drawerOpen: false,
          });
          try {
            const [saved, sharedAssets] = await Promise.all([
              loadWorkspaceFromIndexedDb(projectId),
              loadSharedAssetLibrary(),
            ]);
            if (seq !== openProjectSeq) return;
            if (!saved) {
              const fresh = createInitialGraph();
              const resolvedName = resolveProjectName(projectId, undefined, fallbackName);
              set({
                projectId,
                projectName: resolvedName,
                nodes: fresh.nodes,
                edges: fresh.edges,
                groups: [],
                selectedGroupId: null,
                collections: sharedAssets,
                techniques: DEFAULT_TECHNIQUES,
                hydrated: true,
                loading: false,
              });
              workspaceSave.changed(true);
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
            const validNodeIds = new Set(restoredNodes.map((n) => n.id));
            const restoredCrossMix = saved.crossMix
              ? {
                  ...(saved.crossMix.layout && validNodeIds.has(saved.crossMix.layout.nodeId)
                    ? { layout: saved.crossMix.layout }
                    : {}),
                  ...(saved.crossMix.color && validNodeIds.has(saved.crossMix.color.nodeId)
                    ? { color: saved.crossMix.color }
                    : {}),
                }
              : {};
            const resolvedName = resolveProjectName(projectId, saved.projectName, fallbackName);
            set({
              projectId,
              projectName: resolvedName,
              nodes: restoredNodes,
              agentNotes: saved.agentNotes,
              creativeTask: saved.creativeTask,
              edges: saved.edges,
              groups: pruneGroupsForNodes(saved.groups ?? [], restoredNodes),
              crossMix: restoredCrossMix,
              selectedGroupId: null,
              collections: mergeAssetCollections(saved.collections ?? [], sharedAssets),
              techniques: techniques.length ? techniques : DEFAULT_TECHNIQUES,
              hydrated: true,
              loading: false,
            });
            if (resolvedName !== saved.projectName) {
              workspaceSave.changed(true);
            }
          } catch (err) {
            if (seq !== openProjectSeq) return;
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
          if (get().hydrated) workspaceSave.changed(true);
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
          for (const n of nodes) {
            if (del.has(n.id) && n.groupId && !del.has(n.groupId)) {
              affected.add(n.groupId);
            }
          }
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
            editingNodeId: del.has(get().editingNodeId ?? -1) ? null : get().editingNodeId,
            renamingNodeId: del.has(get().renamingNodeId ?? -1) ? null : get().renamingNodeId,
            imageEdit:
              get().imageEdit && del.has(get().imageEdit!.sourceId) ? null : get().imageEdit,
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
            renamingNodeId: null,
            selectedGroupId: null,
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
            renamingNodeId: null,
            selectedGroupId: null,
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
          set((s) => ({
            ...pushHistory(),
            projectName: s.projectId === "default" ? "月球漫游" : s.projectName,
            imageEdit: null,
            pendingEdit: null,
            editingNodeId: null,
            renamingNodeId: null,
            nodes: fresh.nodes,
            edges: fresh.edges,
            groups: [],
            selectedGroupId: null,
            selectedIds: [6],
            selectedDirections: [],
            selectedLayer: null,
            crossMix: {},
          }));
          notify("已重置为「月球漫游 · 3 方向示例」");
        },
      };
    },
    {
      limit: 40,
      partialize: (state): Snapshot => ({
        creativeTask: state.creativeTask,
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
          creativeTask: snap?.creativeTask,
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

function currentWorkspace(state: CanvasState): PersistedWorkspace {
  return {
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: state.projectName,
    agentNotes: state.agentNotes,
    creativeTask: state.creativeTask,
    nodes: settledNodes(state.nodes),
    edges: state.edges,
    groups: state.groups,
    crossMix: state.crossMix,
    collections: state.collections,
    techniques: state.techniques,
    savedAt: Date.now(),
  };
}

export function checkpointCurrentWorkspace() {
  const state = useCanvasStore.getState();
  return !!(state.hydrated && state.projectId && checkpointWorkspace(currentWorkspace(state), state.projectId));
}

export const workspaceSave = createAutosave(
  async () => {
    const state = useCanvasStore.getState();
    if (!state.hydrated || !state.projectId) return;
    const targetProjectId = state.projectId;
    const snapshot = currentWorkspace(state);
    const { projectName: targetProjectName, nodes: targetNodes, savedAt: now } = snapshot;
    await saveWorkspaceToIndexedDb(snapshot, targetProjectId);
    if (typeof localStorage !== "undefined") {
      updateProjectMeta(targetProjectId, {
        name: targetProjectName,
        updatedAt: now,
        nodeCount: targetNodes.length,
      });
    }
  },
  (saveError) => {
    if (useCanvasStore.getState().saveError !== saveError) useCanvasStore.setState({ saveError });
  },
  150, 1500,
  // A nested setState during a canvas mutation would consume its pending undo record.
  (saving) => queueMicrotask(() => {
    if (useCanvasStore.getState().saving !== saving) useCanvasStore.setState({ saving });
  }),
);

useCanvasStore.subscribe((state, previous) => {
  if (!state.hydrated || !previous.hydrated) return;
  if (state.collections !== previous.collections) {
    void saveSharedAssetLibrary(state.collections);
  }
  const imageCommitted = state.nodes !== previous.nodes && state.nodes.some((node, index) =>
    (node.materialResult || node.mutationResult) &&
    (node.materialResult !== previous.nodes[index]?.materialResult ||
      node.mutationResult !== previous.nodes[index]?.mutationResult ||
      node.stale !== previous.nodes[index]?.stale));
  const immediate = state.agentNotes !== previous.agentNotes || state.creativeTask !== previous.creativeTask || imageCommitted || state.edges !== previous.edges ||
    state.groups !== previous.groups ||
    state.collections !== previous.collections || state.techniques !== previous.techniques;
  if (
    immediate ||
    state.nodes !== previous.nodes ||
    state.projectName !== previous.projectName ||
    state.crossMix !== previous.crossMix
  )
    workspaceSave.changed(immediate);
});

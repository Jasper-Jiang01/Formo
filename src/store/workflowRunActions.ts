import { imageFingerprint } from "@core/inputSignature.ts";
import { resolveMockupInput } from "@core/mockupEngine.ts";
import {
  applyDirectionPick,
  createWorkflowRun,
  getRunnableSteps,
  markStepCompleted,
  markStepFailed,
  markStepRunning,
  markStepWaiting,
  pauseRun,
  prepareStepRetry,
  resumeRun,
  stepNeedsDecision,
  stopRun,
  type WorkflowRunState,
  type WorkflowRunStep,
} from "@core/workflowExecution.ts";
import { runWorkflowPreflight } from "@core/workflowPreflight.ts";
import type { ActionContext } from "./canvasState.ts";

export interface WorkflowRunActions {
  workflowRun?: WorkflowRunState;
  startWorkflowRun: (entryNodeId: number, branchGenerateId?: number) => Promise<void>;
  selectWorkflowDirection: (directionId: string) => Promise<void>;
  openWorkflowEditStep: (editNodeId: number) => void;
  pauseWorkflowRun: () => void;
  resumeWorkflowRun: () => Promise<void>;
  stopWorkflowRun: () => void;
  retryWorkflowStep: (nodeId: number) => Promise<void>;
  clearWorkflowRun: () => void;
}

export function createWorkflowRunActions(context: ActionContext): WorkflowRunActions {
  const { get, set, notify, cancel } = context;
  const activePumps = new Set<string>();

  const isRunActive = (runId: string, projectId: string): WorkflowRunState | undefined => {
    const state = get();
    if (state.projectId !== projectId) return undefined;
    if (state.workflowRun?.runId !== runId) return undefined;
    return state.workflowRun;
  };

  const executeSingleStep = async (
    runId: string,
    projectId: string,
    step: WorkflowRunStep,
  ): Promise<void> => {
    const startRun = isRunActive(runId, projectId);
    if (!startRun) return;

    const nodes = get().nodes;
    const node = nodes.find((n) => n.id === step.nodeId);
    if (!node || node.disabled) {
      const cur = isRunActive(runId, projectId);
      if (cur) set({ workflowRun: markStepFailed(cur, step.nodeId, "节点已不存在或已停用") });
      return;
    }

    if (step.kind === "generate") {
      try {
        await get().runExplore(step.nodeId, "start");
      } catch (err) {
        const cur = isRunActive(runId, projectId);
        if (cur) {
          set({
            workflowRun: markStepFailed(
              cur,
              step.nodeId,
              err instanceof Error ? err.message : "探索执行失败",
            ),
          });
        }
        return;
      }
      const cur = isRunActive(runId, projectId);
      if (!cur || cur.phase === "stopped") return;
      const updated = get().nodes.find((n) => n.id === step.nodeId);
      const validDirs = updated?.directions?.filter((d) => !d.error) ?? [];
      if (!updated || updated.status === "error" || updated.status === "running" || !validDirs.length) {
        set({
          workflowRun: markStepFailed(
            cur,
            step.nodeId,
            updated?.lastRunMeta?.error || "探索未产生可用方向，已暂停后续步骤",
          ),
        });
        return;
      }
      // If there's only 1 direction, bind it automatically; if > 1, leave pickedDirectionId unset so user picks!
      const single = validDirs.length === 1 ? validDirs[0] : undefined;
      let nextRun = markStepCompleted(cur, step.nodeId, {
        outputFingerprint: validDirs.map((d) => d.id).join(","),
        boundDirectionId: single?.id,
        boundDirectionLabel: single?.label,
      });
      if (single) {
        nextRun = applyDirectionPick(nextRun, single.id, single.label);
      }
      set({ workflowRun: nextRun });
      return;
    }

    if (step.kind === "edit") {
      const updated = get().nodes.find((n) => n.id === step.nodeId);
      const cur = isRunActive(runId, projectId);
      if (!cur) return;
      if (updated?.artwork?.image && !updated.stale) {
        set({
          workflowRun: markStepCompleted(cur, step.nodeId, {
            outputFingerprint: imageFingerprint(updated.artwork.image),
            boundDirectionId: updated.editLink?.directionId ?? cur.pickedDirectionId,
            boundDirectionLabel: updated.editLink?.label ?? cur.pickedDirectionLabel,
          }),
        });
      } else {
        set({
          workflowRun: markStepWaiting(
            cur,
            step.nodeId,
            "waiting_edit",
            `请打开编辑器完成「${step.label}」并保存，保存后自动继续下游样机`,
          ),
        });
      }
      return;
    }

    if (step.kind === "mockup") {
      const { nodes: liveNodes, edges: liveEdges } = get();
      const parentEdge = liveEdges.find((e) => e.to === step.nodeId);
      const parentNode = parentEdge ? liveNodes.find((n) => n.id === parentEdge.from) : undefined;
      const cur = isRunActive(runId, projectId);
      if (!cur) return;
      if (!parentNode) {
        set({ workflowRun: markStepFailed(cur, step.nodeId, "样机缺少有效的上游输入节点") });
        return;
      }
      // Respect fixed @A/@B direction binding first; otherwise inherit the user's explicit pick.
      const boundLabel = node.upstreamDirectionLabel || cur.pickedDirectionLabel;
      const resolved = resolveMockupInput(parentNode, boundLabel);
      if (!("visual" in resolved) || !resolved.visual) {
        set({
          workflowRun: markStepFailed(
            cur,
            step.nodeId,
            ("message" in resolved && resolved.message) || "上游尚未生成可用于样机预览的画面",
          ),
        });
        return;
      }
      const visualImg = "image" in resolved.visual ? resolved.visual.image : undefined;
      const fp = visualImg
        ? imageFingerprint(visualImg)
        : `art:${parentNode.id}:${boundLabel ?? ""}`;
      set({
        nodes: get().nodes.map((n) =>
          n.id === step.nodeId
            ? {
                ...n,
                status: "ready",
                stale: false,
                ...(boundLabel && !n.upstreamDirectionLabel ? { upstreamDirectionLabel: boundLabel } : {}),
              }
            : n,
        ),
        workflowRun: markStepCompleted(cur, step.nodeId, {
          outputFingerprint: fp,
          boundDirectionLabel: boundLabel,
        }),
      });
      return;
    }

    // Other node kinds (material / mutation / mix): pause cleanly for manual confirmation in Phase C.
    const cur = isRunActive(runId, projectId);
    if (cur) {
      set({
        workflowRun: markStepWaiting(
          cur,
          step.nodeId,
          "waiting_edit",
          `请前往「${step.label}」节点确认执行，完成后点击继续`,
        ),
      });
    }
  };

  const pumpWorkflowRun = async (runId: string) => {
    if (activePumps.has(runId)) return;
    activePumps.add(runId);
    try {
      const initial = get().workflowRun;
      if (!initial || initial.runId !== runId) return;
      const projectId = initial.projectId;

      while (true) {
        const current = isRunActive(runId, projectId);
        if (!current || current.phase !== "running") break;

        const runnable = getRunnableSteps(current, 2);
        if (!runnable.length) break;

        // Check if any runnable step requires a creative decision before dispatching.
        let pausedForDecision = false;
        const toDispatch: WorkflowRunStep[] = [];
        for (const step of runnable) {
          const decision = stepNeedsDecision(current, step, get().nodes);
          if (decision.needed && decision.phase && decision.hint) {
            set({
              workflowRun: markStepWaiting(current, step.nodeId, decision.phase, decision.hint),
              selectedIds: [decision.phase === "waiting_direction" ? current.generateId : step.nodeId],
            });
            notify(decision.hint);
            pausedForDecision = true;
            break;
          }
          toDispatch.push(step);
        }
        if (pausedForDecision || !toDispatch.length) break;

        // Mark all dispatched steps running before awaiting (supports parallel dual mockups).
        let runningState = current;
        for (const step of toDispatch) {
          runningState = markStepRunning(runningState, step.nodeId);
        }
        set({ workflowRun: runningState });

        await Promise.all(
          toDispatch.map((step) => executeSingleStep(runId, projectId, step)),
        );
      }
    } finally {
      activePumps.delete(runId);
    }
  };

  return {
    workflowRun: undefined,

    startWorkflowRun: async (entryNodeId, branchGenerateId) => {
      const state = get();
      const report = runWorkflowPreflight({
        nodes: state.nodes,
        edges: state.edges,
        entryNodeId,
        branchGenerateId,
        aiConfig: state.aiConfig,
        service: state.service,
        fileReads: context.fileReads,
      });
      if (!report.canStart || !report.generateId) {
        const firstBlocking = report.issues.find((i) => i.severity === "blocking" || i.severity === "decision");
        notify(firstBlocking?.detail || "当前工作流未满足运行条件，请先完成检查");
        return;
      }
      // Prevent duplicate concurrent dispatch for the same exploration branch (R07).
      if (
        state.workflowRun &&
        state.workflowRun.generateId === report.generateId &&
        state.workflowRun.phase === "running"
      ) {
        return;
      }
      const run = createWorkflowRun(report, state.projectId);
      set({ workflowRun: run });
      await pumpWorkflowRun(run.runId);
    },

    selectWorkflowDirection: async (directionId) => {
      const state = get();
      const run = state.workflowRun;
      if (!run) return;
      const gen = state.nodes.find((n) => n.id === run.generateId && n.kind === "generate");
      const dir = gen?.directions?.find((d) => d.id === directionId && !d.error);
      if (!gen || !dir) {
        notify("未找到可选择的有效方向");
        return;
      }
      // Propagate the explicit user choice (e.g. B) to downstream edit / unbound mockup steps.
      const stepIds = new Set(run.steps.map((s) => s.nodeId));
      const updatedNodes = state.nodes.map((n) => {
        if (!stepIds.has(n.id)) return n;
        if (n.kind === "edit" && !n.artwork?.image) {
          return {
            ...n,
            editLink: { sourceId: gen.id, directionId: dir.id, label: dir.label },
          };
        }
        if (n.kind === "mockup" && !n.upstreamDirectionLabel) {
          return { ...n, upstreamDirectionLabel: dir.label };
        }
        return n;
      });
      const nextRun = applyDirectionPick(run, dir.id, dir.label);
      set({ nodes: updatedNodes, workflowRun: nextRun });
      await pumpWorkflowRun(nextRun.runId);
    },

    openWorkflowEditStep: (editNodeId) => {
      const state = get();
      const run = state.workflowRun;
      const editNode = state.nodes.find((n) => n.id === editNodeId && n.kind === "edit");
      if (!editNode) return;
      const parentEdge = state.edges.find((e) => e.to === editNodeId);
      const sourceId = editNode.editLink?.sourceId ?? parentEdge?.from ?? run?.generateId;
      if (!sourceId) return notify("未找到精修来源节点");
      const directionId = editNode.editLink?.directionId ?? run?.pickedDirectionId;
      get().openImageEdit(sourceId, editNode.note || "", directionId, undefined, editNodeId);
    },

    pauseWorkflowRun: () => {
      const run = get().workflowRun;
      if (!run) return;
      set({ workflowRun: pauseRun(run) });
    },

    resumeWorkflowRun: async () => {
      const run = get().workflowRun;
      if (!run) return;
      const resumed = resumeRun(run);
      set({ workflowRun: resumed });
      await pumpWorkflowRun(resumed.runId);
    },

    stopWorkflowRun: () => {
      const run = get().workflowRun;
      if (!run) return;
      for (const step of run.steps) {
        if (step.status === "running") cancel(step.nodeId);
      }
      set({ workflowRun: stopRun(run) });
    },

    retryWorkflowStep: async (nodeId) => {
      const run = get().workflowRun;
      if (!run) return;
      const retried = prepareStepRetry(run, nodeId);
      if (retried === run) return;
      set({ workflowRun: retried });
      await pumpWorkflowRun(retried.runId);
    },

    clearWorkflowRun: () => set({ workflowRun: undefined }),
  };
}

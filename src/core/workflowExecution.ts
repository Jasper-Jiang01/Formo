import type { CanvasNode, Kind } from "./types.ts";
import { safeRandomUUID } from "./uuid.ts";
import type { WorkflowPreflightReport } from "./workflowPreflight.ts";

export type WorkflowRunPhase =
  | "running"
  | "waiting_direction"
  | "waiting_edit"
  | "paused"
  | "stopped"
  | "completed"
  | "partial_failed";

export type WorkflowStepStatus =
  | "pending"
  | "running"
  | "waiting_decision"
  | "completed"
  | "reused"
  | "failed"
  | "skipped"
  | "cancelled";

export interface WorkflowRunStep {
  nodeId: number;
  kind: Kind;
  label: string;
  /** Parent step nodeIds that are also inside this run's executable steps. */
  dependsOn: number[];
  status: WorkflowStepStatus;
  boundDirectionId?: string;
  boundDirectionLabel?: string;
  outputFingerprint?: string;
  error?: string;
  attempts: number;
}

export interface WorkflowRunState {
  runId: string;
  projectId: string;
  entryNodeId: number;
  generateId: number;
  phase: WorkflowRunPhase;
  inputFingerprint: string;
  pickedDirectionId?: string;
  pickedDirectionLabel?: string;
  steps: WorkflowRunStep[];
  startedAt: number;
  updatedAt: number;
  nextHint?: string;
}

const TERMINAL_OK: ReadonlySet<WorkflowStepStatus> = new Set(["completed", "reused", "skipped"]);

export function createWorkflowRun(
  report: WorkflowPreflightReport,
  projectId: string,
  runId = safeRandomUUID(),
  now = Date.now(),
): WorkflowRunState {
  if (!report.generateId) {
    throw new Error("缺少有效的探索节点，无法创建工作流运行");
  }
  const stepNodeIds = new Set(report.steps.map((s) => s.nodeId));
  const steps: WorkflowRunStep[] = report.steps.map((s) => ({
    nodeId: s.nodeId,
    kind: s.kind,
    label: s.label,
    dependsOn: s.dependsOn.filter((id) => stepNodeIds.has(id)),
    status: s.status === "reusable" ? "reused" : "pending",
    attempts: 0,
  }));
  const initial: WorkflowRunState = {
    runId,
    projectId,
    entryNodeId: report.entryNodeId,
    generateId: report.generateId,
    phase: "running",
    inputFingerprint: report.inputFingerprint,
    steps,
    startedAt: now,
    updatedAt: now,
  };
  return recomputeRunPhase(initial, now);
}

/**
 * Returns steps whose parent steps are all completed/reused and which can be dispatched now.
 * Independent local preview branches (e.g. dual mockups) may run in parallel up to `maxParallel` (default 2).
 * Paid/interactive steps run serially (1 at a time) so confirmation dialogs never collide.
 */
export function getRunnableSteps(run: WorkflowRunState, maxParallel = 2): WorkflowRunStep[] {
  if (run.phase !== "running") return [];
  const byId = new Map(run.steps.map((s) => [s.nodeId, s]));
  const activeCount = run.steps.filter((s) => s.status === "running").length;
  const slots = Math.max(0, maxParallel - activeCount);
  if (slots === 0) return [];

  const ready = run.steps.filter(
    (s) =>
      s.status === "pending" &&
      s.dependsOn.every((depId) => {
        const dep = byId.get(depId);
        return !dep || TERMINAL_OK.has(dep.status);
      }),
  );
  if (!ready.length) return [];

  const hasRunningInteractive = run.steps.some(
    (s) => s.status === "running" && s.kind !== "mockup",
  );
  if (hasRunningInteractive) return [];

  const first = ready[0]!;
  if (first.kind !== "mockup") {
    return activeCount === 0 ? [first] : [];
  }
  return ready.filter((s) => s.kind === "mockup").slice(0, slots);
}

/**
 * Checks whether a runnable step must pause for a user creative decision before executing.
 * Never auto-picks direction A when multiple directions exist and no fixed @A/@B binding is present.
 */
export function stepNeedsDecision(
  run: WorkflowRunState,
  step: WorkflowRunStep,
  nodes: CanvasNode[],
): { needed: boolean; phase?: "waiting_direction" | "waiting_edit"; hint?: string } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const gen = byId.get(run.generateId);
  const node = byId.get(step.nodeId);
  if (!node) return { needed: false };

  const directionCount = gen?.directions?.filter((d) => !d.error).length ?? 0;
  const fixedMockupDirection = node.kind === "mockup" && Boolean(node.upstreamDirectionLabel);

  // Downstream edit or unbound mockup after multi-direction exploration requires explicit user pick.
  if (
    step.nodeId !== run.generateId &&
    !fixedMockupDirection &&
    directionCount > 1 &&
    !run.pickedDirectionId
  ) {
    return {
      needed: true,
      phase: "waiting_direction",
      hint: `探索已完成 ${directionCount} 个方向，请先选定一个方向后再继续「${step.label}」`,
    };
  }

  // Edit step pauses for user refinement confirmation unless already completed with matching artwork.
  if (step.kind === "edit" && (!node.artwork?.image || node.stale)) {
    return {
      needed: true,
      phase: "waiting_edit",
      hint: `请打开编辑器确认「${step.label}」并保存结果，保存后将自动继续下游预览`,
    };
  }

  return { needed: false };
}

export function markStepRunning(
  run: WorkflowRunState,
  nodeId: number,
  now = Date.now(),
): WorkflowRunState {
  return {
    ...run,
    phase: "running",
    nextHint: undefined,
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.nodeId === nodeId
        ? { ...s, status: "running", error: undefined, attempts: s.attempts + 1 }
        : s,
    ),
  };
}

export function markStepWaiting(
  run: WorkflowRunState,
  nodeId: number,
  phase: "waiting_direction" | "waiting_edit",
  hint: string,
  now = Date.now(),
): WorkflowRunState {
  return {
    ...run,
    phase,
    nextHint: hint,
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.nodeId === nodeId ? { ...s, status: "waiting_decision", error: undefined } : s,
    ),
  };
}

export function markStepCompleted(
  run: WorkflowRunState,
  nodeId: number,
  opts: { outputFingerprint?: string; boundDirectionId?: string; boundDirectionLabel?: string } = {},
  now = Date.now(),
): WorkflowRunState {
  const updated: WorkflowRunState = {
    ...run,
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.nodeId === nodeId
        ? {
            ...s,
            status: "completed",
            error: undefined,
            outputFingerprint: opts.outputFingerprint ?? s.outputFingerprint,
            boundDirectionId: opts.boundDirectionId ?? s.boundDirectionId,
            boundDirectionLabel: opts.boundDirectionLabel ?? s.boundDirectionLabel,
          }
        : s,
    ),
  };
  return recomputeRunPhase(updated, now);
}

export function markStepFailed(
  run: WorkflowRunState,
  nodeId: number,
  error: string,
  now = Date.now(),
): WorkflowRunState {
  const updated: WorkflowRunState = {
    ...run,
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.nodeId === nodeId ? { ...s, status: "failed", error } : s,
    ),
  };
  return recomputeRunPhase(updated, now);
}

export function applyDirectionPick(
  run: WorkflowRunState,
  directionId: string,
  directionLabel: string,
  now = Date.now(),
): WorkflowRunState {
  const nextSteps = run.steps.map((s) => {
    if (s.nodeId === run.generateId) {
      return { ...s, boundDirectionId: directionId, boundDirectionLabel: directionLabel };
    }
    if (s.status === "waiting_decision") {
      return { ...s, status: "pending" as const };
    }
    return s;
  });
  return {
    ...run,
    pickedDirectionId: directionId,
    pickedDirectionLabel: directionLabel,
    phase: run.phase === "waiting_direction" ? "running" : run.phase,
    nextHint: undefined,
    updatedAt: now,
    steps: nextSteps,
  };
}

/**
 * Resets ONLY the target failed step (and any failed/cancelled descendants) to `pending`,
 * strictly preserving all already completed/reused steps so they are NEVER re-dispatched or re-billed.
 */
export function prepareStepRetry(
  run: WorkflowRunState,
  nodeId: number,
  now = Date.now(),
): WorkflowRunState {
  const target = run.steps.find((s) => s.nodeId === nodeId);
  if (!target || target.status !== "failed") return run;

  const resetSet = new Set<number>([nodeId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const step of run.steps) {
      if (!resetSet.has(step.nodeId) && step.dependsOn.some((dep) => resetSet.has(dep))) {
        resetSet.add(step.nodeId);
        grew = true;
      }
    }
  }

  return {
    ...run,
    phase: "running",
    nextHint: undefined,
    updatedAt: now,
    steps: run.steps.map((s) =>
      resetSet.has(s.nodeId) && !TERMINAL_OK.has(s.status)
        ? { ...s, status: "pending", error: undefined }
        : s,
    ),
  };
}

export function pauseRun(run: WorkflowRunState, now = Date.now()): WorkflowRunState {
  if (run.phase === "completed" || run.phase === "stopped") return run;
  return { ...run, phase: "paused", nextHint: "已暂停派发新步骤", updatedAt: now };
}

export function resumeRun(run: WorkflowRunState, now = Date.now()): WorkflowRunState {
  if (run.phase !== "paused" && run.phase !== "waiting_edit") return run;
  return {
    ...run,
    phase: "running",
    nextHint: undefined,
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.status === "waiting_decision" ? { ...s, status: "pending" } : s,
    ),
  };
}

export function stopRun(run: WorkflowRunState, now = Date.now()): WorkflowRunState {
  return {
    ...run,
    phase: "stopped",
    nextHint: "已停止运行",
    updatedAt: now,
    steps: run.steps.map((s) =>
      s.status === "pending" || s.status === "running" || s.status === "waiting_decision"
        ? { ...s, status: "cancelled" }
        : s,
    ),
  };
}

export function recomputeRunPhase(run: WorkflowRunState, now = Date.now()): WorkflowRunState {
  if (run.phase === "paused" || run.phase === "stopped") return run;
  const anyRunning = run.steps.some((s) => s.status === "running");
  if (anyRunning) return { ...run, phase: "running", updatedAt: now };

  const waiting = run.steps.find((s) => s.status === "waiting_decision");
  if (waiting) return run;

  const byId = new Map(run.steps.map((s) => [s.nodeId, s]));
  const anyRunnable = run.steps.some(
    (s) =>
      s.status === "pending" &&
      s.dependsOn.every((depId) => {
        const dep = byId.get(depId);
        return !dep || TERMINAL_OK.has(dep.status);
      }),
  );
  if (anyRunnable) return { ...run, phase: "running", updatedAt: now };

  const anyFailed = run.steps.some((s) => s.status === "failed");
  if (anyFailed) {
    return {
      ...run,
      phase: "partial_failed",
      nextHint: "部分步骤失败，可仅重试失败分支（已完成步骤保留）",
      updatedAt: now,
    };
  }

  const allDone = run.steps.every((s) => TERMINAL_OK.has(s.status));
  if (allDone) {
    return { ...run, phase: "completed", nextHint: undefined, updatedAt: now };
  }

  return run;
}

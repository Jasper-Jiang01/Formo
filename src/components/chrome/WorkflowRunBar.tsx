import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import { useCanvasStore } from "@/store/canvasStore.ts";

const PHASE_META = {
  running: { label: "执行中", cls: "bg-accent/15 text-accent-bright" },
  waiting_direction: { label: "等待选稿", cls: "bg-violet-500/15 text-violet-300" },
  waiting_edit: { label: "等待精修", cls: "bg-violet-500/15 text-violet-300" },
  paused: { label: "已暂停", cls: "bg-fill-hover text-ink-2" },
  stopped: { label: "已停止", cls: "bg-fill-hover text-muted" },
  completed: { label: "全部完成", cls: "bg-emerald-500/15 text-emerald-400" },
  partial_failed: { label: "部分失败", cls: "bg-amber-500/15 text-amber-400" },
} as const;

export function WorkflowRunBar() {
  const run = useCanvasStore((s) => s.workflowRun);
  const nodes = useCanvasStore((s) => s.nodes);
  const selectWorkflowDirection = useCanvasStore((s) => s.selectWorkflowDirection);
  const openWorkflowEditStep = useCanvasStore((s) => s.openWorkflowEditStep);
  const pauseWorkflowRun = useCanvasStore((s) => s.pauseWorkflowRun);
  const resumeWorkflowRun = useCanvasStore((s) => s.resumeWorkflowRun);
  const stopWorkflowRun = useCanvasStore((s) => s.stopWorkflowRun);
  const retryWorkflowStep = useCanvasStore((s) => s.retryWorkflowStep);
  const clearWorkflowRun = useCanvasStore((s) => s.clearWorkflowRun);
  const selectNode = useCanvasStore((s) => s.selectNode);

  if (!run) return null;

  const doneCount = run.steps.filter(
    (s) => s.status === "completed" || s.status === "reused" || s.status === "skipped",
  ).length;
  const phaseMeta = PHASE_META[run.phase];
  const gen = nodes.find((n) => n.id === run.generateId && n.kind === "generate");
  const validDirs = gen?.directions?.filter((d) => !d.error) ?? [];
  const waitingStep = run.steps.find((s) => s.status === "waiting_decision");
  const failedSteps = run.steps.filter((s) => s.status === "failed");

  return (
    <aside
      aria-label="工作流执行进度"
      className="altera-glass fixed bottom-5 left-1/2 z-40 w-[min(92vw,540px)] -translate-x-1/2 rounded-2xl border border-line-strong px-4 py-3 text-xs shadow-2xl"
    >
      <div className="flex items-center gap-2">
        {run.phase === "running" ? (
          <Loader2 size={15} className="shrink-0 animate-spin text-accent-bright" />
        ) : run.phase === "completed" ? (
          <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
        ) : run.phase === "partial_failed" ? (
          <AlertTriangle size={15} className="shrink-0 text-amber-400" />
        ) : null}
        <span className="font-semibold text-ink">工作流执行</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${phaseMeta.cls}`}>
          {phaseMeta.label}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {doneCount}/{run.steps.length}
        </span>
        {run.pickedDirectionLabel && (
          <span className="rounded-md bg-well px-1.5 py-0.5 text-[10px] text-ink-2">
            已选 {run.pickedDirectionLabel} 稿
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {run.phase === "running" && (
            <button
              type="button"
              onClick={pauseWorkflowRun}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 hover:text-ink"
            >
              <Pause size={11} />
              暂停
            </button>
          )}
          {run.phase === "paused" && (
            <button
              type="button"
              onClick={() => void resumeWorkflowRun()}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground"
            >
              <Play size={11} />
              继续
            </button>
          )}
          {(run.phase === "running" ||
            run.phase === "paused" ||
            run.phase === "waiting_direction" ||
            run.phase === "waiting_edit") && (
            <button
              type="button"
              onClick={stopWorkflowRun}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 hover:text-ink"
            >
              <Square size={10} />
              停止
            </button>
          )}
          {(run.phase === "completed" ||
            run.phase === "stopped" ||
            run.phase === "partial_failed") && (
            <button
              type="button"
              aria-label="关闭进度条"
              onClick={clearWorkflowRun}
              className="grid size-7 place-items-center rounded-lg text-muted hover:bg-fill-hover hover:text-ink"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {run.nextHint && <p className="mt-1.5 text-[11px] text-ink-2">{run.nextHint}</p>}

      {/* Direction picker when waiting_direction */}
      {run.phase === "waiting_direction" && validDirs.length > 1 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {validDirs.map((dir) => (
            <button
              key={dir.id}
              type="button"
              onClick={() => void selectWorkflowDirection(dir.id)}
              className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              选定 {dir.label} 稿继续
            </button>
          ))}
        </div>
      )}

      {/* Edit action when waiting_edit */}
      {run.phase === "waiting_edit" && waitingStep && (
        <div className="mt-2.5 flex items-center gap-2">
          {waitingStep.kind === "edit" ? (
            <button
              type="button"
              onClick={() => openWorkflowEditStep(waitingStep.nodeId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <SquarePen size={12} />
              打开精修编辑器
            </button>
          ) : (
            <button
              type="button"
              onClick={() => selectNode(waitingStep.nodeId)}
              className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-[11px] font-medium text-ink"
            >
              定位到「{waitingStep.label}」
            </button>
          )}
          <button
            type="button"
            onClick={() => void resumeWorkflowRun()}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-2 hover:text-ink"
          >
            已完成，继续下一步
          </button>
        </div>
      )}

      {/* Partial failure selective retry (never re-runs completed branches!) */}
      {failedSteps.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {failedSteps.map((step) => (
            <div
              key={step.nodeId}
              className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5"
            >
              <div className="min-w-0">
                <span className="font-medium text-ink">{step.label}</span>
                <span className="ml-1.5 text-[11px] text-ink-2">{step.error || "执行失败"}</span>
              </div>
              <button
                type="button"
                onClick={() => void retryWorkflowStep(step.nodeId)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-[#111110] transition hover:opacity-90"
              >
                <RotateCcw size={11} />
                仅重试此步
              </button>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

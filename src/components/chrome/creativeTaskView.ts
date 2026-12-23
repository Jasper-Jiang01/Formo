import { liveWorkflowSummary } from "@core/workflowPlan.ts";
import type { CreativeTask } from "@core/creativeTask.ts";
import { directionLabel } from "@core/explorationSettings.ts";
import { getMockupScene } from "@core/mockupEngine.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { continueCreativeTask, focusCreativeNode, saveTask } from "@/store/creativeRuntime.ts";
import type { MockupPreview } from "@/store/mockupPreview.ts";

type Action = { image?: string; label: string; run: () => void; primary?: boolean };
export interface TaskCard {
  prompt: string;
  title: string;
  detail: string;
  next?: string;
  stage: "building" | "draft" | "running" | "pick" | "done" | "error" | "clarify";
  directions: {
    index: number;
    label: string;
    concept?: string;
    image?: string;
    failed: boolean;
    selected: boolean;
  }[];
  preview?: string;
  actions: Action[];
}
export const action = (label: string, run: () => void, primary = false): Action => ({
  label,
  run,
  primary,
});
const locate = (id: number) => action("定位画稿", () => focusCreativeNode(id));
export function slots(node?: CanvasNode) {
  const items = node?.directions ?? [];
  const missing = node?.lastRunMeta?.missingSlots ?? [];
  return Array.from({ length: items.length + missing.length }, (_, index) => {
    const label = directionLabel(index);
    const position = items.findIndex((d) => d.label === label);
    return { index, position, label, failed: position < 0 || !!items[position]?.error };
  });
}
export function errorCard(prompt: string, error: unknown): TaskCard {
  return {
    prompt,
    stage: "error",
    title: "暂时无法继续",
    detail: error instanceof Error ? error.message : String(error),
    actions: [],
    directions: [],
  };
}

export function describeCreativeTask(
  task: CreativeTask,
  {
    gen,
    output,
    nodes,
    edges,
    processing,
    streams,
    previews,
    mockup,
    run,
    perform,
  }: {
    gen?: CanvasNode;
    output?: CanvasNode;
    nodes: CanvasNode[];
    edges: CanvasEdge[];
    processing: boolean;
    streams?: Record<number, string>;
    previews: (string | undefined)[];
    mockup?: MockupPreview;
    run: (id: number) => Promise<void>;
    perform: (prompt: string, operation: () => void | Promise<void>) => void;
  },
): TaskCard {
  const { prompt, scene } = task;
  const next = scene
    ? "实景样机 · " + getMockupScene(scene).short
    : task.editing
      ? "精修副本"
      : undefined;
  const base: TaskCard = {
    prompt,
    title: "流程已搭好",
    detail: "",
    stage: "draft",
    actions: [],
    directions: [],
    next: next ? "下一步 · " + next : undefined,
  };
  if (output && !processing && gen?.status !== "running") {
    const local = output.kind === "mockup";
    const name = local
      ? getMockupScene(output.mockup?.sceneId ?? "lightbox").short
      : "编辑稿";
    const source = nodes.find((n) => n.id === task.editId);
    const label = source?.editLink?.label;
    const detail = label ? "方向 " + label + " · " : "";
    const preview = local
      ? mockup?.url
      : (output.artwork?.image ?? output.image);
    const actions = [locate(output.id)];
    if (gen?.directions?.length && !gen.stale && gen.directions.length > 1)
      actions.push(
        action("另选一版", () =>
          saveTask({
            ...task,
            sourceId: gen.id,
            outputId: undefined,
            editId: undefined,
            directionId: undefined,
          }),
        ),
      );
    if (local && mockup?.busy && mockup.refining) {
      actions.push(action("停止精修", mockup.stop));
    }
    if (local && mockup?.url && !mockup.busy && !output.disabled) {
      actions.push(
        action(output.mockup?.viewMode === "grid" ? "导出全套" : "导出", mockup.exportImage),
        action("AI 实景", mockup.refine, true),
      );
    } else if (output.kind === "edit") {
      actions.push(
        action(
          "做手提袋样机",
          () =>
            perform(prompt, () =>
              continueCreativeTask({
                prompt,
                sourceId: output.id,
                genId: task.genId,
                scene: "tote_bag",
              }),
            ),
          true,
        ),
      );
    }
    const error = output.disabled
      ? "画稿已暂停，请先启用"
      : local
        ? mockup?.error
        : output.stale
          ? output.reason || "画稿待更新"
          : undefined;
    return {
      ...base,
      stage: error ? "error" : local && mockup && !preview ? "building" : "done",
      preview,
      title: error
        ? name + "需要处理"
        : local && !mockup
          ? "定位查看" + name
          : local && !preview
            ? "正在准备" + name
            : name + "已就绪",
      detail:
        error ??
        detail +
          (local
            ? mockup?.busy
              ? "正在处理样机"
              : source?.stale
                ? "上游待更新 · 保留稿"
                : "本地预览免费，AI 实景另行确认积分"
            : "原稿已保留，可在画布继续修改"),
      actions,
      next: undefined,
    };
  }
  if (task.editing && (task.sourceId !== gen?.id || task.directionId)) {
    return {
      ...base,
      title: "准备精修",
      detail: "修改会保存为独立副本。",
      next: undefined,
      actions: [
        locate(task.sourceId),
        action("继续精修", () => perform(prompt, () => continueCreativeTask(task)), true),
      ],
    };
  }
  if (!gen) return { ...base, title: "已保留画稿", actions: [locate(task.sourceId)] };
  const count = gen.directionCount ?? 1;
  const runCurrent = () => perform(prompt, () => run(gen.id));
  if (gen.status === "running" || processing) {
    return {
      ...base,
      stage: "running",
      title:
        gen.status === "running"
          ? "正在生成 · " + Object.keys(streams ?? {}).length + " / " + count
          : "正在准备生成",
      detail: gen.runMessage || "生成前会确认本次积分",
      actions: [
        locate(gen.id),
        action("停止任务", () => useCanvasStore.getState().cancelExplore(gen.id)),
      ],
      directions: Object.entries(streams ?? {}).map(([i, image]) => ({
        index: Number(i),
        label: directionLabel(Number(i)),
        image,
        failed: false,
        selected: false,
      })),
    };
  }
  if (gen.stale || gen.status === "error" || !gen.directions?.length) {
    const failed = gen.status === "error";
    return {
      ...base,
      stage: failed ? "error" : "draft",
      title: failed ? "探索未完成" : gen.stale ? "输入已变化" : base.title,
      detail: failed
        ? gen.lastRunMeta?.error || "请检查画布输入后重试"
        : task.awaitingRun
          ? "上次任务已中断，请先核对生成记录。"
          : liveWorkflowSummary(nodes, edges, gen) ?? (gen.mode === "poster" ? "海报设计" : "纯视觉") +
            " · " +
            (gen.ratio || "自适应") +
            " · " +
            count +
            " 个方向",
      actions: [
        locate(gen.id),
        action(failed ? "重新尝试" : gen.stale ? "按新输入生成" : "继续生成", runCurrent, true),
      ],
    };
  }
  const directions = slots(gen).map((slot) => ({
    ...slot,
    image: previews[slot.position],
    concept: gen.directions?.[slot.position]?.concept,
    selected: !!task.directionId && gen.directions?.[slot.position]?.id === task.directionId,
  }));
  const errors = directions.filter((d) => d.failed).length;
  return {
    ...base,
    stage: "pick",
    title: errors
      ? "已完成 " + (directions.length - errors) + " / " + directions.length + " 个方向"
      : "选择一个方向",
    detail: errors
      ? "可以选择已完成的画稿，或单独重试失败方向。"
      : next
        ? "选定后继续" + next
        : "选定后会创建可独立调整的编辑稿。",
    next: undefined,
    directions,
    actions: [locate(gen.id)],
  };
}

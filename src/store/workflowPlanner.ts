import type { ImageInput } from "@core/references.ts";
import type { WorkflowPlan } from "@core/workflowPlan.ts";
import { configForTask, quote } from "@core/platform.ts";
import { plannerAvailable, workflowRequest } from "@core/workflowRouting.ts";
import type { ActionContext } from "./canvasState.ts";
import { loadModelClient, loadedModelClient } from "./loadModelClient.ts";

export interface PlannerRequest {
  prompt: string;
  assigned?: {slots: WorkflowPlan["slots"]; bindings: (number | undefined)[]};
  sources: (number | File)[];
  briefId?: number;
  /** Explicit request to plan a separate copy without touching an existing branch. */
  fork?: boolean;
  automatic?: boolean;
  choice?: string;
  main?: number | null;
  textOnly?: boolean;
}

function validateTarget(ctx: ActionContext, briefId: number | undefined, prompt: string, fork?: boolean) {
  if (briefId == null) return {};
  const { nodes, edges } = ctx.get();
  const brief = nodes.find((n) => n.id === briefId && n.kind === "brief");
  if (
    !brief ||
    brief.disabled ||
    brief.status === "running" ||
    brief.text !== prompt ||
    ctx.fileReads.has(briefId)
  )
    throw new Error("需求已更改，请检查后再规划");
  if (fork) return { forkFrom: brief };
  const targets = edges.filter((e) => e.from === briefId);
  const gen = nodes.find((n) => n.id === targets[0]?.to);
  if (
    targets.length > 1 ||
    (gen &&
      (gen.kind !== "generate" ||
        gen.disabled ||
        gen.directions?.length ||
        gen.status === "running" ||
        gen.branchBase ||
        gen.exploreView === "matrix" ||
        gen.aiWorkflow ||
        edges.some((e) => e.to === gen.id && e.from !== briefId)))
  )
    throw new Error("已保留原有流程，请新建设计需求进行 AI 规划");
  return { brief, gen };
}

// Shared project lifetime, cancellation, credit approval and closed model contract.
// Prepare previews locally. Only the exact approved thumbnails may leave the device.
export async function requestWorkflow(
  ctx: ActionContext,
  request: PlannerRequest,
  prepare: (sources: (number | File)[]) => Promise<ImageInput[]>,
  apply: (
    plan: WorkflowPlan,
    target: ReturnType<typeof validateTarget>,
    files: ImageInput[],
  ) => number,
) {
  const { briefId, prompt, sources, main, choice } = request;
  const { get, set, getRevision, jobs } = ctx;
  const config = get().aiConfig;
  const vision = !!sources.length && !request.textOnly && plannerAvailable(config, "vision");
  const task = vision ? "vision" : "plan";
  if (!plannerAvailable(config, task)) throw new Error("未配置可用的工作流规划模型");
  const cfg = configForTask(config, task);
  const target = validateTarget(ctx, briefId, prompt, request.fork);
  const images = request.assigned
    ? request.assigned.bindings.filter((id): id is number => id != null)
    : sources.flatMap((s) => (typeof s === "number" ? [s] : []));
  const imageOf = (id: number) =>
    get().nodes.find((n) => n.id === id && n.kind === "asset" && n.role !== "Logo" && !n.disabled)
      ?.image;
  const originals = images.map(imageOf);
  if (new Set(images).size !== images.length || originals.some((image) => !image))
    throw new Error("请选择不同的有效主图或参考图片");
  const limit = Math.min(12, cfg.platform?.tier?.maxDirections ?? 12);
  const input = workflowRequest(prompt, sources.length, limit, choice, main);
  const key = briefId ?? -1;
  if (get().approval || get().planningWorkflow != null || jobs.has(key))
    throw new Error("请先完成当前确认或规划");
  const revision = getRevision();
  const project = get().projectId;
  const signal = ctx.begin(key);
  const current = () =>
    !signal.aborted && getRevision() === revision && project === get().projectId;
  const checkInputs = () => {
    if (!current()) return;
    const active = get().aiConfig;
    if (active !== config && JSON.stringify(active) !== JSON.stringify(config))
      throw new Error("模型配置或报价已变化，请重新规划");
    const next = validateTarget(ctx, briefId, prompt, request.fork);
    if (next.gen !== target.gen || images.some((id, i) => originals[i] !== imageOf(id)))
      throw new Error("素材或探索设置已更改，请重新规划");
    return next;
  };
  set({ planningWorkflow: key });
  try {
    let files: ImageInput[] | undefined;
    if (vision) {
      files = await prepare(sources);
      if (!checkInputs()) return;
      const client = loadedModelClient ?? (await loadModelClient());
      const thumbs: string[] = [];
      let cursor = 0;
      for (const source of sources) {
        if (!current()) return;
        const image = typeof source === "number" ? imageOf(source) : files[cursor++]?.image;
        if (!image) throw new Error("图片读取失败，未发送规划请求");
        thumbs.push(await client.compressForVlm(image, signal));
      }
      if (!checkInputs()) return;
      input.images = thumbs;
    }
    if (typeof document !== "undefined" && (vision || request.automatic)) {
      const price = cfg.platform ? quote(cfg.platform, task) : undefined;
      const previews = (input.images ?? []).map((image, i) => ({
        image,
        required: true,
        scope: input.main === i + 1 ? "指定主图" : input.main === null ? "仅作参考" : "AI 判断用途",
      }));
      if (get().approval) throw new Error("请先完成当前确认");
      const approved = await ctx.approve(previews, signal, price?.label ?? cfg.model, price?.cost, {
        title: vision ? "AI 读图规划" : "AI 工作流规划",
        description: vision
          ? "发送需求和下方缩略图，分析图片用途并搭建节点与连线。本次不会生成图片。"
          : "仅发送文字需求和素材数量，搭建节点与连线。本次不会生成图片。",
        confirmLabel: vision ? "确认读图规划" : "确认规划",
      });
      if (!approved || !checkInputs()) return;
    }
    files ??= await prepare(sources);
    if (!current()) return;
    const client = loadedModelClient ?? (await loadModelClient());
    if (!checkInputs()) return;
    const outcome = await client.planWorkflowWithAi(cfg, input, signal);
    if (!current()) return;
    if (!outcome.data) throw new Error(outcome.error || "模型未返回工作流");
    if ("clarify" in outcome.data) throw new Error(outcome.data.clarify);
    const ready = checkInputs();
    if (ready) return apply(outcome.data, ready, files);
  } finally {
    if (jobs.get(key)?.signal === signal) jobs.delete(key);
    if (get().planningWorkflow === key) set({ planningWorkflow: undefined });
  }
}

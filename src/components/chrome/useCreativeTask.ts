import { type CreativePlan, parseCreativePlan } from "@core/creativePlan.ts";
import { type CreativeTask, liveCreativeTask } from "@core/creativeTask.ts";
import { directionLabel } from "@core/explorationSettings.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import { useMemo, useRef, useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { continueCreativeTask, focusCreativeNode, saveTask } from "@/store/creativeRuntime.ts";
import { useMockupPreviews } from "@/store/mockupPreview.ts";
import { contentNodes } from "@/store/positions.ts";
import {
  action,
  describeCreativeTask,
  errorCard,
  slots,
  type TaskCard,
} from "./creativeTaskView.ts";
import type { useCommandDock } from "./useCommandDock.ts";

type Dock = ReturnType<typeof useCommandDock>;
interface Input {
  id: string;
  name: string;
  image?: string;
  role: "主图" | "风格" | "素材";
  canSetMain: boolean;
  attachmentId?: string;
  nodeId?: number;
  file?: File;
}
const state = useCanvasStore.getState;
const nodeById = (id?: number) => state().nodes.find((n) => n.id === id);
function thumbnail(d: DirectionItem) {
  if (d.error) return;
  if (d.artwork.mode === "visual" && d.artwork.image) return d.artwork.image;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderArtworkSvg(d.artwork));
}
function nodeInput(node: CanvasNode): Input {
  const image =
    node.image ||
    node.artwork?.image ||
    node.directions?.[selectedIndex(node.id) ?? node.keepIdx ?? 0]?.artwork.image ||
    node.images?.[0];
  const asset = node.kind === "asset" && node.role !== "Logo";
  const fixed = ["edit", "generate", "mix", "mutation", "material", "model3d"].includes(node.kind);
  return {
    id: "node-" + node.id,
    nodeId: node.id,
    name: node.name || "画布节点 " + node.id,
    image,
    canSetMain: asset,
    role:
      fixed || (asset && !node.referenceOnly)
        ? "主图"
        : asset || node.kind === "style"
          ? "风格"
          : "素材",
  };
}
function buildInputs(dock: Dock, ids: number[], nodes: CanvasNode[]) {
  const result: Input[] = dock.attachedImages.map((item) => ({
    id: item.id,
    name: item.file.name,
    attachmentId: item.id,
    file: item.file,
    image: item.previewUrl,
    role: "主图",
    canSetMain: true,
  }));
  for (const id of ids) {
    const node = nodes.find((n) => n.id === id);
    if (node) result.push(nodeInput(node));
  }
  return result;
}
function selectedIndex(id: number) {
  const selected = state().selectedDirections.filter((d) => d.nodeId === id);
  if (selected.length !== 1) return;
  return nodeById(id)?.directions?.findIndex((d) => d.id === selected[0]!.directionId);
}
export function useCreativeTask(dock: Dock, mentioned: number[]) {
  const project = useCanvasStore((s) => s.projectId);
  const nodes = useCanvasStore((s) => contentNodes(s.nodes));
  const selected = useCanvasStore((s) => s.selectedIds);
  const ref = useCanvasStore((s) => s.creativeTask);
  const saved = useMemo(() => liveCreativeTask(ref, nodes), [ref, nodes]);
  const gen = nodes.find((n) => n.id === saved?.genId);
  const output = nodes.find((n) => n.id === saved?.outputId);
  const mockup = useMockupPreviews((m) =>
    output?.kind === "mockup" ? m.get(output.id) : undefined,
  );
  const streams = useCanvasStore((s) => (gen ? s.streamingImages[gen.id] : undefined));
  const [notice, setNotice] = useState<TaskCard | null>(null);
  const [processing, setProcessing] = useState(false);
  const lock = useRef(false);
  const [override, setOverride] = useState<{ key: string; main: string | null }>();
  const inputIds = mentioned.length ? mentioned : dock.attachedImages.length ? [] : selected;
  const raw = buildInputs(dock, inputIds, nodes);
  const key = JSON.stringify([project, ...raw.map((i) => i.id)]);
  const preset =
    raw.find((i) => i.role === "主图" && !i.canSetMain) || raw.find((i) => i.role === "主图");
  const mainId = override?.key === key ? override.main : preset?.id;
  const inputs: Input[] = raw.map((i) =>
    i.canSetMain
      ? { ...i, canSetMain: preset?.canSetMain !== false, role: mainId === i.id ? "主图" : "风格" }
      : i,
  );
  const busy = processing || gen?.status === "running";
  const previews = useMemo(() => gen?.directions?.map(thumbnail) ?? [], [gen?.directions]);
  const clearUploads = () => dock.attachedImages.forEach((i) => dock.removeAttachedImage(i.id));

  function perform(prompt: string, operation: () => Promise<void> | void) {
    if (lock.current || state().projectId !== project) return;
    lock.current = true;
    setNotice(null);
    setProcessing(true);
    void (async () => {
      try {
        await operation();
      } catch (e) {
        if (state().projectId !== project) return;
        const card = errorCard(prompt, e);
        card.actions.push(
          action(
            "修改需求",
            () => {
              dock.setPhrase(prompt);
              setNotice(null);
              dock.inputRef.current?.focus();
            },
            true,
          ),
        );
        setNotice(card);
      } finally {
        lock.current = false;
        setProcessing(false);
      }
    })();
  }
  async function run(id: number, index?: number) {
    const n = nodeById(id);
    if (n?.kind !== "generate" || n.disabled) throw new Error("请先启用或重新选择探索节点");
    if (n.status === "running" || state().approval) return;
    const missing = index != null && n.lastRunMeta?.missingSlots?.includes(index);
    const position =
      index != null ? n.directions?.findIndex((d) => d.label === directionLabel(index)) : undefined;
    if (index != null && ((!missing && (position == null || position < 0)) || n.stale))
      throw new Error("该方向已变化，请查看画布后再重试");
    const task = state().creativeTask;
    if (!task || task.genId !== id) return;
    const pending = { ...task, awaitingRun: true };
    saveTask(pending);
    try {
      if (index != null) await state().retryDirectionSlot(id, missing ? index : position!, missing);
      else await state().runExplore(id);
    } finally {
      if (state().creativeTask === pending) saveTask({ ...pending, awaitingRun: false });
    }
  }
  function applyChoice(task: CreativeTask, index: number) {
    const id = task.genId;
    if (id == null) throw new Error("请先选择探索节点");
    const current = nodeById(id);
    if (current?.lastRunMeta?.missingSlots?.includes(index)) return run(id, index);
    const position = current?.directions?.findIndex((d) => d.label === directionLabel(index)) ?? -1;
    const dir = current?.directions?.[position];
    if (!dir) throw new Error("没有这个方向，请重新选择");
    if (dir.error) return run(id, index);
    continueCreativeTask(
      { ...task, sourceId: id, directionId: undefined, outputId: undefined, editId: undefined },
      position,
    );
  }
  function choose(index: number) {
    if (!saved || !gen || busy) return;
    if (nodeById(gen.id)?.directions !== gen.directions || state().creativeTask !== ref) return;
    perform(saved.prompt, () => applyChoice(saved, index));
  }

  async function execute(plan: CreativePlan, prompt: string, refs: Input[], main: number | null) {
    const sources = refs.map((i) => i.file ?? i.nodeId!);
    const mainSource = main == null ? undefined : sources[main];
    const sourceId = typeof mainSource === "number" ? mainSource : undefined;
    const direction = plan.direction ?? (sourceId != null ? selectedIndex(sourceId) : undefined);
    if (plan.intent === "explore") {
      const source = nodeById(sourceId);
      if (
        source?.kind === "generate" &&
        (source.directions?.length ?? 0) > 1 &&
        direction == null
      ) {
        setNotice({
          prompt,
          stage: "clarify",
          title: "想从哪个方向继续？",
          detail: "会保留原稿，另建探索分支。",
          directions: [],
          actions: slots(source).flatMap((s) =>
            s.failed
              ? []
              : [
                  {
                    ...action("方向 " + s.label, () =>
                      perform(prompt, () =>
                        execute({ ...plan, direction: s.index }, prompt, refs, main),
                      ),
                    ),
                    image: source.directions?.[s.position]?.artwork.image,
                  },
                ],
          ),
        });
        return;
      }
      const tier = state().aiConfig.platform?.tier;
      if (plan.count > Math.min(12, tier?.maxDirections ?? 12))
        throw new Error(
          "单次最多探索 " + Math.min(12, tier?.maxDirections ?? 12) + " 个方向，请减少数量",
        );
      const sourceDirection =
        plan.direction != null && source?.kind === "generate"
          ? source.directions?.findIndex((d) => d.label === directionLabel(plan.direction!))
          : direction;
      const { genId } = await state().buildCreativeGraph({
        ...plan,
        sources,
        main,
        direction: sourceDirection,
      });
      if (state().projectId !== project) return;
      clearUploads();
      saveTask({ prompt, sourceId: genId, genId, scene: plan.scene });
      if (!plan.draft) await run(genId);
      return;
    }
    if (plan.intent === "stop") {
      if (gen?.status === "running") state().cancelExplore(gen.id);
      return;
    }
    if (plan.intent === "undo") {
      state().undo();
      return;
    }
    const target = sourceId ?? refs[0]?.nodeId;
    const linked =
      target != null && [saved?.editId, saved?.outputId, saved?.genId].includes(target);
    const previous = linked || !refs.length ? saved : undefined;
    const genId = nodeById(target)?.kind === "generate" ? target : previous?.genId;
    if (plan.intent === "retry" || plan.intent === "resume" || plan.intent === "pick") {
      if (genId == null) throw new Error("请先选择要继续的探索");
      const task = previous ?? { prompt, sourceId: genId, genId };
      if (!previous) saveTask(task);
      if (plan.intent === "pick" && plan.direction != null)
        return applyChoice(task, plan.direction);
      if (
        plan.intent === "resume" &&
        nodeById(genId)?.directions?.length &&
        !nodeById(genId)?.stale
      ) {
        if (task.outputId != null) focusCreativeNode(task.outputId);
        else if (selectedIndex(genId) != null)
          return continueCreativeTask({ ...task, sourceId: genId }, selectedIndex(genId));
        else focusCreativeNode(genId);
        return;
      }
      const failed = slots(nodeById(genId))
        .filter((dir) => dir.failed)
        .map((dir) => dir.index);
      if (plan.direction == null && failed.length > 1) {
        setNotice({
          prompt,
          stage: "clarify",
          title: "要重试哪个方向？",
          detail: "其他方向会保留。",
          directions: [],
          actions: failed.map((i) =>
            action("重试方向 " + directionLabel(i), () => perform(prompt, () => run(genId, i))),
          ),
        });
        return;
      }
      return run(genId, plan.direction ?? failed[0]);
    }
    let base = target ?? previous?.outputId ?? previous?.sourceId;
    if (base == null && !refs.length && !mainSource) {
      setNotice({
        prompt,
        stage: "clarify",
        title: "请添加一张画稿",
        detail: "上传图片或在画布选择一张画稿，然后发送这条需求。",
        actions: [],
        directions: [],
      });
      dock.setPhrase(prompt);
      return;
    }
    if (mainSource instanceof File && plan.scene) {
      const result = await state().extendCreativeAsset(mainSource, plan);
      if (state().projectId !== project) return;
      clearUploads();
      saveTask({
        prompt,
        sourceId: result.sourceId,
        outputId: result.outputId,
        editId: result.editId,
        scene: plan.scene,
      });
      return;
    }
    if (mainSource instanceof File) {
      const [id] = await state().importCreativeAssets([mainSource]);
      if (state().projectId !== project) return;
      base = id;
      clearUploads();
    }
    if (direction != null && genId != null) base = genId;
    const from = nodeById(base);
    if (!from) throw new Error("请选择画布上的画稿或上传一张图片，再继续这条需求");
    const replaceId = plan.replace && from.kind === "mockup" ? from.id : undefined;
    if (from.kind === "mockup" && plan.intent === "edit") {
      base = state().edges.find((e) => e.to === from.id)?.from;
      if (base == null) throw new Error("样机已断开，请先选择画稿");
    }
    const task: CreativeTask = {
      prompt,
      sourceId: base!,
      genId,
      replaceId,
      scene: plan.scene,
      editing: plan.intent === "edit",
      directionId:
        direction == null && base === previous?.genId ? previous?.directionId : undefined,
    };
    const resolved =
      plan.direction != null && genId != null
        ? nodeById(genId)?.directions?.findIndex((d) => d.label === directionLabel(plan.direction!))
        : direction;
    continueCreativeTask(task, resolved);
  }
  function start(plan: CreativePlan, prompt: string, provided = inputs) {
    let refs = plan.fresh
      ? provided.filter((i) => i.attachmentId || mentioned.includes(i.nodeId!))
      : provided;
    if (
      plan.intent === "explore" &&
      saved &&
      !mentioned.length &&
      !dock.attachedImages.length &&
      !plan.fresh &&
      (!refs.length ||
        refs.every((i) => [saved.genId, saved.editId, saved.outputId].includes(i.nodeId))) &&
      (plan.direction != null ||
        /再(?:做|来|出|探索)|这(?:一)?版|这个方向|沿用|基于|刚才|换一组/.test(prompt))
    ) {
      const current =
        plan.direction != null
          ? nodeById(saved.genId)
          : (nodeById(saved.editId) ?? nodeById(saved.genId) ?? nodeById(saved.sourceId));
      if (current) refs = [nodeInput(current)];
    }
    if (plan.intent === "explore" && !mentioned.length) {
      refs = refs.filter((i) => {
        const n = nodeById(i.nodeId);
        if (!n) return true;
        if (n.kind === "mockup") return false;
        if (n.kind === "generate" && !n.directions?.length) return false;
        return true;
      });
    }
    const photos = refs.filter((i) => i.canSetMain || i.role === "主图");
    const explicit = override?.key === key;
    const picked = plan.main != null ? photos[plan.main] : undefined;
    if (plan.main != null && !picked) {
      setNotice(errorCard(prompt, "未找到指定的主图，请检查引用顺序后重新发送"));
      dock.setPhrase(prompt);
      return;
    }
    const main = picked ?? refs.find((i) => i.role === "主图");
    if (!picked && plan.main === null && refs.some((i) => i.role === "主图" && !i.canSetMain)) {
      setNotice(errorCard(prompt, "画稿会作为主图使用，仅参考风格时请选择参考图片。"));
      dock.setPhrase(prompt);
      return;
    }
    const needsSource = ["mockup", "edit"].includes(plan.intent);
    if (needsSource && refs.length === 1 && refs[0]?.file && !main) {
      setNotice(errorCard(prompt, "请将需要处理的图片设为主图"));
      dock.setPhrase(prompt);
      return;
    }
    const ambiguous =
      photos.length > 1 &&
      photos.every((i) => i.canSetMain) &&
      !explicit &&
      plan.main === undefined &&
      (needsSource || raw.filter((i) => i.role === "主图").length > 1 || !main);
    const begin = (index: number | null) =>
      perform(prompt, () => execute(plan, prompt, refs, index));
    if (ambiguous) {
      setNotice({
        prompt,
        stage: "clarify",
        title: needsSource ? "要使用哪张图？" : "哪张图需要保留主体？",
        detail: needsSource ? "只使用选定的画稿。" : "其余图片只参考风格。",
        directions: [],
        actions: [
          ...photos.map((i, j) => ({
            ...action("图 " + (j + 1), () => begin(refs.indexOf(i))),
            image: i.image,
          })),
          ...(!needsSource ? [action("仅参考风格", () => begin(null))] : []),
        ],
      });
      return;
    }
    begin(plan.main === null || !main ? null : refs.indexOf(main));
  }
  function submit(text: string) {
    if (!text || busy) return false;
    const imageCount = inputs.filter((i) => i.canSetMain || i.role === "主图").length;
    const plan = parseCreativePlan(text, {
      hasImages: imageCount > 0,
      imageCount,
      hasTask: !!saved || inputs.some((i) => nodeById(i.nodeId)?.kind === "generate"),
      mode: dock.choice,
    });
    if (!plan) return false;
    start(plan, text);
    return true;
  }
  function startPrompt(prompt: string, mode: "visual" | "poster", ids?: number[]) {
    const refs =
      mentioned.length || !ids?.length
        ? inputs
        : buildInputs(
            dock,
            ids.filter((id) => selected.includes(id)),
            nodes,
          );
    const parsed = parseCreativePlan(prompt, {
      hasImages: refs.length > 0,
      hasTask: !!saved,
      mode,
    });
    start({ prompt, count: 1, draft: false, ...parsed, intent: "explore", mode }, prompt, refs);
  }

  const task =
    notice ??
    (saved
      ? describeCreativeTask(saved, {
          gen,
          output,
          nodes,
          processing,
          streams,
          previews,
          mockup,
          run,
          perform,
        })
      : processing
        ? {
            ...errorCard(dock.phrase, "正在整理素材与连线"),
            stage: "building" as const,
            title: "正在搭建流程",
          }
        : null);
  const dismissNotice = () => {
    if (notice?.stage === "clarify" && !dock.phrase.trim()) dock.setPhrase(notice.prompt);
    setNotice(null);
  };
  return {
    inputs,
    task,
    busy,
    submit,
    startPrompt,
    choose,
    dismissNotice,
    reset: () => {
      setNotice(null);
      setOverride(undefined);
      saveTask(undefined);
      clearUploads();
      state().clearCommandScope();
    },
    setMain: (main: string | null) => {
      setOverride({ key, main });
      dismissNotice();
    },
  };
}

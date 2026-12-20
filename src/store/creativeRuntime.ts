import { type CreativeTask, resolveChoice } from "@core/creativeTask.ts";
import { editSource } from "@core/imageTask.ts";
import { useCanvasStore } from "./canvasStore.ts";
import { estimatedHeight, estimatedWidth } from "./graphHelpers.ts";

export function saveTask(creativeTask?: CreativeTask) {
  useCanvasStore.setState({ creativeTask });
}

export function focusCreativeNode(id: number) {
  const store = useCanvasStore.getState();
  const node = store.nodes.find((n) => n.id === id);
  if (!node) return;
  store.selectNode(id);
  useCanvasStore.setState({
    lastAddedNode: { id, seq: (store.lastAddedNode?.seq ?? 0) + 1, assistant: true },
  });
}

export function creativeBounds(
  node: Parameters<typeof estimatedWidth>[0] & Parameters<typeof estimatedHeight>[0],
  viewWidth: number,
  viewHeight: number,
) {
  const w = estimatedWidth(node);
  const h = estimatedHeight(node);
  const right = viewWidth >= 900 ? 460 : 36;
  const width = Math.max(240, viewWidth - right - 96);
  const zoom = Math.max(0.3, Math.min(1, width / w, (viewHeight - 180) / h));
  return { x: w / 2 + (right - 96) / 2 / zoom, y: h / 2, zoom };
}

// A direction is resolved against the current node, never the last node on the canvas.
export function continueCreativeTask(task: CreativeTask, index?: number) {
  const state = useCanvasStore.getState();
  const source = state.nodes.find((node) => node.id === task.sourceId);
  if (!source || source.disabled) throw new Error("请重新选择可用的画稿");
  const isGen = source.kind === "generate";
  const choice = isGen ? resolveChoice(source, index, task.directionId) : undefined;
  if (isGen && choice == null) {
    if (!source.directions?.length) throw new Error("请先完成探索，再选择方向");
    saveTask({ ...task, genId: source.id, outputId: undefined });
    return;
  }
  const dir = choice == null ? undefined : source.directions?.[choice];
  if (isGen && (!dir || dir.error || source.status === "running" || source.status === "error"))
    throw new Error("这个方向暂不可用，请选择其他方向或重试");
  const next = {
    ...task,
    genId: isGen ? source.id : task.genId,
    directionId: dir?.id ?? task.directionId,
  };
  if (task.editing) {
    if (!editSource(source, dir?.id)) throw new Error("请选择一张可以精修的图片");
    saveTask(next);
    state.openImageEdit(source.id, task.prompt, dir?.id);
    return;
  }
  const { outputId, editId } = state.extendCreativeGraph({
    sourceId: source.id,
    direction: choice,
    scene: task.scene,
    replaceId: task.replaceId,
  });
  saveTask({ ...next, outputId, editId, replaceId: undefined });
}

import { z } from "zod/mini";
import type { CanvasNode } from "./types.ts";

// One active thread per project. Photos and artwork stay on their owning nodes.
export const creativeTaskSchema = z.object({
  prompt: z.string(),
  sourceId: z.number(),
  genId: z.optional(z.number()),
  outputId: z.optional(z.number()),
  editId: z.optional(z.number()),
  directionId: z.optional(z.string()),
  scene: z.optional(
    z.enum(["lightbox", "street_wall", "tote_bag", "magazine", "phone_screen", "coffee_cup"]),
  ),
  replaceId: z.optional(z.number()),
  editing: z.optional(z.boolean()),
  awaitingRun: z.optional(z.boolean()),
});
export type CreativeTask = z.infer<typeof creativeTaskSchema>;

export function liveCreativeTask(task: CreativeTask | undefined, nodes: CanvasNode[]) {
  if (!task) return;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (!byId.has(task.sourceId) || (task.genId != null && byId.get(task.genId)?.kind !== "generate"))
    return;
  if (task.outputId != null && !byId.has(task.outputId))
    return { ...task, outputId: undefined, editId: undefined, directionId: undefined };
  return task;
}

export function resolveChoice(node: CanvasNode, index?: number, selectedId?: string) {
  const items = node.directions ?? [];
  if (index != null) return index;
  if (selectedId != null) return items.findIndex((d) => d.id === selectedId);
  return items.length === 1 ? 0 : undefined;
}

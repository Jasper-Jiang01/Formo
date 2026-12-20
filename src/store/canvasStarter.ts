import { buildTemplateWorkspace } from "@core/projects.ts";
import type { CanvasState } from "./canvasState.ts";

// Blank projects preload two hidden starter cards. Only replace the exact pristine
// pair, never a user's configured cards, group or explicitly referenced input.
export function canvasStarter(state: CanvasState) {
  const { nodes, edges } = state;
  if (
    nodes.length !== 2 ||
    edges.length !== 1 ||
    state.groups.length ||
    state.creativeTask ||
    nodes[0]?.kind !== "brief" ||
    nodes[0].text ||
    nodes[0].document ||
    nodes[1]?.kind !== "generate" ||
    nodes[1].directions?.length
  )
    return undefined;
  const blank = buildTemplateWorkspace("", "blank");
  if (
    JSON.stringify(nodes) !== JSON.stringify(blank.nodes) ||
    JSON.stringify(edges) !== JSON.stringify(blank.edges)
  )
    return;
  return { brief: nodes[0], explore: nodes[1] };
}

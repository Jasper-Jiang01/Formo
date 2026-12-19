import type { CanvasNode } from "./types.ts";
type Data = Pick<
  CanvasNode,
  | "directions"
  | "artwork"
  | "mode"
  | "note"
  | "exploreDimension"
  | "divergence"
  | "breedConfig"
  | "avoid"
  | "ratio"
  | "imageTask"
  | "visualTarget"
  | "frameMode"
  | "lastRunMeta"
  | "directionCount"
  | "layouts"
  | "typography"
  | "reason"
  | "source"
  | "borrowIdx"
  | "keepIdx"
>;
export interface Revision {
  parent?: number;
  label: string;
  data: Data;
}
function snapshot(n: CanvasNode, label: string, parent?: number): Revision {
  const {
    directions,
    artwork,
    mode,
    note,
    exploreDimension,
    divergence,
    breedConfig,
    avoid,
    ratio,
    imageTask,
    visualTarget,
    frameMode,
    lastRunMeta,
    directionCount,
    layouts,
    typography,
    reason,
    source,
    borrowIdx,
    keepIdx,
  } = n;
  return {
    parent,
    label,
    data: {
      directions,
      artwork,
      mode,
      note,
      exploreDimension,
      divergence,
      breedConfig,
      avoid,
      ratio,
      imageTask,
      visualTarget,
      frameMode,
      lastRunMeta,
      directionCount,
      layouts,
      typography,
      reason,
      source,
      borrowIdx,
      keepIdx,
    },
  };
}
export function recordVersion(
  previous: CanvasNode,
  next: CanvasNode,
  label: string,
  automatic = false,
): CanvasNode {
  if (automatic && !previous.versions?.length) return next;
  const history = [...(previous.versions ?? [])];
  if (
    automatic &&
    previous.currentVersion === history.length &&
    history.at(-1)?.label === "本机预览"
  ) {
    history[history.length - 1] = snapshot(next, "本机预览", history.at(-1)?.parent);
    return { ...next, versions: history, currentVersion: history.length };
  }
  if (!history.length && (previous.directions?.length || previous.artwork))
    history.push(snapshot(previous, "初稿"));
  history.push(
    snapshot(
      next,
      automatic ? "本机预览" : label,
      previous.currentVersion ?? (history.length || undefined),
    ),
  );
  return { ...next, versions: history, currentVersion: history.length };
}
export function restoreVersion(node: CanvasNode, version: number): CanvasNode {
  const row = node.versions?.[version - 1];
  if (!row) return node;
  return {
    ...node,
    ...row.data,
    currentVersion: version,
    status: "ready",
    stale: false,
    runMessage: undefined,
  };
}

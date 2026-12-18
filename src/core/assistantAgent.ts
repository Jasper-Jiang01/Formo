import { NODE_REGISTRY } from "./nodeRegistry.ts";
import type { TaskChoice } from "./imageTask.ts";
import type { CanvasEdge, CanvasNode, TechniqueItem } from "./types.ts";

export interface CanvasSnapshotNode {
  id: number;
  kind: string;
  label: string;
  name?: string;
  title?: string;
  text?: string;
  hasImage?: boolean;
  colors?: string[];
  tags?: string[];
  directionCount?: number;
  status?: string;
}

export interface CanvasSnapshotTechnique {
  id: string;
  name: string;
  badge?: string;
  mode?: string;
}

export interface CanvasSnapshot {
  nodes: CanvasSnapshotNode[];
  edges: Array<{ from: number; to: number }>;
  selectedIds: number[];
  mentionedIds: number[];
  techniques: CanvasSnapshotTechnique[];
}

export interface AssistantHistoryTurn {
  role: "user" | "assistant";
  text: string;
}

export type CanvasActionCommand =
  | {
      type: "generate_visual";
      prompt: string;
      targetNodeIds?: number[];
    }
  | {
      type: "design_poster";
      prompt: string;
      targetNodeIds?: number[];
    }
  | {
      type: "edit_image";
      prompt: string;
      nodeId?: number;
      scope?: "subject" | "background" | "region" | "both";
    }
  | {
      type: "extract_palette";
      nodeId: number;
    }
  | {
      type: "create_moodboard";
      nodeIds: number[];
      name?: string;
    }
  | {
      type: "create_series";
      sourceNodeId: number;
    }
  | {
      type: "create_matrix";
      mixNodeId: number;
    }
  | {
      type: "update_brief";
      nodeId: number;
      text: string;
    }
  | {
      type: "connect_nodes";
      fromId: number;
      toId: number;
    }
  | {
      type: "apply_technique";
      techniqueId: string;
    }
  | {
      type: "save_technique";
      genNodeId: number;
    }
  | {
      type: "focus_node";
      nodeId: number;
    };

export interface AssistantTraceStep {
  tool: string;
  label: string;
  detail?: string;
  status: "ok" | "error";
}

export interface AssistantAgentRequest {
  message: string;
  history?: AssistantHistoryTurn[];
  canvas: CanvasSnapshot;
  modeChoice?: TaskChoice;
}

export interface AssistantAgentResponse {
  reply: string;
  actions: CanvasActionCommand[];
  trace: AssistantTraceStep[];
  model?: string;
  provider?: string;
}

/**
 * Builds a compact, privacy-safe summary of the current canvas for the Chat Agent.
 * Never serializes raw base64 images, API keys, or oversized documents.
 */
export function buildCanvasSnapshot(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  selectedIds: number[],
  mentionedIds: number[],
  techniques: TechniqueItem[],
): CanvasSnapshot {
  const visibleNodes = nodes
    .filter((n) => (n.kind as string) !== "groupSection" && !n.disabled)
    .slice(0, 40);

  const visibleIdSet = new Set(visibleNodes.map((n) => n.id));

  const snapshotNodes: CanvasSnapshotNode[] = visibleNodes.map((n) => {
    const meta = NODE_REGISTRY[n.kind];
    const hasImage = Boolean(
      n.image ||
        n.artwork?.image ||
        n.images?.length ||
        n.directions?.some((d) => Boolean(d.artwork?.image)),
    );
    const colors = n.colors?.length
      ? n.colors.slice(0, 6)
      : n.analyzedColors?.length
        ? n.analyzedColors.slice(0, 6)
        : undefined;
    const tags = n.tags?.length
      ? n.tags.slice(0, 6)
      : n.analyzedMoodTags?.length
        ? n.analyzedMoodTags.slice(0, 6)
        : undefined;

    return {
      id: n.id,
      kind: n.kind,
      label: meta?.label ?? n.kind,
      ...(n.name?.trim() ? { name: n.name.trim().slice(0, 48) } : {}),
      ...(n.title?.trim() ? { title: n.title.trim().slice(0, 48) } : {}),
      ...(n.text?.trim() ? { text: n.text.trim().slice(0, 140) } : {}),
      ...(hasImage ? { hasImage: true } : {}),
      ...(colors ? { colors } : {}),
      ...(tags ? { tags } : {}),
      ...(n.directions?.length ? { directionCount: n.directions.length } : {}),
      ...(n.status ? { status: n.status } : {}),
    };
  });

  const snapshotEdges = edges
    .filter((e) => visibleIdSet.has(e.from) && visibleIdSet.has(e.to))
    .slice(0, 60)
    .map((e) => ({ from: e.from, to: e.to }));

  const snapshotTechniques: CanvasSnapshotTechnique[] = techniques.slice(0, 16).map((t) => ({
    id: t.id,
    name: t.name.slice(0, 48),
    ...(t.badge ? { badge: t.badge } : {}),
    ...(t.mode ? { mode: t.mode } : {}),
  }));

  return {
    nodes: snapshotNodes,
    edges: snapshotEdges,
    selectedIds: selectedIds.filter((id) => visibleIdSet.has(id)).slice(0, 12),
    mentionedIds: mentionedIds.filter((id) => visibleIdSet.has(id)).slice(0, 12),
    techniques: snapshotTechniques,
  };
}

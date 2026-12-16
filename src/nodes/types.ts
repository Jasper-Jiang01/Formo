import type { Node, NodeProps } from "@xyflow/react";
import type { CanvasGroup, CanvasNode } from "@core/types.ts";

export interface AlteraFlowNodeData extends Record<string, unknown> {
  node: CanvasNode;
}

export interface GroupSectionNodeData extends Record<string, unknown> {
  group: CanvasGroup;
  width: number;
  height: number;
  memberCount: number;
  summary: string;
}

export type AlteraFlowNode = Node<AlteraFlowNodeData>;
export type GroupSectionFlowNode = Node<GroupSectionNodeData, "canvasGroup">;
export type AnyCanvasFlowNode = AlteraFlowNode | GroupSectionFlowNode;
export type AlteraNodeProps = NodeProps<AlteraFlowNode>;
export type GroupSectionNodeProps = NodeProps<GroupSectionFlowNode>;

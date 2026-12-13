import type { Node, NodeProps } from "@xyflow/react";
import type { CanvasNode } from "@core/types.ts";

export interface AlteraFlowNodeData extends Record<string, unknown> {
  node: CanvasNode;
}

export type AlteraFlowNode = Node<AlteraFlowNodeData>;
export type AlteraNodeProps = NodeProps<AlteraFlowNode>;

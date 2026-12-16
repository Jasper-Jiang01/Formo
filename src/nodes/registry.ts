import { ExportNode } from "@/nodes/ExportNode.tsx";
import { GroupSectionNode } from "@/nodes/GroupSectionNode.tsx";
import type { NodeTypes } from "@xyflow/react";
import { AssetNode } from "@/nodes/AssetNode.tsx";
import { BriefNode } from "@/nodes/BriefNode.tsx";
import { EditNode } from "@/nodes/EditNode.tsx";
import { GenerateNode } from "@/nodes/GenerateNode.tsx";
import { LayoutNode } from "@/nodes/LayoutNode.tsx";
import { MixNode } from "@/nodes/MixNode.tsx";
import { PaletteNode } from "@/nodes/PaletteNode.tsx";
import { StyleNode } from "@/nodes/StyleNode.tsx";

export const NODE_TYPES: NodeTypes = {
  asset: AssetNode,
  brief: BriefNode,
  style: StyleNode,
  palette: PaletteNode,
  layout: LayoutNode,
  generate: GenerateNode,
  mix: MixNode,
  edit: EditNode,
  export: ExportNode,
  canvasGroup: GroupSectionNode,
};

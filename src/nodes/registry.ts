import { ExportNode } from "@/nodes/ExportNode.tsx";
import { GroupSectionNode } from "@/nodes/GroupSectionNode.tsx";
import type { NodeTypes } from "@xyflow/react";
import { AssetNode } from "@/nodes/AssetNode.tsx";
import { BriefNode } from "@/nodes/BriefNode.tsx";
import { DnaNode } from "@/nodes/DnaNode.tsx";
import { EditNode } from "@/nodes/EditNode.tsx";
import { GenerateNode } from "@/nodes/GenerateNode.tsx";
import { LayoutNode } from "@/nodes/LayoutNode.tsx";
import { MixNode } from "@/nodes/MixNode.tsx";
import { Model3dNode } from "@/nodes/Model3dNode.tsx";
import { PaletteNode } from "@/nodes/PaletteNode.tsx";
import { SeriesNode } from "@/nodes/SeriesNode.tsx";
import { StyleNode } from "@/nodes/StyleNode.tsx";

export const NODE_TYPES: NodeTypes = {
  asset: AssetNode,
  model3d: Model3dNode,
  brief: BriefNode,
  style: StyleNode,
  palette: PaletteNode,
  dna: DnaNode,
  layout: LayoutNode,
  generate: GenerateNode,
  mix: MixNode,
  edit: EditNode,
  series: SeriesNode,
  export: ExportNode,
  canvasGroup: GroupSectionNode,
};

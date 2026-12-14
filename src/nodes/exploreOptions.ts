import type { CanvasNode } from "@core/types.ts";

export const EXPLORE_DIMENSIONS: {
  id: NonNullable<CanvasNode["exploreDimension"]>;
  label: string;
}[] = [
  { id: "smart", label: "智能发散" },
  { id: "style", label: "风格" },
  { id: "composition", label: "构图" },
  { id: "palette", label: "配色" },
  { id: "texture", label: "材质" },
  { id: "concept", label: "创意概念" },
];

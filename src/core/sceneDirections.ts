import type { CanvasNode } from "./types.ts";
import type { EditScope } from "./imageTask.ts";
import type { ImageInput } from "./references.ts";

export interface SceneDirectionResult {
  name: string;
  rationale: string;
  prompt: string;
}

interface SceneInputs {
  isVisual: boolean;
  img?: string;
  count: number;
  instruction: string;
  scope: EditScope;
  isModel3dSource: boolean;
  planRefs: ImageInput[];
  dnaInstruction?: string;
  pal?: CanvasNode;
}

// Do not inject hardcoded staging templates ("近景聚焦 / 纵深叙事 / 斜向动势 / 框景留白")
// or hardcoded set descriptions ("floorless space / S-curve / miniature world") into visual
// exploration prompts; let the user's brief and dynamic planner drive each direction naturally.
export function sceneDirection(
  _input: SceneInputs,
  _gen: CanvasNode,
  _slot: number,
): SceneDirectionResult | undefined {
  return undefined;
}

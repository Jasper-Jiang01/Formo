import type { CanvasNode } from "@core/types.ts";

export interface DraftProps {
  draft: CanvasNode;
  setDraft: (next: CanvasNode) => void;
}

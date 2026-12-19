import { useMemo } from "react";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { collectExploreInputs } from "@/store/explorationPipeline.ts";
import { contentNodes } from "@/store/positions.ts";

// Use the same source, reference scopes and poster mode as the pending run.
// Ignore position-only updates while the user moves a card.
export function useExplorePreview(node: CanvasNode) {
  const nodes = useCanvasStore((s) => contentNodes(s.nodes));
  const edges = useCanvasStore((s) => s.edges);
  return useMemo(() => {
    const result = collectExploreInputs(nodes, edges, node, new Set());
    return result.ok ? result.data : undefined;
  }, [nodes, edges, node]);
}

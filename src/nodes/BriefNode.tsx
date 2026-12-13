import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const BriefNode = memo(function BriefNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const selectIdea = useCanvasStore((s) => s.selectIdea);

  return (
    <NodeFrame node={node} selected={Boolean(selected)}>
      <div className="space-y-2.5 p-3.5 text-xs">
        <div className="text-[14px] font-semibold text-ink">{node.title}</div>
        <p className="line-clamp-3 leading-relaxed text-ink-2/85">{node.text}</p>
        {node.ideas && (
          <div className="nodrag nopan flex flex-wrap gap-1.5 pt-0.5">
            {node.ideas.map((t) => (
              <button
                key={t}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectIdea(node.id, t);
                }}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                  node.idea === t
                    ? "border-accent-bright bg-accent/20 text-accent-bright"
                    : "border-line bg-well text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

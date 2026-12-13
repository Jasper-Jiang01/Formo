import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;

  return (
    <NodeFrame node={node} selected={Boolean(selected)} subtitle={node.name}>
      <div>
        {node.images?.length ? (
          <img
            src={node.images[0]}
            alt={node.name || "情绪板"}
            draggable={false}
            className="block h-[112px] w-full object-cover"
          />
        ) : null}
        {node.tags?.length ? (
          <div className="flex flex-wrap gap-1.5 p-2.5">
            {node.tags.map((t) => (
              <span
                key={t}
                className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 text-[10.5px] font-medium text-cyan-400"
              >
                {t}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </NodeFrame>
  );
});

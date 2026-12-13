import { Lock } from "lucide-react";
import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";

export const PaletteNode = memo(function PaletteNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;

  return (
    <NodeFrame node={node} selected={Boolean(selected)} subtitle={node.name}>
      <div className="flex h-[68px] overflow-hidden">
        {(node.colors || []).map((c) => (
          <div
            key={c}
            className="grid flex-1 place-items-center transition-[flex-grow] duration-200 hover:flex-[1.35]"
            style={{ background: c }}
            title={c}
          >
            {node.lockColor === c && <Lock className="h-3 w-3 text-white drop-shadow" />}
          </div>
        ))}
      </div>
    </NodeFrame>
  );
});

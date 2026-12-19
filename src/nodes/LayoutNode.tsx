import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";

export const LayoutNode = memo(function LayoutNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;

  return (
    <NodeFrame node={node} selected={Boolean(selected)} subtitle={node.ratio}>
      <p className="px-3 pt-2 text-xs text-muted">
        旧版排版 · {node.layouts?.join(" / ") || "未指定版式"}。连入图片不会自动改变版式。
      </p>
      <div className="grid grid-cols-2 gap-2 p-3">
        <div className="grid h-16 grid-cols-2 grid-rows-[3fr_1fr] gap-1 rounded-lg border border-accent-bright/45 bg-accent/10 p-1.5">
          <div className="col-span-2 rounded bg-accent-bright/85" />
          <div className="col-span-2 rounded bg-accent-bright/35" />
        </div>
        <div className="grid h-16 grid-cols-2 grid-rows-[1fr_2fr_1fr] gap-1 rounded-lg border border-accent-bright/45 bg-accent/10 p-1.5">
          <div className="col-span-2 rounded bg-accent-bright/85" />
          <div className="rounded bg-accent-bright/35" />
          <div className="rounded bg-accent-bright/35" />
          <div className="col-span-2 rounded bg-accent-bright/35" />
        </div>
      </div>
    </NodeFrame>
  );
});

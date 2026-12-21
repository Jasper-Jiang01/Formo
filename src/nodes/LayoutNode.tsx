import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";

export const LayoutNode = memo(function LayoutNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;

  return (
    <NodeFrame node={node} selected={Boolean(selected)} subtitle={node.ratio}>
      <p className="px-3.5 pt-1 text-xs text-node-ink-2">
        旧版排版 · {node.layouts?.join(" / ") || "未指定版式"}。连入图片不会自动改变版式。
      </p>
      <div className="grid grid-cols-2 gap-2 px-3 pb-3 pt-2">
        <div className="grid h-16 grid-cols-2 grid-rows-[3fr_1fr] gap-1 rounded-[14px] border border-node-selected/45 bg-node-chip p-1.5">
          <div className="col-span-2 rounded-md bg-node-accent/85" />
          <div className="col-span-2 rounded-md bg-node-accent/35" />
        </div>
        <div className="grid h-16 grid-cols-2 grid-rows-[1fr_2fr_1fr] gap-1 rounded-[14px] border border-node-selected/45 bg-node-chip p-1.5">
          <div className="col-span-2 rounded-md bg-node-accent/85" />
          <div className="rounded-md bg-node-accent/35" />
          <div className="rounded-md bg-node-accent/35" />
          <div className="col-span-2 rounded-md bg-node-accent/35" />
        </div>
      </div>
    </NodeFrame>
  );
});

import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";

// Read old export cards without introducing a second exporter or an editable copy.
export const ExportNode = memo(function ExportNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openExport = () => {
    const state = useCanvasStore.getState();
    const sources = collectUpstreamNodes(state.nodes, state.edges, node.id)
      .filter((n) => n.artwork || n.directions?.length);
    if (sources.length !== 1) return state.showToast("请连接一个已有画面的探索或编辑节点");
    state.selectNode(sources[0]!.id);
    state.setExportOpen(true);
  };
  return (
    <NodeFrame node={node} selected={Boolean(selected)} disableEditDialog hideQuickExtend>
      <div className="px-3 pb-3 pt-1 text-xs">
        <button type="button" onClick={openExport}
          className="nodrag nopan w-full rounded-[14px] bg-primary px-3 py-2.5 font-semibold text-primary-foreground transition hover:opacity-90">
          在顶部菜单导出来源稿
        </button>
      </div>
    </NodeFrame>
  );
});

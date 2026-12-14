import { memo } from "react";
import { BoardImages } from "@/components/nodes/BoardImages.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const importImages = useCanvasStore((s) => s.importImages);
  const update = useCanvasStore((s) => s.updateNode);
  const save = useCanvasStore((s) => s.saveCollection);
  const count = node.images?.length || 0;
  return (
    <NodeFrame
      toolbarActions={
        count ? (
          <button
            type="button"
            onClick={() => save(node.id)}
            className="rounded-lg px-2 py-1 text-ink-2 hover:bg-fill-hover"
          >
            收藏到本机
          </button>
        ) : null
      }
      node={node}
      selected={Boolean(selected)}
      subtitle={(node.name || "情绪板") + " · " + count + "/4"}
    >
      <div data-board-id={node.id} className="space-y-2 p-2">
        <BoardImages node={node} update={(patch) => update(node.id, patch)} />
        <label className="nodrag nopan grid cursor-pointer place-items-center rounded-lg border border-dashed border-line-strong p-2 text-[11px] text-ink-2 hover:border-accent-bright">
          {count === 4 ? "已满 · 移除图片后再添加" : "＋ 拖入或选择参考图 · 最多 4 张"}
          <input
            type="file"
            multiple
            accept="image/*"
            disabled={count === 4}
            className="hidden"
            onChange={(e) => {
              void importImages(Array.from(e.target.files || []), { boardId: node.id });
              e.target.value = "";
            }}
          />
        </label>
        {node.tags?.length ? (
          <p className="text-[11px] text-ink-2">{node.tags.join(" · ")}</p>
        ) : null}
        <p className="text-[10px] text-muted">仅借色时本机取色 · 质感供模型参考</p>
      </div>
    </NodeFrame>
  );
});

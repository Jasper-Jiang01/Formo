import { Download, Pencil } from "lucide-react";
import { memo } from "react";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const EditNode = memo(function EditNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openEditor = useCanvasStore((s) => s.openEditor);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={() => openEditor(node.id)}
        className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
      >
        <Pencil className="h-3 w-3" />
        局部编辑
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-white transition hover:bg-accent-bright"
      >
        <Download className="h-3 w-3" />
        导出 PNG
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "svg")}
        className="rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
      >
        SVG
      </button>
    </>
  );

  const footer = node.reason ? (
    <div className="mt-1.5 px-1 text-[11px] text-emerald-400">✓ {node.reason}</div>
  ) : null;

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      toolbarActions={toolbarActions}
      footer={footer}
      hideQuickExtend
    >
      {node.artwork ? (
        <div
          onClick={(e) => {
            e.stopPropagation();
            openEditor(node.id);
          }}
          title="点击打开局部编辑"
          className="nodrag nopan cursor-pointer"
          dangerouslySetInnerHTML={{
            __html: renderArtworkSvg(node.artwork, null).replace(
              "<svg ",
              '<svg style="width:100%;height:auto;display:block" ',
            ),
          }}
        />
      ) : (
        <div className="grid h-44 place-items-center bg-well text-xs text-muted">
          等待采用方向
        </div>
      )}
    </NodeFrame>
  );
});

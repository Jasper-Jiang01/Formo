import { Plus, Upload } from "lucide-react";
import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const addImageToMoodboard = useCanvasStore((s) => s.addImageToMoodboard);
  const images = node.images || [];

  const toolbarActions = (
    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30">
      <Plus className="h-3 w-3" />
      收纳参考 ({images.length}/4)
      <input
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void addImageToMoodboard(node.id, f);
          e.target.value = "";
        }}
      />
    </label>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={`${node.name || "情绪板"} · ${images.length}/4`}
      toolbarActions={toolbarActions}
    >
      <div>
        {images.length > 0 ? (
          <div
            className={`grid gap-0.5 bg-well ${
              images.length === 1 ? "grid-cols-1" : "grid-cols-2"
            }`}
          >
            {images.slice(0, 4).map((src, idx) => (
              <img
                key={`${src}-${idx}`}
                src={src}
                alt={`${node.name || "情绪板"} ${idx + 1}`}
                draggable={false}
                className={`block w-full object-cover ${
                  images.length === 1 ? "h-[120px]" : "h-[76px]"
                }`}
              />
            ))}
          </div>
        ) : (
          <label
            onClick={(e) => e.stopPropagation()}
            className="nodrag nopan flex h-[108px] cursor-pointer flex-col items-center justify-center gap-1.5 bg-well text-xs text-muted transition hover:text-ink"
          >
            <Upload className="h-4 w-4 opacity-70" />
            <span>直接拖入或添加 1–4 张参考图</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void addImageToMoodboard(node.id, f);
                e.target.value = "";
              }}
            />
          </label>
        )}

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

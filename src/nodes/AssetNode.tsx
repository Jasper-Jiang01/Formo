import { Sparkles, Upload } from "lucide-react";
import { memo } from "react";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const AssetNode = memo(function AssetNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);

  const toolbarActions = (
    <>
      {node.image && (
        <button
          type="button"
          onClick={() => void decomposeAsset(node.id)}
          className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
        >
          <Sparkles className="h-3 w-3" />
          AI 拆解
        </button>
      )}
      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink">
        <Upload className="h-3 w-3" />
        {node.image ? "换图" : "上传"}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void uploadAssetImage(node.id, f);
            e.target.value = "";
          }}
        />
      </label>
    </>
  );

  const footer =
    (node.analyzedColors?.length ?? 0) > 0 ? (
      <div className="mt-2 flex items-center gap-1.5 px-1">
        {node.analyzedColors!.map((c) => (
          <span
            key={c}
            className="h-3.5 w-3.5 rounded-full border border-white/20 shadow-sm"
            style={{ background: c }}
            title={c}
          />
        ))}
        <span className="ml-1 text-[11px] text-muted">已提取配色基因</span>
      </div>
    ) : null;

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={node.name}
      toolbarActions={toolbarActions}
      footer={footer}
      onQuickExtend={() => void decomposeAsset(node.id)}
      quickExtendTitle="拆解为 3 张基因卡"
    >
      {node.image ? (
        <img
          src={node.image}
          alt={node.name || "参考图"}
          draggable={false}
          className="block h-[168px] w-full object-cover"
        />
      ) : (
        <label
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan flex h-[140px] cursor-pointer flex-col items-center justify-center gap-2 bg-well text-xs text-muted transition hover:text-ink"
        >
          <Upload className="h-5 w-5 opacity-70" />
          <span>点击上传参考图片</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadAssetImage(node.id, f);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </NodeFrame>
  );
});

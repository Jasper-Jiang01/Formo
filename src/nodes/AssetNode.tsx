import { referenceHint } from "@core/references.ts";
import { Sparkles, Upload } from "lucide-react";
import { memo } from "react";
import { BORROW_DIMENSION_META, type BorrowDimension } from "@core/types.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const ALL_DIMS: BorrowDimension[] = ["palette", "composition", "texture", "mood"];

export const AssetNode = memo(function AssetNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);
  const toggleAssetDimension = useCanvasStore((s) => s.toggleAssetDimension);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const activeDims = node.dimensions ?? ["palette", "composition", "mood"];
  const enabled = useCanvasStore((s) => s.aiConfig.enabled);
  const isMainImage = node.role === "作为主图";

  const save = useCanvasStore((s) => s.saveCollection);
  const toolbarActions = (
    <>
      {node.image && (
        <button
          type="button"
          className="rounded-lg px-2 py-1 text-ink-2 hover:bg-fill-hover"
          onClick={() => save(node.id)}
        >
          收藏到本机
        </button>
      )}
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
      quickExtendTitle="拆解为配色 + 情绪板"
    >
      {node.image ? (
        <div>
          <img
            src={node.image}
            alt={node.name || "参考图"}
            draggable={false}
            className="block h-[160px] w-full object-cover"
          />
          <button
            type="button"
            className="nodrag nopan block w-full border-t border-line bg-accent/10 py-2 text-xs font-semibold text-accent-bright hover:bg-accent/20"
            onClick={(e) => {
              e.stopPropagation();
              openImageEdit(node.id);
            }}
          >
            精准修图
          </button>
          {/* Role quick toggle + 4-Dimension Explicit Borrow Toggles */}
          <div className="nodrag nopan space-y-1.5 border-t border-line bg-well/70 px-2.5 py-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] text-muted">用途</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateNode(
                    node.id,
                    { role: isMainImage ? "只作参考" : "作为主图" },
                    isMainImage
                      ? "已切换为「只作参考」（原图不入稿）"
                      : "已切换为「作为主图」（原图将进入探索画面）",
                  );
                }}
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
                  isMainImage
                    ? "border-jade/50 bg-jade/15 text-jade"
                    : "border-line bg-surface text-ink-2 hover:border-line-strong"
                }`}
              >
                {isMainImage
                  ? "作为主图（点击切参考）"
                  : (node.role || "只作参考") + "（点击设主图）"}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-[10px] text-muted">借用</span>
              {ALL_DIMS.map((dim) => {
                const on = activeDims.includes(dim);
                return (
                  <button
                    key={dim}
                    aria-pressed={on}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleAssetDimension(node.id, dim);
                    }}
                    className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                      on
                        ? "border-accent-bright/50 bg-accent/18 text-accent-bright"
                        : "border-line bg-surface text-muted hover:text-ink"
                    }`}
                  >
                    {on ? "✓ " : ""}
                    {BORROW_DIMENSION_META[dim].short}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-muted">{referenceHint(node, enabled)}</p>
          </div>
        </div>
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

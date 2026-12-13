import { GitBranch, Sparkles } from "lucide-react";
import { memo } from "react";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import type { DirectionItem } from "@core/types.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

function DirectionTile({
  nodeId,
  dir,
  idx,
  isBorrow,
  isKeep,
  parentSelected,
}: {
  nodeId: number;
  dir: DirectionItem;
  idx: number;
  isBorrow: boolean;
  isKeep: boolean;
  parentSelected: boolean;
}) {
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);

  return (
    <div className="group/tile flex min-w-0 flex-col">
      <div
        onClick={(e) => {
          e.stopPropagation();
          adoptToEdit(nodeId, idx);
        }}
        title="点击采用这版进入局部编辑"
        className="nodrag nopan relative cursor-pointer overflow-hidden rounded-xl border border-line transition hover:border-accent-bright"
        dangerouslySetInnerHTML={{
          __html: renderArtworkSvg(dir.artwork, null).replace(
            "<svg ",
            '<svg style="width:100%;height:auto;display:block" ',
          ),
        }}
      />

      <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
        <span className="truncate text-[11.5px] font-medium text-ink-2">
          {dir.label} · {dir.concept}
        </span>
      </div>
      <p className="mt-0.5 line-clamp-2 px-0.5 text-[10.5px] leading-snug text-muted">
        {dir.rationale}
      </p>

      {/* Only show per-direction mix/branch buttons when parent Explore card is selected or hovered */}
      <div
        className={`nodrag nopan mt-1.5 flex gap-1 transition-opacity duration-150 ${
          parentSelected ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "borrow", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
            isBorrow
              ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
              : "border-line bg-surface-2 text-muted hover:text-ink"
          }`}
        >
          {isBorrow ? "✓" : ""}配色
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "keep", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
            isKeep
              ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
              : "border-line bg-surface-2 text-muted hover:text-ink"
          }`}
        >
          {isKeep ? "✓" : ""}版式
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            branchDirection(nodeId, idx);
          }}
          className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-cyan-400 transition hover:bg-cyan-500/20"
          title="保留原方向，创建子分支继续发散"
        >
          <GitBranch className="h-2.5 w-2.5" />
          发散
        </button>
      </div>
    </div>
  );
}

export const GenerateNode = memo(function GenerateNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const runExplore = useCanvasStore((s) => s.runExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={() => void runExplore(node.id)}
        className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
      >
        <Sparkles className="h-3 w-3" />
        结合灵感生成
      </button>
      {(node.directions?.length ?? 0) > 0 && (
        <button
          type="button"
          onClick={() => adoptToEdit(node.id)}
          className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-white transition hover:bg-accent-bright"
        >
          组合进入局部编辑
        </button>
      )}
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={node.source}
      toolbarActions={toolbarActions}
      onQuickExtend={() => adoptToEdit(node.id)}
      quickExtendTitle="组合进入局部编辑"
    >
      <div className="p-3">
        <div
          className={`grid gap-2.5 ${
            (node.directions?.length ?? 0) >= 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {(node.directions || []).map((dir, i) => (
            <DirectionTile
              key={dir.id}
              nodeId={node.id}
              dir={dir}
              idx={i}
              isBorrow={node.borrowIdx === i}
              isKeep={node.keepIdx === i}
              parentSelected={Boolean(selected)}
            />
          ))}
        </div>
        {!node.directions?.length && (
          <div className="grid h-28 place-items-center rounded-xl bg-well text-xs text-muted">
            选中此节点后点击「结合灵感生成」
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

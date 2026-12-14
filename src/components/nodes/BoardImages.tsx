import { useCanvasStore } from "@/store/canvasStore.ts";
import {
  referenceHint,
  boardItems,
  boardPatch,
  changeDimension,
  dimensionKeys,
} from "@core/references.ts";
import { BORROW_DIMENSION_META, type CanvasNode } from "@core/types.ts";
export function BoardImages({
  node,
  update,
}: {
  node: CanvasNode;
  update: (patch: Partial<CanvasNode>) => void;
}) {
  const enabled = useCanvasStore((s) => s.aiConfig.enabled);
  const items = boardItems(node);
  return (
    <div className="nodrag nopan space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg bg-well p-1.5">
          <img
            className="h-12 w-12 rounded-md object-cover"
            draggable={false}
            src={item.image}
            alt={item.name || "参考图 " + (i + 1)}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[11px] text-ink-2">
              <span className="truncate">
                {i + 1} · {item.name || "参考图"}
              </span>
              <button
                type="button"
                className="px-1 text-muted hover:text-ink"
                aria-label={"移除第" + (i + 1) + "张图"}
                onClick={() => update(boardPatch(items.filter((_, j) => i !== j)))}
              >
                ×
              </button>
            </div>
            <div className="flex flex-wrap gap-0.5">
              {dimensionKeys.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="rounded bg-surface-2 px-1 py-0.5 text-[10px] text-ink-2 aria-pressed:bg-accent/20 aria-pressed:text-accent-bright"
                  aria-pressed={item.dimensions?.includes(d) ?? d !== "texture"}
                  title={BORROW_DIMENSION_META[d].label}
                  onClick={() =>
                    update(boardPatch(items.map((r, j) => (j === i ? changeDimension(r, d) : r))))
                  }
                >
                  {BORROW_DIMENSION_META[d].short}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[10px] text-muted">{referenceHint(item, enabled)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

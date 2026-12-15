import { AnimatePresence, m } from "motion/react";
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
  compact = false,
}: {
  node: CanvasNode;
  update: (patch: Partial<CanvasNode>) => void;
  compact?: boolean;
}) {
  const enabled = useCanvasStore((s) => s.aiConfig.enabled);
  const items = boardItems(node);
  if (!items.length) return null;

  if (compact) {
    return (
      <div className="nodrag nopan space-y-1.5">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2 rounded-lg bg-well p-1.5">
            <img
              className="h-12 w-12 shrink-0 rounded-md bg-surface object-contain"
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

  return (
    <div
      className={`nodrag nopan grid gap-2.5 ${
        items.length >= 2 ? "grid-cols-2" : "grid-cols-1"
      }`}
    >
      <AnimatePresence initial={false}>
        {items.map((item, i) => (
          <m.div
            key={`${item.name || "img"}-${i}-${item.image.slice(0, 24)}`}
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.88 }}
            transition={{ type: "spring", stiffness: 480, damping: 30, mass: 0.7 }}
            className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-well"
          >
            <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-well">
              <img
                className="block h-full w-full object-contain"
                draggable={false}
                src={item.image}
                alt={item.name || "参考图 " + (i + 1)}
              />
              <m.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.88 }}
                className="absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full border border-white/15 bg-[#10100f]/75 text-[12px] text-ink-2 backdrop-blur-sm transition-colors hover:bg-[#10100f] hover:text-ink"
                aria-label={"移除第" + (i + 1) + "张图"}
                onClick={() => update(boardPatch(items.filter((_, j) => i !== j)))}
              >
                ×
              </m.button>
            </div>
            <div className="flex-1 space-y-1.5 border-t border-line bg-surface/60 p-2">
              <div className="truncate text-[11px] font-medium text-ink-2">
                {i + 1} · {item.name || "参考图"}
              </div>
              <div className="flex flex-wrap gap-1">
                {dimensionKeys.map((d) => (
                  <m.button
                    key={d}
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-ink-2 transition-colors aria-pressed:bg-accent/20 aria-pressed:text-accent-bright"
                    aria-pressed={item.dimensions?.includes(d) ?? d !== "texture"}
                    title={BORROW_DIMENSION_META[d].label}
                    onClick={() =>
                      update(boardPatch(items.map((r, j) => (j === i ? changeDimension(r, d) : r))))
                    }
                  >
                    {BORROW_DIMENSION_META[d].short}
                  </m.button>
                ))}
              </div>
              <p className="text-[10px] text-muted">{referenceHint(item, enabled)}</p>
            </div>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

import { Check } from "lucide-react";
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

/** Replace cryptic hash/UUID filenames with a clean human label like "参考图 1". */
function cleanImageLabel(name: string | undefined, index: number): string {
  const base = (name || "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
  if (!base) return `参考图 ${index + 1}`;
  // Detect long hex hashes, UUIDs, or timestamp/random IDs
  const looksLikeHash =
    /^[a-f0-9_-]{12,}$/i.test(base) ||
    /^(img|image|photo|pic|screenshot|wx_camera|mmexport)[_-]?\d{6,}$/i.test(base);
  return looksLikeHash ? `参考图 ${index + 1}` : base;
}

export function BoardImages({
  node,
  update,
  compact = false,
  hideSingleThumbnail = false,
}: {
  node: CanvasNode;
  update: (patch: Partial<CanvasNode>) => void;
  compact?: boolean;
  hideSingleThumbnail?: boolean;
}) {
  const enabled = useCanvasStore((s) => s.aiConfig.enabled);
  const items = boardItems(node);
  if (!items.length) return null;

  if (compact) {
    const isSingle = hideSingleThumbnail && items.length === 1;
    return (
      <div className="nodrag nopan space-y-2">
        {items.map((item, i) => {
          const activeDims = dimensionKeys.filter(
            (d) => item.dimensions?.includes(d) ?? d !== "composition",
          );
          const label = cleanImageLabel(item.name, i);
          return (
            <div
              key={i}
              className={`rounded-[10px] ${
                isSingle ? "space-y-2" : "flex items-start gap-2.5 bg-well/80 p-2"
              }`}
            >
              {!isSingle && (
                <img
                  className="h-10 w-10 shrink-0 rounded-md bg-surface object-cover"
                  draggable={false}
                  src={item.image}
                  alt={label}
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate font-medium text-ink-2">
                    {isSingle ? "借鉴维度" : label}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-muted transition hover:bg-fill-hover hover:text-ink"
                    aria-label={"移除第" + (i + 1) + "张图"}
                    onClick={() => update(boardPatch(items.filter((_, j) => i !== j)))}
                  >
                    {isSingle ? "移除" : "×"}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {dimensionKeys.map((d) => {
                    const active = activeDims.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={active}
                        title={BORROW_DIMENSION_META[d].label}
                        onClick={() =>
                          update(
                            boardPatch(items.map((r, j) => (j === i ? changeDimension(r, d) : r))),
                          )
                        }
                        className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition ${
                          active
                            ? "border-ink/25 bg-ink text-canvas"
                            : "border-line bg-surface-2 text-ink-2 hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        {active && <Check className="h-3 w-3 shrink-0" strokeWidth={2.4} />}
                        {BORROW_DIMENSION_META[d].short}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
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
                    aria-pressed={item.dimensions?.includes(d) ?? d !== "composition"}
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

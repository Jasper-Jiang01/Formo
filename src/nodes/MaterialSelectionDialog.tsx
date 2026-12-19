import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Eraser, Paintbrush, Undo2 } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { loadBitmap, paintMask, type Stroke } from "@core/pixelEdit.ts";
import { subjectMask } from "@core/materialRender.ts";

const button =
  "rounded-lg px-3 h-8 text-xs text-ink-2 inline-flex gap-1 items-center hover:bg-fill-hover aria-pressed:bg-fill-selected aria-pressed:text-ink disabled:opacity-40";

export function MaterialSelectionDialog({
  image,
  mask,
  close,
  save,
}: {
  image: string;
  mask?: string;
  close: () => void;
  save: (mask?: string) => void;
}) {
  const layer = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const [strokes, setStrokes] = useState<Array<Stroke | "clear">>([]);
  const [erase, setErase] = useState(false);
  const [size, setSize] = useState(32);
  const [ready, setReady] = useState(false);
  const [hint, setHint] = useState<string>();
  useEffect(() => {
    let active = true;
    async function init() {
      const [source, selection] = await Promise.all([
        loadBitmap(image),
        mask ? loadBitmap(mask) : undefined,
      ]);
      const canvas = layer.current;
      if (!canvas || !active) return;
      const scale = Math.min(1, 1024 / Math.max(source.naturalWidth, source.naturalHeight));
      canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
      try {
        base.current = subjectMask(source, canvas.width, canvas.height, selection);
      } catch {
        setHint("未识别出清晰轮廓，请涂抹需要转换的部分。");
      }
      setReady(true);
    }
    void init().catch((e: Error) => {
      if (active) setHint(e.message);
    });
    return () => {
      active = false;
    };
  }, [image, mask]);

  const draw = useCallback(
    (active?: Stroke) => {
      const canvas = layer.current,
        ctx = canvas?.getContext("2d");
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const lastClear = strokes.lastIndexOf("clear");
      if (lastClear < 0 && base.current) ctx.drawImage(base.current, 0, 0);
      for (const stroke of strokes.slice(lastClear + 1))
        if (stroke !== "clear") paintMask(ctx, stroke);
      if (active) paintMask(ctx, active);
    },
    [strokes],
  );
  useEffect(() => {
    if (ready) draw();
  }, [ready, draw]);
  const paint = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget,
      box = canvas.getBoundingClientRect();
    if (cursor.current) {
      cursor.current.style.display = "block";
      cursor.current.style.left = event.clientX - box.left + "px";
      cursor.current.style.top = event.clientY - box.top + "px";
    }
    if (!current.current) return;
    current.current.points.push([
      ((event.clientX - box.left) * canvas.width) / box.width,
      ((event.clientY - box.top) * canvas.height) / box.height,
    ]);
    draw(current.current);
  };
  const done = () => {
    const canvas = layer.current;
    if (!canvas || !ready) return;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels.some((v, i) => i % 4 === 3 && v > 0)) return setHint("请先涂抹需要转换的部分。");
    save(canvas.toDataURL("image/png"));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="lg"
        className="nodrag nopan nowheel overflow-y-auto text-ink"
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <DialogTitle>修正材质范围</DialogTitle>
        <DialogDescription className="mt-1 text-xs text-ink-2">
          蓝色区域会更换材质。可擦去误选的背景，或涂抹补全细节。
        </DialogDescription>
        <div className="my-3 flex flex-wrap items-center gap-1">
          <button className={button} aria-pressed={!erase} onClick={() => setErase(false)}>
            <Paintbrush size={14} />
            涂抹
          </button>
          <button className={button} aria-pressed={erase} onClick={() => setErase(true)}>
            <Eraser size={14} />
            擦除
          </button>
          <input
            type="range"
            aria-label="笔刷大小"
            className="mx-2 w-24 accent-primary"
            min={4}
            max={100}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
          <span className="w-10 text-xs tabular-nums text-ink-2">{size} px</span>
          <button
            className={button + " ml-auto"}
            disabled={!strokes.length}
            onClick={() => setStrokes(strokes.slice(0, -1))}
          >
            <Undo2 size={14} />
            撤销
          </button>
          <button
            className={button}
            onClick={() => {
              setStrokes([...strokes, "clear"]);
              setErase(false);
            }}
          >
            清空
          </button>
        </div>
        <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-well">
          <div className="relative min-w-0">
            <img
              src={image}
              alt="待修正的原图"
              className="block max-h-[53dvh] max-w-full"
              draggable={false}
            />
            <canvas
              ref={layer}
              aria-label="材质选区画布"
              className="absolute inset-0 size-full touch-none cursor-crosshair opacity-55"
              onPointerDown={(e) => {
                if (!ready || e.button !== 0 || !e.isPrimary) return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setHint(undefined);
                current.current = {
                  erase,
                  size:
                    (size * e.currentTarget.width) / e.currentTarget.getBoundingClientRect().width,
                  points: [],
                };
                paint(e);
              }}
              onPointerMove={(e) => {
                if (e.isPrimary) paint(e);
              }}
              onPointerLeave={() => {
                if (cursor.current) cursor.current.style.display = "none";
              }}
              onPointerCancel={() => {
                current.current = null;
                draw();
              }}
              onPointerUp={(e) => {
                if (!current.current || !e.isPrimary) return;
                paint(e);
                setStrokes([...strokes, current.current]);
                current.current = null;
              }}
            />
            <span
              ref={cursor}
              aria-hidden="true"
              className="pointer-events-none absolute hidden -translate-x-1/2 -translate-y-1/2 rounded-full border border-ink shadow-[0_0_0_1px_var(--al-surface)]"
              style={{ width: size, height: size }}
            />
          </div>
        </div>
        {hint && (
          <p role="status" className="mt-2 text-xs text-ink-2">
            {hint}
          </p>
        )}
        <div className="mt-4 flex items-center gap-2">
          {mask && (
            <button className={button} onClick={() => save()}>
              恢复自动识别
            </button>
          )}
          <DialogClose className={button + " ml-auto"}>取消</DialogClose>
          <button
            className="h-9 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground disabled:opacity-40"
            disabled={!ready}
            onClick={done}
          >
            使用此范围
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

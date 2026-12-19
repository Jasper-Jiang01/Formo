import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  parseRatioNumber,
  type CropRatioOption,
  type NormalizedCropRect,
} from "@core/assetTransforms.ts";

type DragMode = "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

interface AssetCropOverlayProps {
  rect: NormalizedCropRect;
  ratio: CropRatioOption;
  naturalSize?: [number, number];
  onChange: (next: NormalizedCropRect) => void;
}

const MIN_NORM = 0.1;

function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

export function AssetCropOverlay({
  rect,
  ratio,
  naturalSize,
  onChange,
}: AssetCropOverlayProps) {
  const stageRef = useRef<HTMLDivElement>(null);

  const startDrag = (mode: DragMode) => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const bounds = stageEl.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = { ...rect };
    const stageAspect = bounds.width / bounds.height;
    const lockedAspect =
      ratio === "free"
        ? null
        : parseRatioNumber(
            ratio,
            naturalSize?.[0] ?? bounds.width,
            naturalSize?.[1] ?? bounds.height,
          );
    // In normalized (0..1) coordinates: (w * bounds.width) / (h * bounds.height) = lockedAspect
    // => w / h = lockedAspect / stageAspect
    const normRatio = lockedAspect ? lockedAspect / stageAspect : null;

    const onPointerMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / bounds.width;
      const dy = (ev.clientY - startY) / bounds.height;

      if (mode === "move") {
        const nx = clamp(startRect.x + dx, 0, 1 - startRect.w);
        const ny = clamp(startRect.y + dy, 0, 1 - startRect.h);
        onChange({ ...startRect, x: nx, y: ny });
        return;
      }

      let left = startRect.x;
      let top = startRect.y;
      let right = startRect.x + startRect.w;
      let bottom = startRect.y + startRect.h;

      if (mode.includes("w")) left = clamp(startRect.x + dx, 0, right - MIN_NORM);
      if (mode.includes("e")) right = clamp(startRect.x + startRect.w + dx, left + MIN_NORM, 1);
      if (mode.includes("n")) top = clamp(startRect.y + dy, 0, bottom - MIN_NORM);
      if (mode.includes("s")) bottom = clamp(startRect.y + startRect.h + dy, top + MIN_NORM, 1);

      let nw = right - left;
      let nh = bottom - top;

      if (normRatio !== null) {
        const anchorRight = mode.includes("w");
        const anchorBottom = mode.includes("n");
        const verticalOnly = mode === "n" || mode === "s";
        if (verticalOnly) {
          nw = nh * normRatio;
          const cx = startRect.x + startRect.w / 2;
          left = clamp(cx - nw / 2, 0, Math.max(0, 1 - nw));
          if (left + nw > 1) {
            nw = 1 - left;
            nh = nw / normRatio;
            if (anchorBottom) top = bottom - nh;
            else bottom = top + nh;
          }
          right = left + nw;
        } else {
          nh = nw / normRatio;
          if (anchorBottom) {
            top = bottom - nh;
            if (top < 0) {
              top = 0;
              nh = bottom;
              nw = nh * normRatio;
              left = anchorRight ? right - nw : left;
            }
          } else {
            bottom = top + nh;
            if (bottom > 1) {
              bottom = 1;
              nh = 1 - top;
              nw = nh * normRatio;
              left = anchorRight ? right - nw : left;
            }
          }
          if (anchorRight) left = clamp(right - nw, 0, right - MIN_NORM);
          else right = clamp(left + nw, left + MIN_NORM, 1);
          nw = right - left;
          nh = nw / normRatio;
          if (anchorBottom) top = Math.max(0, bottom - nh);
          else bottom = Math.min(1, top + nh);
        }
      }

      onChange({
        x: clamp(left, 0, 1 - MIN_NORM),
        y: clamp(top, 0, 1 - MIN_NORM),
        w: clamp(right - left, MIN_NORM, 1 - clamp(left, 0, 1 - MIN_NORM)),
        h: clamp(bottom - top, MIN_NORM, 1 - clamp(top, 0, 1 - MIN_NORM)),
      });
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const pixelLabel =
    naturalSize && naturalSize[0] > 0 && naturalSize[1] > 0
      ? `${Math.round(rect.w * naturalSize[0])} × ${Math.round(rect.h * naturalSize[1])}`
      : null;

  return (
    <div
      ref={stageRef}
      onPointerDown={(e) => e.stopPropagation()}
      className="nodrag nopan absolute inset-0 z-20 select-none"
    >
      <div
        onPointerDown={startDrag("move")}
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.w * 100}%`,
          height: `${rect.h * 100}%`,
        }}
        className="absolute cursor-move border border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.52)]"
      >
        {/* Rule-of-thirds grid */}
        <div className="pointer-events-none grid h-full w-full grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="border border-white/20" />
          ))}
        </div>

        {/* Live pixel dimensions badge */}
        {pixelLabel && (
          <div className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white/90 backdrop-blur-sm">
            {pixelLabel}
          </div>
        )}

        {/* 4 Edge Handles */}
        <div
          onPointerDown={startDrag("n")}
          className="absolute -top-1.5 left-3 right-3 h-3 cursor-ns-resize"
        />
        <div
          onPointerDown={startDrag("s")}
          className="absolute -bottom-1.5 left-3 right-3 h-3 cursor-ns-resize"
        />
        <div
          onPointerDown={startDrag("w")}
          className="absolute top-3 bottom-3 -left-1.5 w-3 cursor-ew-resize"
        />
        <div
          onPointerDown={startDrag("e")}
          className="absolute top-3 bottom-3 -right-1.5 w-3 cursor-ew-resize"
        />

        {/* 4 Corner Handles (L-brackets) */}
        <div
          onPointerDown={startDrag("nw")}
          className="absolute -top-1.5 -left-1.5 h-4 w-4 cursor-nwse-resize border-t-2 border-l-2 border-white"
        />
        <div
          onPointerDown={startDrag("ne")}
          className="absolute -top-1.5 -right-1.5 h-4 w-4 cursor-nesw-resize border-t-2 border-r-2 border-white"
        />
        <div
          onPointerDown={startDrag("sw")}
          className="absolute -bottom-1.5 -left-1.5 h-4 w-4 cursor-nesw-resize border-b-2 border-l-2 border-white"
        />
        <div
          onPointerDown={startDrag("se")}
          className="absolute -bottom-1.5 -right-1.5 h-4 w-4 cursor-nwse-resize border-b-2 border-r-2 border-white"
        />
      </div>
    </div>
  );
}

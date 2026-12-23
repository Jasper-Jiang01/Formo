import { Columns2 } from "lucide-react";
import { useCallback, useRef } from "react";
import type { ArtworkSpec } from "@core/posterSvg.ts";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";

interface MixCompareOverlayProps {
  beforeArt: ArtworkSpec;
  afterArt: ArtworkSpec;
  beforeLabel?: string;
  afterLabel?: string;
  split: number;
  onSplitChange: (next: number) => void;
}

export function MixCompareOverlay({
  beforeArt,
  afterArt,
  beforeLabel = "原底图",
  afterLabel = "混搭新稿",
  split,
  onSplitChange,
}: MixCompareOverlayProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
      onSplitChange(Math.round(pct * 10) / 10);
    },
    [onSplitChange],
  );

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label="原底图与混搭新稿对比滑块"
      aria-valuemin={4}
      aria-valuemax={96}
      aria-valuenow={Math.round(split)}
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        e.stopPropagation();
        updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return;
        e.stopPropagation();
        draggingRef.current = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          e.stopPropagation();
          onSplitChange(Math.max(4, split - 5));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          onSplitChange(Math.min(96, split + 5));
        }
      }}
      className="nodrag nopan relative cursor-ew-resize select-none overflow-hidden rounded-[18px] bg-node-dock outline-none focus-visible:ring-2 focus-visible:ring-node-accent"
    >
      {/* After layer (full width) */}
      <PosterPreview art={afterArt} />

      {/* Before layer (clipped from right) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      >
        <PosterPreview art={beforeArt} />
      </div>

      {/* Labels */}
      <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
        {afterLabel}
      </span>

      {/* Divider line + grip */}
      <div
        aria-hidden="true"
        style={{ left: `${split}%` }}
        className="pointer-events-none absolute inset-y-0 -translate-x-1/2"
      >
        <div className="h-full w-[1.5px] bg-white/85 shadow-[0_0_8px_rgba(0,0,0,0.45)]" />
        <div className="absolute top-1/2 left-1/2 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/65 text-white shadow-lg backdrop-blur-md">
          <Columns2 className="size-3.5" />
        </div>
      </div>
    </div>
  );
}

import { memo, useEffect, useRef } from "react";
import type { MaterialId } from "@core/material.ts";
import { materialSample } from "@core/materialPixels.ts";

export const MaterialSample = memo(function MaterialSample({
  preset,
  ring = false,
  className,
}: {
  preset: MaterialId;
  ring?: boolean;
  className: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = ring ? 320 : 94;
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) ctx.putImageData(new ImageData(materialSample(preset, size, ring), size, size), 0, 0);
  }, [preset, size, ring]);
  return (
    <canvas aria-hidden="true" className={className} width={size} height={size} ref={canvas} />
  );
});

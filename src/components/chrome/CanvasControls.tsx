import { useMemo } from "react";
import type { CanvasNode } from "@core/types.ts";
import { useReactFlow } from "@xyflow/react";
import { Minus, Moon, Plus, Sun } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface BottomDockProps {
  onFit: () => void;
}

function JadeFlowerIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-3.5 w-3.5 text-jade">
      <circle cx="8" cy="4.2" r="2.2" fill="currentColor" />
      <circle cx="11.8" cy="8" r="2.2" fill="currentColor" opacity="0.82" />
      <circle cx="8" cy="11.8" r="2.2" fill="currentColor" />
      <circle cx="4.2" cy="8" r="2.2" fill="currentColor" opacity="0.82" />
    </svg>
  );
}

function CanvasMinimap({
  nodes,
  selectedIds,
  pan,
  scale,
  onFit,
}: {
  nodes: CanvasNode[];
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  onFit: () => void;
}) {
  const mapW = 164;
  const mapH = 92;
  const pad = 120;

  const { markers, minX, minY, offsetX, offsetY, ratio } = useMemo(() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const node of nodes) {
      minX = Math.min(minX, node.x - pad);
      minY = Math.min(minY, node.y - pad);
      maxX = Math.max(maxX, node.x + node.width + pad);
      maxY = Math.max(maxY, node.y + 240 + pad);
    }
    if (!nodes.length) {
      minX = minY = 0;
      maxX = 1200;
      maxY = 800;
    }
    const worldW = Math.max(400, maxX - minX);
    const worldH = Math.max(300, maxY - minY);
    const ratio = Math.min((mapW - 12) / worldW, (mapH - 12) / worldH);
    const offsetX = (mapW - worldW * ratio) / 2;
    const offsetY = (mapH - worldH * ratio) / 2;

    const toMapX = (wx: number) => offsetX + (wx - minX) * ratio;
    const toMapY = (wy: number) => offsetY + (wy - minY) * ratio;

    const selectedSet = new Set(selectedIds);
    const markers = nodes.map((n) => {
      const x = toMapX(n.x);
      const y = toMapY(n.y);
      const w = Math.max(8, n.width * ratio);
      const h = Math.max(6, (n.kind === "generate" || n.kind === "edit" ? 240 : 160) * ratio);
      const isSel = selectedSet.has(n.id);
      return (
        <rect
          key={n.id}
          x={x}
          y={y}
          width={w}
          height={h}
          rx={2.5}
          fill={
            isSel
              ? "color-mix(in srgb, var(--al-accent-bright) 25%, transparent)"
              : "var(--al-minimap-node)"
          }
          stroke={isSel ? "var(--al-accent-bright)" : "var(--al-minimap-node-stroke)"}
          strokeWidth={isSel ? 1.2 : 0.75}
        />
      );
    });
    return { markers, minX, minY, offsetX, offsetY, ratio };
  }, [nodes, selectedIds]);

  const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
  const vh = typeof window !== "undefined" ? window.innerHeight : 900;
  const viewX = offsetX + (-pan[0] / scale - minX) * ratio;
  const viewY = offsetY + (-pan[1] / scale - minY) * ratio;
  const viewW = (vw / scale) * ratio;
  const viewH = (vh / scale) * ratio;

  return (
    <Tooltip label="点击适应画布全景 (F)" side="top">
      <button
        type="button"
        onClick={onFit}
        aria-label="画布小地图，点击适应视野"
        className="altera-glass hidden h-[94px] w-[166px] overflow-hidden rounded-2xl border border-line p-0 transition hover:border-line-strong lg:block"
      >
        <svg viewBox={`0 0 ${mapW} ${mapH}`} className="h-full w-full">
          {markers}
          <rect
            x={viewX}
            y={viewY}
            width={Math.max(12, viewW)}
            height={Math.max(10, viewH)}
            rx={3}
            fill="var(--al-fill-hover)"
            stroke="var(--al-minimap-view)"
            strokeWidth={0.9}
          />
        </svg>
      </button>
    </Tooltip>
  );
}

export function CanvasControls({ onFit }: BottomDockProps) {
  const { zoomIn, zoomOut } = useReactFlow();
  const scale = useCanvasStore((s) => s.scale);
  const pan = useCanvasStore((s) => s.pan);
  const theme = useCanvasStore((s) => s.theme);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const mode = useCanvasStore((s) => s.serviceMode);
  const available = useCanvasStore((s) => s.service?.usage.available);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const nodes = useCanvasStore((s) => s.nodes);
  const selectedIds = useCanvasStore((s) => s.selectedIds);

  return (
    <>
      {/* FLORA-style Bottom-Left: Live Minimap + Theme Toggle + Status Pill */}
      <div className="fixed bottom-2.5 left-2.5 z-20 flex items-end gap-1.5">
        <CanvasMinimap
          nodes={nodes}
          selectedIds={selectedIds}
          pan={pan}
          scale={scale}
          onFit={onFit}
        />

        <Tooltip label={theme === "dark" ? "切换浅色模式" : "切换暗色模式"} side="top">
          <button
            onClick={toggleTheme}
            aria-label="切换主题"
            className="altera-glass grid h-9 w-9 place-items-center rounded-2xl border border-line text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </Tooltip>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="altera-floating-panel hidden h-9 items-center gap-2 rounded-2xl border border-line px-3 text-xs transition hover:border-line-strong sm:inline-flex"
        >
          <JadeFlowerIcon />
          <span className="font-medium text-ink-2 tabular-nums">{nodes.length} 节点</span>
          <span className="h-3 w-px bg-line" />
          <span className="font-medium text-jade">
            {aiConfig.enabled
              ? mode === "smart"
                ? "余 " + (available ?? 0) + " 点"
                : "开发者"
              : "本机处理"}
          </span>
        </button>
      </div>

      {/* Bottom Right: FLORA-style Compact Zoom Pill */}
      <div className="altera-glass fixed right-2.5 bottom-2.5 z-20 flex h-9 items-center gap-0.5 rounded-2xl border border-line px-1">
        <button
          onClick={() => void zoomOut({ duration: 180 })}
          aria-label="缩小"
          className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onFit}
          title="点击适应画布视野 (F)"
          aria-label={`当前缩放 ${Math.round(scale * 100)}%，点击适应画布视野`}
          className="h-7 rounded-xl px-2 text-xs font-medium tabular-nums text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={() => void zoomIn({ duration: 180 })}
          aria-label="放大"
          className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );
}

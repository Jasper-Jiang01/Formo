import { m } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { CanvasNode } from "@core/types.ts";
import { computeAutoLayout } from "@core/canvasAlignment.ts";
import { useReactFlow, useViewport } from "@xyflow/react";
import { LayoutGrid, Maximize2, Minus, Plus } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { AssistantFab } from "./AssistantFab.tsx";

interface BottomDockProps {
  starting: boolean;
  onFit: () => void;
  revealed?: boolean;
  assistantOpen?: boolean;
  assistantDocked?: boolean;
  assistantRunning?: boolean;
  onToggleAssistant?: () => void;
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

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1440,
    h: typeof window !== "undefined" ? window.innerHeight : 900,
  }));
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const vw = viewport.w;
  const vh = viewport.h;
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
        className="altera-glass hidden h-[94px] w-[166px] overflow-hidden rounded-[20px] border border-node-border/80 p-0 transition hover:border-node-border-hover lg:block"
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

function StartZoom({ onFit }: { onFit: () => void }) {
  const { zoom } = useViewport();
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 230;
  return (
    <div className="start-zoom" role="group" aria-label="画布缩放">
      <button type="button" onClick={onFit} aria-label="适应视野" title="适应视野 F">
        <Maximize2 size={18} />
      </button>
      <button type="button" onClick={() => void zoomOut({ duration })} aria-label="缩小">
        <Minus size={18} />
      </button>
      <button type="button" onClick={() => void zoomTo(1, { duration })} title="重置缩放">
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" onClick={() => void zoomIn({ duration })} aria-label="放大">
        <Plus size={18} />
      </button>
    </div>
  );
}

export function CanvasControls({
  starting,
  onFit,
  revealed = true,
  assistantOpen = false,
  assistantDocked = false,
  assistantRunning = false,
  onToggleAssistant,
}: BottomDockProps) {
  const { zoomIn, zoomOut, getNodes, getInternalNode } = useReactFlow();
  const scale = useCanvasStore((s) => s.scale);
  const pan = useCanvasStore((s) => s.pan);
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const drawerOpen = useCanvasStore((s) => s.drawerOpen);
  const pushUndoSnapshot = useCanvasStore((s) => s.pushUndoSnapshot);
  const moveNodesBatch = useCanvasStore((s) => s.moveNodesBatch);
  const showToast = useCanvasStore((s) => s.showToast);

  const handleAutoTidy = () => {
    if (!nodes.length) return;
    const measured = new Map<number, { width: number; height: number }>();
    // 1. Read live ResizeObserver dimensions from React Flow internal nodeLookup
    for (const n of nodes) {
      if (n.groupId != null) continue;
      const internal = getInternalNode(String(n.id));
      let w = internal?.measured?.width ?? 0;
      let h = internal?.measured?.height ?? 0;
      // 2. Fallback to mounted DOM card offsetWidth/offsetHeight (unscaled flow pixels)
      if ((!w || !h) && typeof document !== "undefined") {
        const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${n.id}"]`);
        if (el) {
          w = Math.max(w, el.offsetWidth);
          h = Math.max(h, el.offsetHeight);
        }
      }
      if (w > 40 && h > 40) {
        measured.set(n.id, { width: w, height: h });
      }
    }
    // 3. Also accept any explicit measured sizes present on controlled rfNodes
    for (const rn of getNodes()) {
      const id = Number(rn.id);
      if (!Number.isNaN(id) && !measured.has(id) && rn.measured?.width && rn.measured?.height) {
        measured.set(id, { width: rn.measured.width, height: rn.measured.height });
      }
    }
    const updates = computeAutoLayout(nodes, edges, measured);
    if (!updates.length) return;
    pushUndoSnapshot();
    moveNodesBatch(updates);
    showToast("已自动整齐排列画布节点（⌘Z 可撤销）");
    requestAnimationFrame(() => onFit());
  };

  return (
    <>
      {!starting && !drawerOpen && (
        <m.div
          initial={{ y: 72, opacity: 0 }}
          animate={revealed ? { y: 0, opacity: 1 } : { y: 72, opacity: 0 }}
          transition={{ duration: 0.52, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-2.5 left-2.5 lg:left-7 lg:bottom-7 z-20 flex items-end gap-1.5"
        >
          <CanvasMinimap
            nodes={nodes}
            selectedIds={selectedIds}
            pan={pan}
            scale={scale}
            onFit={onFit}
          />
        </m.div>
      )}

      {/* Bottom Right: Auto-Tidy + FLORA-style Compact Zoom Pill + AI Assistant Toggle */}
      <m.div
        initial={{ y: 72, opacity: 0 }}
        animate={revealed ? { y: 0, opacity: 1 } : { y: 72, opacity: 0 }}
        transition={{ duration: 0.52, delay: 0.13, ease: [0.22, 1, 0.36, 1] }}
        className={`fixed z-20 pointer-events-none [&>*]:pointer-events-auto md:data-[docked=true]:right-[408px] flex items-center gap-2 transition-[right] duration-200 ${
          starting ? "start-controls" : "bottom-2.5 lg:bottom-7 right-2.5 lg:right-7"
        }`}
        data-docked={assistantOpen && assistantDocked || undefined}
      >
        {starting ? <StartZoom onFit={onFit} /> : (
          <>
            <Tooltip label="一键整理对齐所有节点 (⌘Z 可撤销)" side="top">
              <button
                type="button"
                onClick={handleAutoTidy}
                aria-label="整理对齐画布节点"
                className="altera-glass inline-flex h-10 items-center gap-1.5 rounded-[18px] border border-node-border/80 px-3.5 text-xs font-medium text-ink-2 transition hover:border-node-border-hover hover:text-ink lg:h-11"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">整理对齐</span>
              </button>
            </Tooltip>

            <div className="altera-glass flex h-10 items-center gap-0.5 rounded-[18px] border border-node-border/80 px-1.5 lg:h-11">
              <button
                onClick={() => void zoomOut({ duration: 180 })}
                aria-label="缩小"
                className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onFit}
                title="点击适应画布视野 (F)"
                aria-label={`当前缩放 ${Math.round(scale * 100)}%，点击适应画布视野`}
                className="h-7 rounded-full px-2 font-mono text-xs font-medium tabular-nums text-ink transition hover:bg-fill-hover"
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                onClick={() => void zoomIn({ duration: 180 })}
                aria-label="放大"
                className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
        {onToggleAssistant && (
          <AssistantFab
            open={assistantOpen}
            running={assistantRunning}
            onToggle={onToggleAssistant}
          />
        )}
      </m.div>
    </>
  );
}

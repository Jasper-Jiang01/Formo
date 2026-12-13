import * as ContextMenu from "@radix-ui/react-context-menu";
import { useRef, type MouseEvent, type PointerEvent, type WheelEvent } from "react";
import { AUX_KINDS, CORE_KINDS, NODE_META } from "@core/graph.ts";
import type { CanvasNode } from "@core/types.ts";
import { WireLayer } from "@/canvas/WireLayer.tsx";
import { NodeShell } from "@/components/nodes/NodeShell.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

export function CanvasViewport() {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const pan = useCanvasStore((s) => s.pan);
  const scale = useCanvasStore((s) => s.scale);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setPan = useCanvasStore((s) => s.setPan);
  const zoomBy = useCanvasStore((s) => s.zoomBy);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const moveNode = useCanvasStore((s) => s.moveNode);
  const addNode = useCanvasStore((s) => s.addNode);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);

  const dragRef = useRef<{
    type: "pan" | "node";
    nodeId?: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const handleCanvasPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    selectNode(null);
    toggleDrawer(false);
    dragRef.current = {
      type: "pan",
      startX: e.clientX,
      startY: e.clientY,
      originX: pan[0],
      originY: pan[1],
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodeStartDrag = (node: CanvasNode, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || toolMode === "pan") return;
    e.stopPropagation();
    selectNode(node.id, e.shiftKey);
    dragRef.current = {
      type: "node",
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      originX: node.x,
      originY: node.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.type === "pan") {
      setPan([drag.originX + (e.clientX - drag.startX), drag.originY + (e.clientY - drag.startY)]);
    } else if (drag.type === "node" && drag.nodeId !== undefined) {
      moveNode(
        drag.nodeId,
        Math.round(drag.originX + (e.clientX - drag.startX) / scale),
        Math.round(drag.originY + (e.clientY - drag.startY) / scale),
      );
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0014));
  };

  const handleCanvasDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-node-card]")) return;
    const worldX = Math.round((e.clientX - pan[0]) / scale);
    const worldY = Math.round((e.clientY - pan[1]) / scale);
    addNode("asset", worldX - 120, worldY - 80);
  };

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <main
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          onDoubleClick={handleCanvasDoubleClick}
          style={{ backgroundPosition: `${pan[0]}px ${pan[1]}px` }}
          className={`altera-grid fixed inset-0 overflow-hidden select-none ${
            toolMode === "pan" ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <div
            style={{
              transform: `translate(${pan[0]}px, ${pan[1]}px) scale(${scale})`,
              transformOrigin: "0 0",
            }}
            className="absolute will-change-transform"
          >
            <WireLayer nodes={nodes} edges={edges} selectedIds={selectedIds} />
            {nodes.map((node) => (
              <NodeShell
                key={node.id}
                node={node}
                selected={selectedIds.includes(node.id)}
                onStartDrag={handleNodeStartDrag}
              />
            ))}
          </div>
        </main>
      </ContextMenu.Trigger>

      <ContextMenu.Portal>
        <ContextMenu.Content className="altera-glass z-50 min-w-[188px] rounded-xl border border-line-strong p-1.5 text-xs text-ink">
          <ContextMenu.Label className="px-2 py-1 text-[10.5px] font-semibold text-muted">
            核心节点
          </ContextMenu.Label>
          {CORE_KINDS.map((k) => (
            <ContextMenu.Item
              key={k}
              onSelect={() => addNode(k)}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition hover:bg-accent/18 hover:text-ink"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: NODE_META[k].color }}
              />
              {NODE_META[k].label}
            </ContextMenu.Item>
          ))}
          <ContextMenu.Separator className="my-1 h-px bg-line" />
          <ContextMenu.Label className="px-2 py-1 text-[10.5px] font-semibold text-muted">
            辅助节点
          </ContextMenu.Label>
          {AUX_KINDS.map((k) => (
            <ContextMenu.Item
              key={k}
              onSelect={() => addNode(k)}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition hover:bg-accent/18 hover:text-ink"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: NODE_META[k].color }}
              />
              {NODE_META[k].label}
            </ContextMenu.Item>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

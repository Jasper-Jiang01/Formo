import * as ContextMenu from "@radix-ui/react-context-menu";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  type Connection,
  type EdgeTypes,
  type FinalConnectionState,
  type IsValidConnection,
  type OnConnectStartParams,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
} from "@xyflow/react";
import { useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import { AUX_KINDS, compatibleDownstream, connection, CORE_KINDS, NODE_META } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";
import { AlteraEdge, type AlteraFlowEdge } from "@/canvas/AlteraEdge.tsx";
import { NODE_TYPES } from "@/nodes/registry.ts";
import type { AlteraFlowNode } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const EDGE_TYPES: EdgeTypes = {
  altera: AlteraEdge,
};

export function CanvasViewport() {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setSelectedIds = useCanvasStore((s) => s.setSelectedIds);
  const moveNodesBatch = useCanvasStore((s) => s.moveNodesBatch);
  const pushUndoSnapshot = useCanvasStore((s) => s.pushUndoSnapshot);
  const connectNodes = useCanvasStore((s) => s.connectNodes);
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const addNode = useCanvasStore((s) => s.addNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const setViewportState = useCanvasStore((s) => s.setViewportState);

  const { screenToFlowPosition } = useReactFlow();
  const contextPosRef = useRef<{ x: number; y: number } | null>(null);
  const connectingFromRef = useRef<number | null>(null);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(() => new Set());
  const [dropMenu, setDropMenu] = useState<{
    fromId: number;
    fromKind: Kind;
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
    options: Kind[];
  } | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Dragging one card must not replace every other card's React Flow data.
  const nodeCache = useMemo(() => new WeakMap<(typeof nodes)[number], AlteraFlowNode>(), []);
  const rfNodes = useMemo<AlteraFlowNode[]>(
    () =>
      nodes.map((n) => {
        const cached = nodeCache.get(n);
        const selected = selectedSet.has(n.id);
        if (cached && cached.selected === selected) return cached;
        const item: AlteraFlowNode = {
          id: String(n.id),
          type: n.kind,
          position: { x: n.x, y: n.y },
          selected,
          data: cached?.data ?? { node: n },
        };
        nodeCache.set(n, item);
        return item;
      }),
    [nodes, selectedSet, nodeCache],
  );

  const rfEdges = useMemo<AlteraFlowEdge[]>(
    () =>
      edges.map((e) => {
        const fromNode = nodeById.get(e.from);
        const toNode = nodeById.get(e.to);
        const paused = Boolean(fromNode?.disabled || toNode?.disabled);
        const active = !paused && (selectedSet.has(e.from) || selectedSet.has(e.to));
        const id = `${e.from}->${e.to}`;
        return {
          id,
          source: String(e.from),
          target: String(e.to),
          type: "altera",
          selected: selectedEdgeIds.has(id),
          data: { from: e.from, to: e.to, paused, active },
        };
      }),
    [edges, nodeById, selectedSet, selectedEdgeIds],
  );

  const handleNodesChange = useCallback<OnNodesChange<AlteraFlowNode>>(
    (changes) => {
      const posUpdates: Array<{ id: number; x: number; y: number }> = [];
      for (const ch of changes.getByType("position")) {
        if (ch.position) {
          posUpdates.push({
            id: Number(ch.id),
            x: ch.position.x,
            y: ch.position.y,
          });
        }
      }
      if (posUpdates.length) {
        moveNodesBatch(posUpdates);
      }

      const selectChanges = changes.getByType("select");
      if (selectChanges.length) {
        const next = new Set(useCanvasStore.getState().selectedIds);
        for (const ch of selectChanges) {
          const id = Number(ch.id);
          if (Number.isNaN(id)) continue;
          if (ch.selected) next.add(id);
          else next.delete(id);
        }
        setSelectedIds(Array.from(next));
      }
    },
    [moveNodesBatch, setSelectedIds],
  );

  const handleEdgesChange = useCallback<OnEdgesChange<AlteraFlowEdge>>(
    (changes) => {
      for (const ch of changes.getByType("remove")) {
        const [fromStr, toStr] = ch.id.split("->");
        const from = Number(fromStr);
        const to = Number(toStr);
        if (!Number.isNaN(from) && !Number.isNaN(to)) {
          removeEdge(from, to);
        }
      }

      const selectChanges = changes.getByType("select");
      if (selectChanges.length) {
        setSelectedEdgeIds((prev) => {
          const next = new Set(prev);
          for (const ch of selectChanges) {
            if (ch.selected) next.add(ch.id);
            else next.delete(ch.id);
          }
          return next;
        });
      }
    },
    [removeEdge],
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      connectingFromRef.current = null;
      setDropMenu(null);
      if (!conn.source || !conn.target) return;
      connectNodes(Number(conn.source), Number(conn.target));
    },
    [connectNodes],
  );

  const handleConnectStart = useCallback(
    (_event: globalThis.MouseEvent | TouchEvent, params: OnConnectStartParams) => {
      if (params.handleType === "source" && params.nodeId) {
        connectingFromRef.current = Number(params.nodeId);
      } else {
        connectingFromRef.current = null;
      }
      setDropMenu(null);
    },
    [],
  );

  const handleConnectEnd = useCallback(
    (event: globalThis.MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      const fromId = connectingFromRef.current;
      connectingFromRef.current = null;
      if (connectionState.isValid || fromId === null) return;
      const fromNode = useCanvasStore.getState().nodes.find((n) => n.id === fromId);
      if (!fromNode) return;
      const options = compatibleDownstream(fromNode.kind);
      if (!options.length) return;

      const clientX =
        "changedTouches" in event && event.changedTouches[0]
          ? event.changedTouches[0].clientX
          : (event as globalThis.MouseEvent).clientX;
      const clientY =
        "changedTouches" in event && event.changedTouches[0]
          ? event.changedTouches[0].clientY
          : (event as globalThis.MouseEvent).clientY;
      const flowPos = screenToFlowPosition({ x: clientX, y: clientY });
      setDropMenu({
        fromId,
        fromKind: fromNode.kind,
        screenX: Math.min(window.innerWidth - 220, Math.max(16, clientX)),
        screenY: Math.min(window.innerHeight - 240, Math.max(16, clientY)),
        flowX: Math.round(flowPos.x),
        flowY: Math.round(flowPos.y - 40),
        options,
      });
    },
    [screenToFlowPosition],
  );

  const isValidConnection = useCallback<IsValidConnection<AlteraFlowEdge>>(
    (conn) => {
      if (!conn.source || !conn.target) return false;
      const result = connection(nodes, edges, Number(conn.source), Number(conn.target));
      return !("error" in result && result.error);
    },
    [nodes, edges],
  );

  const handleMove = useCallback(
    (_event: unknown, viewport: Viewport) => {
      setViewportState([viewport.x, viewport.y], viewport.zoom);
    },
    [setViewportState],
  );

  const handlePaneClick = useCallback(() => {
    toggleDrawer(false);
    setDropMenu(null);
  }, [toggleDrawer]);

  const handleContextMenu = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      contextPosRef.current = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    },
    [screenToFlowPosition],
  );

  const handleAddAtContext = useCallback(
    (kind: Kind) => {
      const pos = contextPosRef.current;
      if (pos) {
        addNode(kind, Math.round(pos.x - 120), Math.round(pos.y - 60));
      } else {
        addNode(kind);
      }
    },
    [addNode],
  );

  const handleDoubleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (
        (e.target as HTMLElement).closest("[data-node-card], .react-flow__node, .react-flow__edge")
      ) {
        return;
      }
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNode("asset", Math.round(pos.x - 130), Math.round(pos.y - 80));
    },
    [addNode, screenToFlowPosition],
  );

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <main
          onContextMenu={handleContextMenu}
          onDoubleClick={handleDoubleClick}
          className={`fixed inset-0 overflow-hidden select-none ${
            toolMode === "pan" ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onNodeDragStart={pushUndoSnapshot}
            onConnect={handleConnect}
            onConnectStart={handleConnectStart}
            onConnectEnd={handleConnectEnd}
            isValidConnection={isValidConnection}
            onMove={handleMove}
            onPaneClick={handlePaneClick}
            fitView
            fitViewOptions={{ padding: 0.16, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={2.2}
            panOnScroll
            panOnDrag={toolMode === "pan" ? true : [1, 2]}
            selectionOnDrag={toolMode === "select"}
            selectionMode={SelectionMode.Partial}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            onlyRenderVisibleElements
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={24}
              size={1.25}
              color="var(--al-dot)"
            />
          </ReactFlow>

          {/* FLORA-style Drag-Wire-to-Empty-Space Quick Create Menu */}
          {dropMenu && (
            <div
              style={{ left: dropMenu.screenX, top: dropMenu.screenY }}
              className="altera-glass fixed z-50 min-w-[200px] rounded-2xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2.5 py-1 text-[10.5px] font-medium text-muted">
                从「{NODE_META[dropMenu.fromKind].label}」延展下游
              </div>
              {dropMenu.options.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    addNodeConnected(dropMenu.fromId, k, dropMenu.flowX, dropMenu.flowY);
                    setDropMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-accent/18 hover:text-ink"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: NODE_META[k].color }}
                  />
                  <span className="font-medium">{NODE_META[k].label}</span>
                  <span className="ml-auto truncate text-[10.5px] text-muted">
                    {k === "generate" && dropMenu.fromKind === "generate" ? "子分支" : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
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
              onSelect={() => handleAddAtContext(k)}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition hover:bg-accent/18 hover:text-ink"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: NODE_META[k].color }} />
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
              onSelect={() => handleAddAtContext(k)}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition hover:bg-accent/18 hover:text-ink"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: NODE_META[k].color }} />
              {NODE_META[k].label}
            </ContextMenu.Item>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

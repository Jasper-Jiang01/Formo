import * as ContextMenu from "@radix-ui/react-context-menu";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  useReactFlowStoreApi,
  type Connection,
  type EdgeTypes,
  type FinalConnectionState,
  type IsValidConnection,
  type OnConnectStartParams,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
} from "@xyflow/react";
import {
  Blend,
  ChevronRight,
  Ellipsis,
  Box,
  Orbit,
  Dices,
  Dna,
  Folder,
  Frame,
  Image,
  Images,
  Layers,
  LayoutGrid,
  Palette,
  Sparkles,
  SquarePen,
  Type,
  X,
} from "lucide-react";
import { useEffect, useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import { useDesktopCanvas } from "./useDesktopCanvas.ts";
import { ADD_GROUPS, DESKTOP_ADD_GROUPS, DESKTOP_TOOLS, entryCopy, type AddEntry, compatibleDownstream, connection, inputs, NODE_META } from "@core/graph.ts";
import {
  collapsedSectionMemberIds,
  computeCanvasGroupBounds,
  expandGroupNodeIds,
} from "@core/canvasGroups.ts";
import {
  computeSmartSnap,
  DEFAULT_GRID_SIZE,
  type NodeBox,
} from "@core/canvasAlignment.ts";
import { computeSafeFitViewport, estimatedHeight, isNodeOutsideViewport } from "@/store/graphHelpers.ts";
import { indexNodes } from "@/store/graphIndex.ts";
import { contentNodes } from "@/store/positions.ts";
import type { Kind } from "@core/types.ts";
import { AlteraEdge, type AlteraFlowEdge } from "@/canvas/AlteraEdge.tsx";
import { AlteraConnectionLine } from "@/canvas/AlteraConnectionLine.tsx";
import { evaluateConnectionConflict } from "@core/connectionConflict.ts";
import { NODE_TYPES } from "@/nodes/registry.ts";
import type { AlteraFlowNode, AnyCanvasFlowNode } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { creativeBounds } from "@/store/creativeRuntime.ts";

const EDGE_TYPES: EdgeTypes = {
  altera: AlteraEdge,
};

const QUICK_ADD_ICON: Record<AddEntry, typeof Image> = {
  inspiration: Sparkles,
  asset: Image,
  model3d: Box,
  mutation: Dices,
  material: Orbit,
  brief: Type,
  style: Images,
  generate: Sparkles,
  palette: Palette,
  mix: Blend,
  dna: Dna,
  edit: SquarePen,
  mockup: Frame,
  layout: LayoutGrid,
  export: Layers,
};

const CONTEXT_NODE_ICON: Partial<Record<AddEntry, string>> = {
  asset: "/node-icons/reference.png",
  brief: "/node-icons/brief.png",
  style: "/node-icons/moodboard.png",
  generate: "/node-icons/explore.png",
  palette: "/node-icons/palette.png",
  mix: "/node-icons/mix.png",
  edit: "/node-icons/edit.png",
};

export function CanvasViewport({ starting = false, children }: React.PropsWithChildren<{ starting?: boolean }>) {
  const desktop = useDesktopCanvas();
  const startMode = desktop && starting ? "desktop" : starting;
  const addGroups = desktop ? DESKTOP_ADD_GROUPS : ADD_GROUPS;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const groups = useCanvasStore((s) => s.groups);
  const selectedGroupId = useCanvasStore((s) => s.selectedGroupId);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const pan = useCanvasStore((s) => s.selectedIds.length >= 2 ? s.pan : null);
  const scale = useCanvasStore((s) => s.selectedIds.length >= 2 ? s.scale : null);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setSelectedIds = useCanvasStore((s) => s.setSelectedIds);
  const selectGroup = useCanvasStore((s) => s.selectGroup);
  const createCanvasGroup = useCanvasStore((s) => s.createCanvasGroup);
  const moveCanvasGroup = useCanvasStore((s) => s.moveCanvasGroup);
  const moveNodesBatch = useCanvasStore((s) => s.moveNodesBatch);
  const pushUndoSnapshot = useCanvasStore((s) => s.pushUndoSnapshot);
  const connectNodes = useCanvasStore((s) => s.connectNodes);
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const addNode = useCanvasStore((s) => s.addNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const createMoodboardFromAssets = useCanvasStore((s) => s.createMoodboardFromAssets);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const setViewportState = useCanvasStore((s) => s.setViewportState);
  const lastAddedNode = useCanvasStore((s) => s.lastAddedNode);
  const setHoveredEdge = useCanvasStore((s) => s.setHoveredEdge);
  const clearHoveredEdge = useCanvasStore((s) => s.clearHoveredEdge);

  const { screenToFlowPosition, flowToScreenPosition, getNodes, getInternalNode, getViewport, setCenter, setViewport } =
    useReactFlow();
  const [highlightedNodeId, setHighlightedNodeId] = useState<number | null>(null);

  useEffect(() => {
    if (!lastAddedNode) return;
    const node = useCanvasStore.getState().nodes.find((n) => n.id === lastAddedNode.id);
    if (!node) return;
    setHighlightedNodeId(node.id);
    const clearTimer = window.setTimeout(() => {
      setHighlightedNodeId((cur) => (cur === node.id ? null : cur));
    }, 1500);
    const vp = getViewport();
    if (typeof window !== "undefined") {
      const internalNode = getInternalNode(String(node.id));
      const rfNode = getNodes().find((n) => n.id === String(node.id));
      const w = internalNode?.measured?.width || rfNode?.measured?.width || node.width;
      const h = internalNode?.measured?.height || rfNode?.measured?.height || estimatedHeight(node);
      const sx1 = node.x * vp.zoom + vp.x;
      const sy1 = node.y * vp.zoom + vp.y;
      const sx2 = (node.x + w) * vp.zoom + vp.x;
      const sy2 = (node.y + h) * vp.zoom + vp.y;
      const marginX = 72;
      const marginTop = 72;
      const marginBottom = 112;
      const clipped =
        isNodeOutsideViewport(node, [vp.x, vp.y], vp.zoom, window.innerWidth, window.innerHeight) ||
        sx1 < marginX ||
        sx2 > window.innerWidth - marginX ||
        sy1 < marginTop ||
        sy2 > window.innerHeight - marginBottom;
      if (lastAddedNode.workflow && desktop) {
        // Frame the newly built workflow, including upload slots and intermediate cards.
        const graph = useCanvasStore.getState();
        const ids = new Set([node.id]);
        for (const id of ids) {
          for (const edge of graph.edges) {
            if (edge.to === id) ids.add(edge.from);
            if (edge.from === id && edge.workflowStep) ids.add(edge.to);
          }
        }
        const members = graph.nodes.filter(n => ids.has(n.id));
        const viewport = computeSafeFitViewport(
          members, window.innerWidth - (lastAddedNode.assistant ? 440 : 0), window.innerHeight,
        );
        if (viewport) void setViewport(viewport, { duration: 260 });
      } else if (lastAddedNode.assistant) {
        const bounds = creativeBounds(node, window.innerWidth, window.innerHeight);
        void setCenter(node.x + bounds.x, node.y + bounds.y, { zoom: bounds.zoom, duration: 260 });
      } else if (clipped) {
        const cx = node.x + w / 2;
        const cy = node.y + h / 2;
        void setCenter(cx, cy, { zoom: vp.zoom, duration: 300 });
      }
    }
    return () => window.clearTimeout(clearTimer);
  }, [lastAddedNode, getNodes, getInternalNode, getViewport, setCenter, setViewport, desktop]);
  const { optionsStore } = useReactFlowStoreApi();
  const importImages = useCanvasStore((s) => s.importImages);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('[role="dialog"]') ||
        (e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]"))
      )
        return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
        f.type.startsWith("image/"),
      );
      const store = useCanvasStore.getState();
      if (!files.length) {
        if (store.hasCopiedNodes()) {
          e.preventDefault();
          store.pasteCopiedNodes();
        }
        return;
      }
      e.preventDefault();
      const { nodes, selectedIds } = store;
      const board =
        selectedIds.length === 1
          ? nodes.find((n) => n.id === selectedIds[0] && n.kind === "style")
          : undefined;
      void importImages(
        files,
        board
          ? { boardId: board.id }
          : screenToFlowPosition({ x: window.innerWidth * 0.28, y: window.innerHeight * 0.28 }),
      );
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [importImages, screenToFlowPosition]);
  const contextPosRef = useRef<{ x: number; y: number } | null>(null);
  const connectingFromRef = useRef<{ fromId: number; dimension?: import("@core/types.ts").DnaDimension } | null>(null);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(() => new Set());
  const [dropMenu, setDropMenu] = useState<{
    dimension?: import("@core/types.ts").DnaDimension;
    fromId: number;
    fromKind: Kind;
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
    options: Kind[];
  } | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const content = contentNodes(nodes);
  const { byId: nodeById, members, collapsed: collapsedGroupIds } = useMemo(
    () => indexNodes(content), [content],
  );

  const hiddenSectionMemberIds = useMemo(
    () => collapsedSectionMemberIds(groups, nodes),
    [groups, nodes],
  );

  // All multi-selected visible nodes eligible for canvas grouping (`⌘G`)
  const selectedCanvasNodes = useMemo(
    () =>
      selectedSet.size < 2
        ? []
        : nodes.filter(
            (n) =>
              selectedSet.has(n.id) &&
              !hiddenSectionMemberIds.has(n.id) &&
              !collapsedGroupIds.has(n.groupId ?? -1),
          ),
    [nodes, selectedSet, hiddenSectionMemberIds, collapsedGroupIds],
  );

  // Multi-selected ungrouped reference images eligible for creating a moodboard
  const selectedAssetNodes = useMemo(
    () =>
      selectedCanvasNodes.filter((n) => n.kind === "asset" && !n.groupId),
    [selectedCanvasNodes],
  );

  const canMixSelection = desktop && selectedCanvasNodes.length >= 2 && selectedCanvasNodes.length <= 4 &&
    selectedCanvasNodes.every((n) => inputs.mix.includes(n.kind) && !n.disabled && !n.stale && n.status !== "running") &&
    selectedCanvasNodes.some((n) => n.image || n.artwork || n.directions?.some((d) => !d.error));

  // Screen-space anchor for the multi-select floating toolbar
  const multiSelectBarPos = useMemo(() => {
    if (selectedCanvasNodes.length < 2) return null;
    // Depend on pan & scale so the floating bar tracks viewport pan/zoom smoothly
    void pan;
    void scale;
    const bounds = computeCanvasGroupBounds(nodes, {
      id: "__preview__",
      name: "",
      nodeIds: selectedCanvasNodes.map((n) => n.id),
    });
    const topCenter = flowToScreenPosition({
      x: bounds.x + bounds.width / 2,
      y: bounds.y + 42,
    });
    return {
      x: Math.max(220, Math.min(window.innerWidth - 220, topCenter.x)),
      y: Math.max(76, Math.min(window.innerHeight - 130, topCenter.y - 22)),
    };
  }, [selectedCanvasNodes, nodes, flowToScreenPosition, pan, scale]);

  // Clear React Flow's internal marquee selection box when selection drops below 2 items
  // (e.g. after creating a group/moodboard or clicking "取消") so it never blocks pointer events.
  useEffect(() => {
    if (selectedCanvasNodes.length < 2 && optionsStore.getState().nodesSelectionActive) {
      optionsStore.setState({ nodesSelectionActive: false });
    }
  }, [selectedCanvasNodes.length, selectedIds, optionsStore]);

  // Dragging one card must not replace every other card's React Flow data.
  const nodeCache = useMemo(() => new WeakMap<(typeof nodes)[number], AlteraFlowNode>(), []);
  const rfNodes = useMemo<AnyCanvasFlowNode[]>(() => {
    const visible: AnyCanvasFlowNode[] = [];
    for (const g of groups) {
      const bounds = computeCanvasGroupBounds(nodes, g);
      const expanded = expandGroupNodeIds(nodes, g.nodeIds);
      const kindLabels = [
        ...new Set(
          expanded
            .map((id) => nodeById.get(id)?.kind)
            .filter((k): k is Kind => Boolean(k))
            .map((k) => NODE_META[k].label),
        ),
      ].slice(0, 3);
      visible.push({
        id: `group:${g.id}`,
        type: "canvasGroup",
        position: { x: bounds.x, y: bounds.y },
        selected: selectedGroupId === g.id,
        zIndex: g.collapsed ? 2 : -10,
        connectable: false,
        data: {
          group: g,
          width: bounds.width,
          height: bounds.height,
          memberCount: expanded.length,
          summary: kindLabels.join("、"),
        },
      });
    }
    for (const n of nodes) {
      if (hiddenSectionMemberIds.has(n.id)) continue;
      if (n.groupId && collapsedGroupIds.has(n.groupId)) continue;
      const selected = selectedSet.has(n.id);
      const highlighted = n.id === highlightedNodeId;
      const isExpandedGroup = n.kind === "style" && members.has(n.id) && !n.collapsed;
      const zIndex = isExpandedGroup ? -1 : n.groupId ? (selected ? 14 : 10) : selected ? 4 : 1;
      const highlightClass = highlighted
        ? "ring-2 ring-accent/80 ring-offset-2 ring-offset-canvas rounded-2xl transition-shadow duration-300"
        : undefined;
      const cached = nodeCache.get(n);
      if (
        cached &&
        cached.selected === selected &&
        cached.zIndex === zIndex &&
        cached.className === highlightClass
      ) {
        visible.push(cached);
        continue;
      }
      const item: AlteraFlowNode = {
        id: String(n.id),
        type: n.kind,
        position: { x: n.x, y: n.y },
        selected,
        zIndex,
        className: highlightClass,
        data: cached?.data ?? { node: n },
      };
      nodeCache.set(n, item);
      visible.push(item);
    }
    return visible;
  }, [nodes, groups, selectedGroupId, selectedSet, highlightedNodeId, hiddenSectionMemberIds, collapsedGroupIds, members, nodeById, nodeCache]);

  // Historical origins are rendered separately and never propagate changes to a frozen mix.
  const displayEdges = useMemo(() => {
    const ids = new Set(edges.map((e) => e.from + "->" + e.to));
    const result = [...edges];
    for (const node of content) {
      const ref = node.sourceRef;
      if (ref && !ref.detached &&
          nodeById.get(ref.nodeId)?.kind === ref.kind && !ids.has(ref.nodeId + "->" + node.id)) {
        result.push({ from: ref.nodeId, to: node.id });
      }
      if (!node.origins) continue;
      for (const src of Object.values(node.origins)) {
        const id = src.nodeId + "->" + node.id;
        if (src.detached || ids.has(id) || nodeById.get(src.nodeId)?.kind !== "generate") continue;
        ids.add(id);
        result.push({ from: src.nodeId, to: node.id });
      }
    }
    return result;
  }, [content, nodeById, edges]);
  const edgeCache = useMemo(() => new Map<string, AlteraFlowEdge>(), []);
  const rfEdges = useMemo<AlteraFlowEdge[]>(
    () => {
      const visible = new Set<string>();
      const projected = displayEdges
        .filter((e) => {
          if (hiddenSectionMemberIds.has(e.from) || hiddenSectionMemberIds.has(e.to)) return false;
          const fromNode = nodeById.get(e.from);
          const toNode = nodeById.get(e.to);
          if (fromNode?.groupId && collapsedGroupIds.has(fromNode.groupId)) return false;
          if (toNode?.groupId && collapsedGroupIds.has(toNode.groupId)) return false;
          return true;
        })
        .map((e) => {
          const fromNode = nodeById.get(e.from);
          const toNode = nodeById.get(e.to);
          const paused = Boolean(fromNode?.disabled || toNode?.disabled);
          const active = !paused && (selectedSet.has(e.from) || selectedSet.has(e.to));
          const flowing = !paused && toNode?.status === "running";
          const origins = toNode?.origins;
          const single =
            origins &&
            origins.layout.nodeId === e.from &&
            origins.color.nodeId === e.from &&
            origins.layout.directionId === origins.color.directionId &&
            origins.layout.version === origins.color.version;
          const ref = toNode?.sourceRef;
          const originLabel = ref && !ref.detached && ref.nodeId === e.from
            ? ref.label ? "来源 " + ref.label + " v" + ref.version : "来源快照"
            : single
            ? "已采用 " + origins.layout.label + " v" + origins.layout.version
            : origins
              ? [
                  origins.layout.nodeId === e.from
                    ? "版式 " + origins.layout.label + " v" + origins.layout.version
                    : "",
                  origins.color.nodeId === e.from
                    ? "配色 " + origins.color.label + " v" + origins.color.version
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined;
          const groupMembersCount =
            fromNode?.kind === "style" ? members.get(fromNode.id)?.length ?? 0 : 0;
          const groupLabel =
            fromNode?.kind === "style" && (groupMembersCount > 0 || fromNode.images?.length)
              ? "整组"
              : fromNode?.kind === "asset" && fromNode.groupId && toNode?.kind === "palette"
                ? "只借这一张"
                : undefined;
          const id = e.dimension ? `${e.from}->${e.to}:${e.dimension}` : `${e.from}->${e.to}`;
          const sourceHandle = e.dimension ? `dna:${e.dimension}` : undefined;
          visible.add(id);
          const selected = !originLabel && selectedEdgeIds.has(id);
          const cached = edgeCache.get(id);
          const old = cached?.data;
          if (cached && old && old.paused === paused && old.active === active &&
              old.flowing === flowing && old.originLabel === originLabel &&
              old.groupLabel === groupLabel && old.dimension === e.dimension &&
              cached.sourceHandle === sourceHandle && cached.selected === selected)
            return cached;
          const edge: AlteraFlowEdge = {
            id,
            source: String(e.from),
            sourceHandle,
            target: String(e.to),
            type: "altera",
            selected,
            deletable: !originLabel,
            selectable: !originLabel,
            data: { from: e.from, to: e.to, paused, active, flowing, originLabel, groupLabel, dimension: e.dimension },
          };
          edgeCache.set(id, edge);
          return edge;
        });
      for (const id of edgeCache.keys()) if (!visible.has(id)) edgeCache.delete(id);
      return projected;
    },
    [displayEdges, members, nodeById, hiddenSectionMemberIds, collapsedGroupIds, selectedSet, selectedEdgeIds, edgeCache],
  );

  const altPressedRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") altPressedRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") altPressedRef.current = false;
    };
    const onBlur = () => {
      altPressedRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    if (selectedEdgeIds.size === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useCanvasStore.getState();
      if (
        !state.hydrated ||
        state.editingNodeId !== null ||
        state.imageEdit ||
        state.settingsOpen ||
        state.approval ||
        document.querySelector('[role="dialog"]') ||
        e.defaultPrevented ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      if ((e.target as HTMLElement)?.closest("input,textarea,[contenteditable='true']")) return;
      if (
        e.key === "Backspace" ||
        e.key === "Delete" ||
        e.code === "Backspace" ||
        e.code === "Delete"
      ) {
        e.preventDefault();
        for (const edgeId of selectedEdgeIds) {
          const [pair, dimStr] = edgeId.split(":");
          const [fromStr, toStr] = (pair || "").split("->");
          const from = Number(fromStr);
          const to = Number(toStr);
          if (!Number.isNaN(from) && !Number.isNaN(to)) {
            removeEdge(from, to, dimStr as import("@core/types.ts").DnaDimension | undefined);
          }
        }
        setSelectedEdgeIds(new Set());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedEdgeIds, removeEdge]);

  const handleNodesChange = useCallback<OnNodesChange<AnyCanvasFlowNode>>(
    (changes) => {
      const posChanges = changes.getByType("position");
      const posUpdates: Array<{ id: number; x: number; y: number; dragging?: boolean }> = [];
      for (const ch of posChanges) {
        if (!ch.position) continue;
        if (ch.id.startsWith("group:")) {
          moveCanvasGroup(ch.id.slice(6), ch.position.x, ch.position.y);
          continue;
        }
        posUpdates.push({
          id: Number(ch.id),
          x: ch.position.x,
          y: ch.position.y,
          dragging: ch.dragging,
        });
      }
      if (posUpdates.length) {
        if (posUpdates.length === 1 && posUpdates[0]!.dragging && !altPressedRef.current) {
          const item = posUpdates[0]!;
          const storeNodes = useCanvasStore.getState().nodes;
          const rfList = getNodes();
          const measuredMap = new Map(
            rfList.map((rn) => {
              const internal = getInternalNode(rn.id);
              return [
                Number(rn.id),
                {
                  width: internal?.measured?.width || rn.measured?.width,
                  height: internal?.measured?.height || rn.measured?.height,
                },
              ];
            }),
          );
          const toBox = (n: (typeof storeNodes)[number], override?: { x: number; y: number }): NodeBox => {
            const m = measuredMap.get(n.id);
            return {
              id: n.id,
              x: override ? override.x : n.x,
              y: override ? override.y : n.y,
              width: Math.round(m?.width || n.width || 320),
              height: Math.round(m?.height || estimatedHeight(n)),
            };
          };
          const targetNode = storeNodes.find((n) => n.id === item.id);
          if (targetNode && targetNode.groupId == null) {
            const draggingBox = toBox(targetNode, { x: item.x, y: item.y });
            const others = storeNodes
              .filter((n) => n.id !== item.id && n.groupId == null)
              .map((n) => toBox(n));
            const snapped = computeSmartSnap(draggingBox, others);
            item.x = snapped.x;
            item.y = snapped.y;
          }
        }
        moveNodesBatch(posUpdates.map(({ id, x, y }) => ({ id, x, y })));
      }

      const selectChanges = changes.getByType("select");
      if (selectChanges.length) {
        const next = new Set(useCanvasStore.getState().selectedIds);
        let nextGroupId = useCanvasStore.getState().selectedGroupId;
        let touchedNodes = false;
        let touchedGroup = false;
        for (const ch of selectChanges) {
          if (ch.id.startsWith("group:")) {
            const gid = ch.id.slice(6);
            touchedGroup = true;
            if (ch.selected) nextGroupId = gid;
            else if (nextGroupId === gid) nextGroupId = null;
            continue;
          }
          const id = Number(ch.id);
          if (Number.isNaN(id)) continue;
          touchedNodes = true;
          if (ch.selected) next.add(id);
          else next.delete(id);
        }
        if (touchedNodes && next.size > 0) {
          if (nextGroupId) selectGroup(null);
          setSelectedIds(Array.from(next));
        } else if (touchedGroup) {
          selectGroup(nextGroupId);
          if (touchedNodes) setSelectedIds(Array.from(next));
        } else if (touchedNodes) {
          setSelectedIds(Array.from(next));
        }
      }
    },
    [getNodes, getInternalNode, moveCanvasGroup, moveNodesBatch, selectGroup, setSelectedIds],
  );

  const handleEdgesChange = useCallback<OnEdgesChange<AlteraFlowEdge>>(
    (changes) => {
      for (const ch of changes.getByType("remove")) {
        const [pair, dimStr] = ch.id.split(":");
        const [fromStr, toStr] = (pair || "").split("->");
        const from = Number(fromStr);
        const to = Number(toStr);
        if (!Number.isNaN(from) && !Number.isNaN(to)) {
          removeEdge(from, to, dimStr as import("@core/types.ts").DnaDimension | undefined);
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
      const fromId = Number(conn.source);
      const toId = Number(conn.target);
      const dim = conn.sourceHandle?.startsWith("dna:")
        ? (conn.sourceHandle.slice(4) as import("@core/types.ts").DnaDimension)
        : undefined;
      if (dim) {
        const targetNode = useCanvasStore.getState().nodes.find((n) => n.id === toId);
        if (targetNode?.kind === "asset") {
          useCanvasStore.getState().transplantDnaToAsset(fromId, toId, dim);
          return;
        }
      }
      connectNodes(fromId, toId, dim);
    },
    [connectNodes],
  );

  const handleConnectStart = useCallback(
    (_event: globalThis.MouseEvent | TouchEvent, params: OnConnectStartParams) => {
      if (params.handleType === "source" && params.nodeId) {
        connectingFromRef.current = {
          fromId: Number(params.nodeId),
          dimension: params.handleId?.startsWith("dna:")
            ? params.handleId.slice(4) as import("@core/types.ts").DnaDimension : undefined,
        };
      } else {
        connectingFromRef.current = null;
      }
      setDropMenu(null);
    },
    [],
  );

  const handleConnectEnd = useCallback(
    (event: globalThis.MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      const pending = connectingFromRef.current;
      connectingFromRef.current = null;
      if (connectionState.isValid || !pending) return;
      const { fromId, dimension } = pending;
      const fromNode = useCanvasStore.getState().nodes.find((n) => n.id === fromId);
      if (!fromNode) return;
      const options = compatibleDownstream(fromNode.kind).filter((kind) =>
        !dimension || kind === "generate" || kind === "dna" || kind === "mix");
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
      // If the user released on or right next to a conflicting node (e.g. duplicate category),
      // let the red repulsion wire retract cleanly instead of popping up the empty-canvas menu.
      if (connectionState.toNode) return;
      const liveNodes = useCanvasStore.getState().nodes;
      const liveEdges = useCanvasStore.getState().edges;
      const targetBoxes = getNodes().map((rn) => ({
        id: Number(rn.id),
        x: rn.position.x,
        y: rn.position.y,
        width: rn.measured?.width ?? 280,
        height: rn.measured?.height ?? 160,
      })).filter((b) => Number.isFinite(b.id));
      const droppedConflict = evaluateConnectionConflict(
        fromId,
        dimension,
        flowPos.x,
        flowPos.y,
        targetBoxes,
        liveNodes,
        liveEdges,
      );
      if (droppedConflict && droppedConflict.tension > 0.55) return;
      setDropMenu({
        fromId, dimension,
        fromKind: fromNode.kind,
        screenX: Math.min(window.innerWidth - 220, Math.max(16, clientX)),
        // Keep the last action above the floating canvas controls.
        screenY: Math.max(16, Math.min(window.innerHeight - (112 + options.length * 36), clientY)),
        flowX: Math.round(flowPos.x),
        flowY: Math.round(flowPos.y - 40),
        options,
      });
    },
    [screenToFlowPosition, getNodes],
  );

  const isValidConnection = useCallback<IsValidConnection<AlteraFlowEdge>>(
    (conn) => {
      if (!conn.source || !conn.target) return false;
      const fromId = Number(conn.source);
      const toId = Number(conn.target);
      const { nodes, edges } = useCanvasStore.getState();
      const dim = conn.sourceHandle?.startsWith("dna:")
        ? (conn.sourceHandle.slice(4) as import("@core/types.ts").DnaDimension)
        : undefined;
      if (dim && fromId !== toId) {
        const target = nodes.find((n) => n.id === toId);
        if (target?.kind === "asset") return true;
      }
      const result = connection(nodes, edges, fromId, toId, dim);
      if ("error" in result && result.error) return false;
      if ("replace" in result && result.replace) return false;
      return true;
    },
    [],
  );

  const handleMove = useCallback(
    (_event: unknown, viewport: Viewport) => {
      setViewportState([viewport.x, viewport.y], viewport.zoom);
    },
    [setViewportState],
  );

  const [quickAddMenu, setQuickAddMenu] = useState<{
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
  } | null>(null);

  const handlePaneClick = useCallback(() => {
    toggleDrawer(false);
    setDropMenu(null);
    setQuickAddMenu(null);
    selectGroup(null);
    setSelectedEdgeIds(new Set());
  }, [toggleDrawer, selectGroup]);

  const handleContextMenu = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      contextPosRef.current = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    },
    [screenToFlowPosition],
  );

  const handleAddAtContext = useCallback(
    (kind: AddEntry) => {
      const pos = contextPosRef.current;
      if (pos) {
        addNode(kind, Math.round(pos.x - 120), Math.round(pos.y - 60), startMode);
      } else {
        addNode(kind, undefined, undefined, startMode);
      }
    },
    [addNode, startMode],
  );

  const handleDoubleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      // Only open the quick-add menu when double-clicking the actual empty canvas pane,
      // never when rapidly clicking toolbars, buttons, controls, popovers, or nodes.
      if (!target.closest(".react-flow__pane")) {
        return;
      }
      if (
        target.closest(
          "[data-node-card], .react-flow__node, .react-flow__node-toolbar, .react-flow__edge, .react-flow__controls, .react-flow__panel, .nodrag, button, input, textarea, [role='menu'], [role='dialog']",
        )
      ) {
        return;
      }
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      setDropMenu(null);
      setQuickAddMenu({
        screenX: Math.min(window.innerWidth - 248, Math.max(16, e.clientX)),
        screenY: Math.max(16, Math.min(window.innerHeight - (60 + addGroups.reduce((h, g) => h + 26 + g.items.length * 36, 0)), e.clientY)),
        flowX: Math.round(pos.x - 140),
        flowY: Math.round(pos.y - 80),
      });
    },
    [screenToFlowPosition, addGroups],
  );

  useEffect(() => {
    if (!quickAddMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickAddMenu(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickAddMenu]);

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <main
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            const board = (e.target as Element).closest<HTMLElement>("[data-board-id]");
            void importImages(
              Array.from(e.dataTransfer.files),
              board
                ? { boardId: Number(board.dataset.boardId) }
                : screenToFlowPosition({ x: e.clientX, y: e.clientY }),
            );
          }}
          onContextMenu={handleContextMenu}
          onDoubleClick={handleDoubleClick}
          className={`fixed inset-0 overflow-hidden select-none ${
            toolMode === "pan" ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <ReactFlow
            nodes={starting ? [] : rfNodes}
            edges={starting ? [] : rfEdges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onEdgeMouseEnter={(_, edge) => {
              if (edge.data) {
                setHoveredEdge({ id: edge.id, from: edge.data.from, to: edge.data.to });
              }
            }}
            onEdgeMouseLeave={(_, edge) => clearHoveredEdge(edge.id)}
            onNodeDragStart={pushUndoSnapshot}
            snapToGrid
            snapGrid={[DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE]}
            onConnect={handleConnect}
            onConnectStart={handleConnectStart}
            onConnectEnd={handleConnectEnd}
            isValidConnection={isValidConnection}
            connectionLineComponent={AlteraConnectionLine}
            onInit={(inst) => {
              const vp = inst.getViewport();
              setViewportState([vp.x, vp.y], vp.zoom);
            }}
            onMove={handleMove}
            onPaneClick={handlePaneClick}
            fitView={!starting}
            fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={2.2}
            panOnScroll
            panOnDrag={toolMode === "pan" ? true : [1, 2]}
            selectionOnDrag={toolMode === "select"}
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode={["Shift", "Meta", "Control"]}
            elevateNodesOnSelect={false}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            onlyRenderVisibleElements
            proOptions={{ hideAttribution: true }}
          >
            {!starting && (
              <Background
                variant={BackgroundVariant.Dots}
                gap={24}
                size={1.25}
                color="var(--al-dot)"
              />
            )}
          </ReactFlow>
          {children}

          {/* Multi-select floating toolbar for grouping nodes (⌘G) or creating a Moodboard */}
          {multiSelectBarPos && selectedCanvasNodes.length >= 2 && (
            <div
              style={{ left: multiSelectBarPos.x, top: multiSelectBarPos.y }}
              className="altera-glass altera-toolbar-enter fixed z-40 flex h-12 -translate-x-1/2 -translate-y-full items-center gap-1 rounded-[14px] border border-line-strong px-2 text-xs text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  optionsStore.setState({ nodesSelectionActive: false });
                  createCanvasGroup(selectedCanvasNodes.map((n) => n.id));
                }}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] bg-primary px-3.5 font-medium text-primary-foreground transition hover:opacity-90"
              >
                <Folder className="h-3.5 w-3.5" />
                打组
                <span className="text-[10.5px] opacity-65">⌘G</span>
              </button>
              {canMixSelection && (
                <button type="button" onClick={() => {
                  optionsStore.setState({ nodesSelectionActive: false });
                  useCanvasStore.getState().createFromSources("mix", selectedCanvasNodes.map((n) => n.id));
                }} className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 font-medium hover:bg-fill-hover">
                  <Blend size={15}/>混搭
                </button>
              )}
              {selectedAssetNodes.length === selectedCanvasNodes.length && (
                <button type="button" title="将选中图片作为一组参考，共用一个输出端口"
                  onClick={() => {
                    optionsStore.setState({ nodesSelectionActive: false });
                    createMoodboardFromAssets(selectedAssetNodes.map((n) => n.id));
                  }}
                  className="inline-flex h-[34px] items-center rounded-[9px] px-3 font-medium text-ink hover:bg-fill-hover">
                  创建参考组
                </button>
              )}
              <span className="inline-flex h-[34px] items-center px-2.5 text-[12.5px] text-ink-2">
                已选 {selectedCanvasNodes.length} 个
              </span>
              <button
                type="button"
                onClick={() => {
                  optionsStore.setState({ nodesSelectionActive: false });
                  setSelectedIds([]);
                }}
                className="inline-flex h-[34px] items-center gap-1 rounded-[9px] px-2.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
                取消
              </button>
            </div>
          )}

          {/* Double-Click Blank Canvas Quick-Add Node Menu (matches LeftRail '+' picker) */}
          {quickAddMenu && (
            <div
              role="menu"
              aria-label="添加节点"
              style={{ left: quickAddMenu.screenX, top: quickAddMenu.screenY }}
              className="altera-glass fixed z-50 max-h-[calc(100vh-32px)] overflow-y-auto w-[228px] rounded-[14px] border border-line-strong bg-surface-2/95 p-1.5 text-xs text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {addGroups.map(({ title, items }) => (
                <div key={title} role="group" aria-label={title} className="px-1 py-0.5">
                  <div className="px-2 py-1 text-[11px] font-medium text-muted">{title}</div>
                  <div className={desktop || title === "常用" ? "grid grid-cols-2 gap-1" : ""}>
                    {items.map((k) => {
                      const Icon = QUICK_ADD_ICON[k];
                      const meta = entryCopy(k, desktop);
                      return (
                        <button key={k} type="button" role="menuitem" aria-label={meta.label} aria-description={meta.tip}
                          title={meta.tip} onClick={() => {
                            addNode(k, quickAddMenu.flowX, quickAddMenu.flowY, startMode);
                            setQuickAddMenu(null);
                          }}
                          className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[13px] font-medium transition hover:bg-fill-hover ${desktop || title === "常用" ? "bg-well" : ""}`}>
                          <Icon size={15} className="shrink-0 text-ink-2" />{meta.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {desktop && (
                <details className="group mt-1 border-t border-line pt-1">
                  <summary className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-ink-2 hover:bg-fill-hover">
                    <Ellipsis size={15}/>更多工具
                    <ChevronRight size={14} className="ml-auto group-open:rotate-90"/>
                  </summary>
                  {DESKTOP_TOOLS.map((k) => {
                    const Icon = QUICK_ADD_ICON[k];
                    return (
                      <button key={k} type="button" role="menuitem" onClick={() => {
                        addNode(k, quickAddMenu.flowX, quickAddMenu.flowY, startMode);
                        setQuickAddMenu(null);
                      }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-fill-hover">
                        <Icon size={15}/>{entryCopy(k, true).label}
                      </button>
                    );
                  })}
                </details>
              )}
            </div>
          )}

          {/* FLORA-style Drag-Wire-to-Empty-Space Quick Create Menu */}
          {dropMenu && (
            <div
              style={{ left: dropMenu.screenX, top: dropMenu.screenY }}
              className="altera-glass fixed z-50 max-h-[calc(100vh-104px)] overflow-y-auto min-w-[200px] rounded-2xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2.5 py-1 text-[10.5px] font-medium text-muted">
                从「{entryCopy(dropMenu.fromKind, desktop).label}」继续
              </div>
              {dropMenu.options.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    addNodeConnected(dropMenu.fromId, k, dropMenu.flowX, dropMenu.flowY, dropMenu.dimension);
                    setDropMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-accent/18 hover:text-ink"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: NODE_META[k].color }}
                  />
                  <span className="font-medium">{entryCopy(k, desktop).label}</span>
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
        <ContextMenu.Content className="altera-glass z-50 max-h-[var(--radix-context-menu-content-available-height)] overflow-y-auto min-w-[220px] rounded-xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl">
          {addGroups.map(({ title, items }) => (
            <ContextMenu.Group key={title}>
              <ContextMenu.Label className="px-2 py-1 text-[11px] text-muted">{title}</ContextMenu.Label>
              {items.map((k) => {
                const Icon = QUICK_ADD_ICON[k];
                return (
                  <ContextMenu.Item key={k} onSelect={() => handleAddAtContext(k)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 outline-none transition data-[highlighted]:bg-fill-hover">
                    {CONTEXT_NODE_ICON[k] ? <img src={CONTEXT_NODE_ICON[k]} alt="" draggable={false} className="size-5 rounded-[5px] object-contain" />
                      : <Icon className="size-5 p-0.5 text-ink-2" />}
                    {entryCopy(k, desktop).label}
                  </ContextMenu.Item>
                );
              })}
            </ContextMenu.Group>
          ))}
          {desktop && <ContextMenu.Sub>
            <ContextMenu.SubTrigger className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg border-t border-line px-2 py-2 outline-none data-[highlighted]:bg-fill-hover">
              <Ellipsis size={18}/>更多工具<ChevronRight className="ml-auto" size={14}/>
            </ContextMenu.SubTrigger>
            <ContextMenu.Portal>
              <ContextMenu.SubContent className="altera-glass z-50 min-w-36 rounded-xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl">
                {DESKTOP_TOOLS.map((k) => {
                  const Icon = QUICK_ADD_ICON[k];
                  return <ContextMenu.Item key={k} onSelect={() => handleAddAtContext(k)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 outline-none data-[highlighted]:bg-fill-hover">
                    <Icon size={16}/>{entryCopy(k, true).label}
                  </ContextMenu.Item>;
                })}
              </ContextMenu.SubContent>
            </ContextMenu.Portal>
          </ContextMenu.Sub>}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

import { selectEdges, selectNodes } from "@/store/graphIndex.ts";
import { sourceStatus } from "@core/explorationSettings.ts";
import { Handle, NodeToolbar, Position, useNodesStore, useViewportStore } from "@xyflow/react";
import {
  Blend,
  Box,
  Orbit,
  Dices,
  Check,
  Copy,
  Dna,
  Download,
  Frame,
  Image,
  Images,
  LayoutGrid,
  Maximize2,
  MoreHorizontal,
  Palette,
  Sparkles,
  SquarePen,
  Trash2,
  Type,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { computeAssetCardWidth } from "@core/assetTransforms.ts";
import { GENE_KINDS, inputs, NODE_META } from "@core/graph.ts";
import type { CanvasNode } from "@core/types.ts";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog.tsx";
import { QuickExtendButton } from "@/nodes/QuickExtendButton.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

// At overview zoom the toolbar stays at screen size while the gaps between
// cards shrink. Prefer the free side so neighboring controls stay clickable.
function CardToolbar({ id, children }: { id: number; children: ReactNode }) {
  const { width, height, transform } = useViewportStore();
  const centerX = useNodesStore(({ nodeLookup }) => {
    const current = nodeLookup.get(String(id));
    if (!current || width <= 0) return null;
    return (current.internals.positionAbsolute.x + (current.measured.width ?? 0) / 2) * transform[2] + transform[0];
  });
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || centerX == null) return;
    const align = () => {
      const half = el.offsetWidth / 2;
      const leftSafe = width >= 1024 ? 90 : 72;
      const rightSafe = width >= 1024 ? 28 : 12;
      const minCenter = leftSafe + half;
      const maxCenter = width - half - rightSafe;
      const safe = minCenter > maxCenter
        ? width / 2
        : Math.max(minCenter, Math.min(centerX, maxCenter));
      el.style.translate = (safe - centerX) + "px 0";
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.style.translate = "";
    };
  }, [centerX, width]);
  const position = useNodesStore(({ nodeLookup }) => {
    const current = nodeLookup.get(String(id));
    if (!current?.measured.height) return Position.Top;
    const [, panY, zoom] = transform;
    const { x, y } = current.internals.positionAbsolute;
    const center = x + (current.measured.width ?? 0) / 2;
    const top = y * zoom + panY;
    const bottom = top + current.measured.height * zoom;
    const space = 56;
    const topBarBottom = width >= 1024 ? 82 : 66;
    const bottomSafe = width >= 1024 ? 84 : 68;
    if (bottom + space > height - bottomSafe) return Position.Top;
    let aboveBlocked = top - space < topBarBottom;
    for (const other of nodeLookup.values()) {
      if (other === current || other.hidden) continue;
      const point = other.internals.positionAbsolute;
      const right = point.x + (other.measured.width ?? 0);
      if ((point.x - center) * zoom > 180 || (center - right) * zoom > 180) continue;
      const start = point.y * zoom + panY;
      const end = start + (other.measured.height ?? 0) * zoom;
      if (end > bottom && start < bottom + space) return Position.Top;
      if (end > top - space && start < top) aboveBlocked = true;
    }
    return aboveBlocked ? Position.Bottom : Position.Top;
  });
  return (
    <NodeToolbar isVisible position={position} offset={12} style={{ zIndex: 40 }}>
      <div ref={bar} className="max-w-[calc(100vw-24px)]">{children}</div>
    </NodeToolbar>
  );
}

const NODE_KIND_ICON: Record<CanvasNode["kind"], LucideIcon> = {
  asset: Image,
  brief: Type,
  style: Images,
  model3d: Box,
  mutation: Dices,
  material: Orbit,
  generate: Sparkles,
  palette: Palette,
  mix: Blend,
  dna: Dna,
  edit: SquarePen,
  mockup: Frame,
  layout: LayoutGrid,
  export: Download,
};

interface NodeFrameProps {
  node: CanvasNode;
  selected: boolean;
  headerLabel?: string;
  /** Optional subtitle appended to the minimal floating header label */
  subtitle?: string;
  /** Optional right-side status badge in the floating header above the card */
  headerRight?: ReactNode;
  /** Node-specific primary actions shown inside the Selected floating toolbar */
  toolbarActions?: ReactNode;
  /** Completely replaces the default floating toolbar content when provided */
  customToolbar?: ReactNode;
  /** Optional bottom metadata strip shown when Selected (FLORA state 3) */
  footer?: ReactNode;
  /** Custom action for the right-side hover/selected quick-extend (+) button */
  onQuickExtend?: () => void;
  quickExtendTitle?: string;
  /** Hide the right-side quick-extend button (e.g. terminal edit/export nodes) */
  hideQuickExtend?: boolean;
  /** Disable opening the legacy NodeEditDialog on double-click / header menu (for fully inline nodes like Brief) */
  disableEditDialog?: boolean;
  /** Hide the left kind icon and title inside the card header */
  hideHeaderTitle?: boolean;
  /** Optional explicit card width override (e.g. image-adapted reference card width) */
  widthOverride?: number;
  details?: () => ReactNode;
  children: ReactNode;
}

export function NodeFrame({
  node,
  selected,
  headerLabel,
  subtitle,
  headerRight,
  toolbarActions,
  customToolbar,
  footer,
  onQuickExtend,
  quickExtendTitle = "快捷延展",
  hideQuickExtend = false,
  disableEditDialog = false,
  hideHeaderTitle = false,
  widthOverride,
  details,
  children,
}: NodeFrameProps) {
  const source = useCanvasStore((s) =>
    node.sourceRef ? sourceStatus(node, selectNodes(s.nodes).byId.get(node.sourceRef.nodeId)) : "",
  );
  const openEditor = useCanvasStore((s) => s.openEditor);
  const toggleGene = useCanvasStore((s) => s.toggleGene);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const selectedCount = useCanvasStore((s) => s.selectedIds.length);
  const edgeAwakened = useCanvasStore(
    (s) => s.hoveredEdge?.from === node.id || s.hoveredEdge?.to === node.id,
  );
  const hasIncomingEdge = useCanvasStore((s) => selectEdges(s.edges).incoming.has(node.id));
  const hasOutgoingEdge = useCanvasStore((s) => selectEdges(s.edges).outgoing.has(node.id));

  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const showToolbar = selectedCount === 1 ? selected : selectedCount === 0 && hovered;
  const [toolbarMounted, setToolbarMounted] = useState(showToolbar);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!details && expanded) setExpanded(false);
  }, [details, expanded]);

  useEffect(() => {
    if (!selected) setHovered(false);
  }, [selected]);

  const handleEnter = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setHovered(true);
  };

  const handleLeave = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => {
      setHovered(false);
      leaveTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    if (showToolbar) {
      setToolbarMounted(true);
    } else if (selectedCount > 0) {
      // Immediately clear previous node's toolbar when switching selection (e.g. "返回整组")
      setToolbarMounted(false);
    }
  }, [showToolbar, selectedCount]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const meta = NODE_META[node.kind];
  const label = headerLabel ?? meta.label;
  const desktopTitle = node.inspiration ? "设计需求 · 随机灵感"
    : node.kind === "brief" ? "设计需求"
    : node.kind === "mutation" ? "探索 · 变体"
    : node.kind === "material" ? "换材质" : undefined;
  const KindIcon = NODE_KIND_ICON[node.kind] || Sparkles;
  const isGene = GENE_KINDS.has(node.kind);
  const hasInput = inputs[node.kind].length > 0 || (node.kind === "asset" && Boolean(node.image));
  const hasOutput = node.kind !== "export";

  return (
    <section
      data-board-id={node.kind === "style" ? node.id : undefined}
      data-node-card
      onPointerDownCapture={(e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest("input, textarea, [contenteditable='true']")) {
          const active = document.activeElement as HTMLElement | null;
          // Let the browser focus controls inside the same brief. Forcing blur here
          // loses relatedTarget and runs auto-wire before the planner button click.
          const editor = node.kind === "brief" && active?.closest("[data-brief-editor]");
          const withinBrief = editor && target && editor.contains(target) &&
            target.closest("button, select, label");
          if (!withinBrief && active && active.matches("input, textarea, [contenteditable='true']")) {
            active.blur();
          }
          // Do not trigger a synchronous selection re-render when the user is clicking
          // an interactive button/control inside an unselected node, so first-click executes immediately.
          const isInteractiveControl = Boolean(
            target?.closest(
              "button, a, [role='button'], [role='menuitem'], select, label, .react-flow__handle",
            ),
          );
          if (
            !isInteractiveControl &&
            !selected &&
            !e.shiftKey &&
            !e.metaKey &&
            !e.ctrlKey &&
            e.button === 0
          ) {
            selectNode(node.id);
          }
        }
      }}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (disableEditDialog && !details) return;
        if (
          (e.target as HTMLElement).closest("input, textarea, button, [contenteditable='true']")
        ) {
          return;
        }
        if (details) setExpanded(true);
        else openEditor(node.id);
      }}
      style={{
        width:
          widthOverride ??
          (node.kind === "brief"
            ? Math.max(node.width, 320)
            : node.kind === "palette"
              ? Math.max(node.width, 320)
              : node.kind === "asset"
                ? computeAssetCardWidth(node.analyzedSize, node.width)
                : node.width),
      }}
      className={`group relative transition-opacity duration-200 ${
        node.disabled ? "opacity-45 saturate-50 hover:opacity-75" : ""
      }`}
    >
      {/* STATE 2 & 3 (Hover / Selected): React Flow NodeToolbar with spring enter & exit */}
      {toolbarMounted && <CardToolbar id={node.id}>
        <AnimatePresence onExitComplete={() => setToolbarMounted(false)}>
          {showToolbar && (
            <m.div
              key="node-toolbar"
              onMouseEnter={handleEnter}
              onMouseLeave={handleLeave}
              onDoubleClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: 6, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 520, damping: 32, mass: 0.65 }}
            >
              {customToolbar ? (
                customToolbar
              ) : (
                <div className="nodrag nopan flex h-[40px] items-center gap-0.5 whitespace-nowrap rounded-full border border-node-border bg-node-bg/95 px-2.5 text-[12px] font-medium text-node-ink shadow-[0_12px_28px_-6px_rgba(0,0,0,0.55)] backdrop-blur-xl">
                  {toolbarActions}

                  {isGene && (
                    <button
                      type="button"
                      onClick={() => toggleGene(node.id)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 transition ${
                        node.disabled
                          ? "text-muted hover:bg-node-chip hover:text-node-ink"
                          : "text-node-ink hover:bg-node-chip"
                      }`}
                    >
                      <Check
                        className={`h-3.5 w-3.5 ${node.disabled ? "text-muted" : "text-node-ok-fg"}`}
                      />
                      {node.disabled ? "已暂停" : "已启用"}
                    </button>
                  )}

                  {(toolbarActions || isGene) && <span className="mx-1 h-4 w-px bg-node-border" />}

                  {!disableEditDialog && !details && node.kind !== "export" && !node.branchBase && (
                    <button
                      type="button"
                      onClick={() => openEditor(node.id)}
                      aria-label={`编辑「${label}」节点`}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-node-ink-2 transition hover:bg-node-chip hover:text-node-ink"
                    >
                      编辑
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => duplicateNode(node.id)}
                    title="复制节点"
                    aria-label="复制节点"
                    className="grid h-8 w-8 place-items-center rounded-full text-node-ink-2 transition hover:bg-node-chip hover:text-node-ink"
                  >
                    <Copy className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!selected) selectNode(node.id);
                      deleteSelected();
                    }}
                    title="删除节点 (Delete / Backspace)"
                    aria-label="删除节点"
                    className="grid h-8 w-8 place-items-center rounded-full text-node-ink-2 transition hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </m.div>
          )}
        </AnimatePresence>
      </CardToolbar>}

      {/* Unified 墨岩 (Slate Ink) Card Body with Integrated Header */}
      <div className="relative">
        {/* Left Target Handle (visible when connected, selected, hovered, or edge-awakened) */}
        {hasInput && (
          <Handle
            type="target"
            position={Position.Left}
            className={`altera-handle ${node.kind === "dna" ? "!left-0 !z-10" : "!-left-[7px]"} ${
              hasIncomingEdge || selected || edgeAwakened
                ? "opacity-100"
                : "opacity-55 group-hover:opacity-100 hover:opacity-100"
            }`}
          />
        )}

        <div
          className={`altera-node-card relative ${
            node.kind === "dna" ? "overflow-visible" : "overflow-hidden"
          } rounded-[28px] border-[1.5px] bg-node-bg transition-colors ${
            selected
              ? "altera-node-selected border-node-selected"
              : edgeAwakened
                ? "border-node-selected/75"
                : "border-node-border group-hover:border-node-border-hover"
          } ${node.status === "running" ? "altera-node-running" : ""}`}
        >
          {/* Integrated 墨岩 Header Bar */}
          <div className="flex cursor-grab items-center justify-between gap-2 px-3 pt-2.5 pb-2 active:cursor-grabbing">
            <div className="flex min-w-0 items-center gap-2.5">
              {!hideHeaderTitle && (
                <>
                  <span className="grid size-8 shrink-0 place-items-center rounded-[11px] bg-node-chip text-node-ink transition-colors">
                    <KindIcon
                      className={`h-4 w-4 shrink-0 ${
                        node.status === "running" ? "animate-pulse text-node-accent" : ""
                      }`}
                    />
                  </span>
                  <span className="truncate text-[14.5px] font-semibold leading-[20px] text-node-ink">
                    {desktopTitle ? (
                      <>
                        <span className="hidden lg:inline">{desktopTitle}</span>
                        <span className="lg:hidden">{node.inspiration ? "灵感随机" : label}</span>
                      </>
                    ) : (
                      label
                    )}
                  </span>
                </>
              )}
              {subtitle && (
                <span className="max-w-[140px] truncate text-[12px] font-normal leading-[18px] text-node-ink-2">
                  {subtitle}
                </span>
              )}
              {node.status === "running" && (
                <span className="shrink-0 rounded-full bg-node-chip px-2 py-0.5 text-[10.5px] font-medium text-node-accent">
                  生成中…
                </span>
              )}
              {source && (
                <span className="shrink-0 rounded-full bg-node-chip px-2 py-0.5 text-[11px] text-node-ink-2">
                  {source}
                </span>
              )}
            </div>

            {/* Right-aligned status pill, custom headerRight, or circular action button */}
            <div className="flex min-w-0 shrink-0 items-center gap-1.5">
              {node.stale &&
              node.status !== "running" &&
              node.status !== "error" &&
              node.kind !== "generate" &&
              node.kind !== "material" &&
              node.kind !== "mutation" &&
              node.kind !== "edit" ? (
                <span className="shrink-0 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11.5px] font-medium text-[#ffc478]">
                  待更新
                </span>
              ) : headerRight ? (
                headerRight
              ) : null}
              {details && (
                <button
                  type="button"
                  aria-label={`展开${label}设置`}
                  title="放大设置"
                  className="nodrag nopan grid size-8 shrink-0 place-items-center rounded-full bg-node-chip text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink"
                  onClick={(event) => {
                    event.stopPropagation();
                    selectNode(node.id);
                    setExpanded(true);
                  }}
                >
                  <Maximize2 size={14} />
                </button>
              )}
              {details && expanded && (
                <Dialog open onOpenChange={setExpanded}>
                  <DialogContent
                    size="xl"
                    className="nodrag nopan nowheel overflow-y-auto p-7"
                    onPointerDown={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    <DialogTitle className="flex items-center gap-3 border-b border-line pb-5">
                      <KindIcon size={20} />
                      {label}设置
                    </DialogTitle>
                    <div className="py-6 text-sm">{details()}</div>
                    <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
                      <DialogDescription>修改会同步到当前节点，可在画布上撤销。</DialogDescription>
                      <DialogClose className="studio-action studio-primary">返回画布</DialogClose>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
              {!disableEditDialog && !details && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditor(node.id);
                  }}
                  aria-label={`编辑「${label}」节点`}
                  className="nodrag nopan grid size-8 shrink-0 place-items-center rounded-full bg-node-chip text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {children}
        </div>

        {/* Right Source Handle (visible when connected, selected, hovered, or edge-awakened) */}
        {hasOutput && (
          <Handle
            type="source"
            position={Position.Right}
            title={node.kind === "dna" ? "拖出整张风格卡" : undefined}
            style={node.kind === "dna" ? { top: 26 } : undefined}
            className={`altera-handle ${node.kind === "dna" ? "!right-0" : "!-right-[7px]"} ${
              hasOutgoingEdge || selected || edgeAwakened
                ? "opacity-100"
                : "opacity-55 group-hover:opacity-100 hover:opacity-100"
            }`}
          />
        )}

        {/* STATE 2 & 3 (Hover/Selected): Interactive magnetic quick-extend (+) button beside right socket */}
        {!hideQuickExtend && (Boolean(onQuickExtend) || !disableEditDialog) && (
          <QuickExtendButton
            visible={selected || hovered || edgeAwakened}
            awakened={edgeAwakened}
            title={quickExtendTitle}
            onClick={() => {
              if (onQuickExtend) onQuickExtend();
              else openEditor(node.id);
            }}
          />
        )}
      </div>

      {/* STATE 3 (Selected): Subtle bottom metadata / swatch strip */}
      <SmoothCollapse open={Boolean(selected && footer)}>
        {footer}
      </SmoothCollapse>
    </section>
  );
}

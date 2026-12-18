import { selectNodes } from "@/store/graphIndex.ts";
import { sourceStatus } from "@core/explorationSettings.ts";
import { Handle, NodeToolbar, Position } from "@xyflow/react";
import { Check, Copy, MoreHorizontal, Trash2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { computeAssetCardWidth } from "@core/assetTransforms.ts";
import { GENE_KINDS, inputs, NODE_META } from "@core/graph.ts";
import type { CanvasNode } from "@core/types.ts";
import { QuickExtendButton } from "@/nodes/QuickExtendButton.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface NodeFrameProps {
  node: CanvasNode;
  selected: boolean;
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
  /** Optional explicit card width override (e.g. image-adapted reference card width) */
  widthOverride?: number;
  children: ReactNode;
}

export function NodeFrame({
  node,
  selected,
  subtitle,
  headerRight,
  toolbarActions,
  customToolbar,
  footer,
  onQuickExtend,
  quickExtendTitle = "快捷延展",
  hideQuickExtend = false,
  disableEditDialog = false,
  widthOverride,
  children,
}: NodeFrameProps) {
  const source = useCanvasStore((s) => node.sourceRef
    ? sourceStatus(node, selectNodes(s.nodes).byId.get(node.sourceRef.nodeId)) : "");
  const openEditor = useCanvasStore((s) => s.openEditor);
  const toggleGene = useCanvasStore((s) => s.toggleGene);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const selectedCount = useCanvasStore((s) => s.selectedIds.length);
  const edgeAwakened = useCanvasStore(
    (s) => s.hoveredEdge?.from === node.id || s.hoveredEdge?.to === node.id,
  );

  const [hovered, setHovered] = useState(false);
  const showToolbar = selectedCount === 1 ? selected : selectedCount === 0 && hovered;
  const [toolbarMounted, setToolbarMounted] = useState(showToolbar);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          if (active && active.matches("input, textarea, [contenteditable='true']")) {
            active.blur();
          }
          // Do not trigger a synchronous selection re-render when the user is clicking
          // an interactive button/control inside an unselected node, so first-click executes immediately.
          const isInteractiveControl = Boolean(
            target?.closest("button, a, [role='button'], [role='menuitem'], select, label"),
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
        if (disableEditDialog) return;
        if ((e.target as HTMLElement).closest("input, textarea, button, [contenteditable='true']")) {
          return;
        }
        openEditor(node.id);
      }}
      style={{
        width:
          widthOverride ??
          (node.kind === "brief"
            ? Math.max(node.width, 380)
            : node.kind === "palette"
              ? Math.max(node.width, 428)
              : node.kind === "asset"
                ? computeAssetCardWidth(node.analyzedSize, node.width)
                : node.width),
      }}
      className={`group relative transition-opacity duration-200 ${
        node.disabled ? "opacity-45 saturate-50 hover:opacity-75" : ""
      }`}
    >
      {/* STATE 2 & 3 (Hover / Selected): React Flow NodeToolbar with spring enter & exit */}
      <NodeToolbar isVisible={toolbarMounted} position={Position.Top} offset={12} style={{ zIndex: 40 }}>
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
            <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-full border border-white/10 px-2 py-1 text-[12px] font-medium text-ink shadow-xl">
              {toolbarActions}

              {isGene && (
                <button
                  type="button"
                  onClick={() => toggleGene(node.id)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
                    node.disabled
                      ? "text-muted hover:bg-white/[0.08] hover:text-ink"
                      : "text-ink hover:bg-white/[0.08]"
                  }`}
                >
                  <Check className={`h-3.5 w-3.5 ${node.disabled ? "text-muted" : "text-emerald-400"}`} />
                  {node.disabled ? "已暂停" : "参与探索"}
                </button>
              )}

              {(toolbarActions || isGene) && <span className="mx-1 h-3.5 w-px bg-white/15" />}

              {!disableEditDialog && node.kind !== "export" && !node.branchBase && <button
                type="button"
                onClick={() => openEditor(node.id)}
                aria-label={`编辑「${meta.label}」节点`}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
              >
                编辑
              </button>}

              <button
                type="button"
                onClick={() => duplicateNode(node.id)}
                title="复制节点"
                aria-label="复制节点"
                className="grid h-7 w-7 place-items-center rounded-full text-muted transition hover:bg-white/[0.08] hover:text-ink"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={deleteSelected}
                title="删除节点 (Delete / Backspace)"
                aria-label="删除节点"
                className="grid h-7 w-7 place-items-center rounded-full text-muted transition hover:bg-rose-500/15 hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
            </m.div>
          )}
        </AnimatePresence>
      </NodeToolbar>

      {/* STATE 1 (Default): Minimal Floating Label above card */}
      <div className="mb-1.5 flex cursor-grab items-center justify-between px-1 active:cursor-grabbing">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              node.status === "running" ? "animate-pulse" : ""
            }`}
            style={{ background: meta.color }}
          />
          <span
            className={`truncate text-[11.5px] font-medium tracking-[-0.01em] transition-colors ${
              selected ? "text-ink" : "text-muted group-hover:text-ink-2"
            }`}
          >
            {meta.label}
            {subtitle ? ` · ${subtitle}` : ""}
          </span>
          {node.status === "running" && (
            <span className="shrink-0 rounded-full bg-accent/20 px-1.5 py-0.5 text-[10px] font-medium text-accent-bright">
              推演中…
            </span>
          )}
          {source && <span className="shrink-0 text-[11px] text-ink-2">{source}</span>}
          {node.stale && node.status !== "running" && node.status !== "error" && (
            <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
              待更新
            </span>
          )}
        </div>

        {/* STATE 2 (Hover): subtle ... menu button or custom headerRight */}
        <div className="flex shrink-0 items-center gap-1">
          {headerRight}
          {!disableEditDialog && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openEditor(node.id);
              }}
              aria-label={`编辑「${meta.label}」节点`}
              className="nodrag nopan grid h-5 w-5 shrink-0 place-items-center rounded text-muted opacity-0 transition group-hover:opacity-100 hover:bg-surface-2 hover:text-ink"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Content-First Minimal Card Body */}
      <div className="relative">
        {/* Left Target Handle (drag-to-connect input socket) */}
        {hasInput && (
          <Handle
            type="target"
            position={Position.Left}
            className={`altera-handle !-left-1.5 ${
              selected || edgeAwakened ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          />
        )}

        <div
          className={`altera-node-card relative overflow-hidden rounded-2xl border bg-surface ${
            selected
              ? "altera-node-selected border-accent-bright"
              : edgeAwakened
                ? "border-accent-bright/60"
                : "border-line group-hover:border-line-strong"
          } ${node.status === "running" ? "altera-node-running" : ""}`}
        >
          {children}
        </div>

        {/* Right Source Handle (drag-to-connect output socket) */}
        {hasOutput && (
          <Handle
            type="source"
            position={Position.Right}
            className={`altera-handle !-right-1.5 ${
              selected || edgeAwakened ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          />
        )}

        {/* STATE 2 & 3 (Hover/Selected): Interactive magnetic quick-extend (+) button beside right socket */}
        {!hideQuickExtend && (
          <QuickExtendButton
            visible={selected || edgeAwakened}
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
      <AnimatePresence>
        {selected && footer && (
          <m.div
            key="node-footer"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ type: "spring", stiffness: 480, damping: 32, mass: 0.6 }}
          >
            {footer}
          </m.div>
        )}
      </AnimatePresence>
    </section>
  );
}

import { Handle, NodeToolbar, Position } from "@xyflow/react";
import { Check, Copy, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { GENE_KINDS, inputs, NODE_META } from "@core/graph.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface NodeFrameProps {
  node: CanvasNode;
  selected: boolean;
  /** Optional subtitle appended to the minimal floating header label */
  subtitle?: string;
  /** Node-specific primary actions shown inside the Selected floating toolbar */
  toolbarActions?: ReactNode;
  /** Optional bottom metadata strip shown when Selected (FLORA state 3) */
  footer?: ReactNode;
  /** Custom action for the right-side hover/selected quick-extend (+) button */
  onQuickExtend?: () => void;
  quickExtendTitle?: string;
  /** Hide the right-side quick-extend button (e.g. terminal edit/export nodes) */
  hideQuickExtend?: boolean;
  children: ReactNode;
}

export function NodeFrame({
  node,
  selected,
  subtitle,
  toolbarActions,
  footer,
  onQuickExtend,
  quickExtendTitle = "快捷延展",
  hideQuickExtend = false,
  children,
}: NodeFrameProps) {
  const openEditor = useCanvasStore((s) => s.openEditor);
  const toggleGene = useCanvasStore((s) => s.toggleGene);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);

  const meta = NODE_META[node.kind];
  const isGene = GENE_KINDS.has(node.kind);
  const hasInput = inputs[node.kind].length > 0;
  const hasOutput = node.kind !== "export";

  return (
    <section
      data-board-id={node.kind === "style" ? node.id : undefined}
      data-node-card
      onDoubleClick={(e) => {
        e.stopPropagation();
        openEditor(node.id);
      }}
      style={{ width: node.width }}
      className={`group relative transition-opacity duration-200 ${
        node.disabled ? "opacity-45 saturate-50 hover:opacity-75" : ""
      }`}
    >
      {/* STATE 3 (Selected): React Flow NodeToolbar floating above the node */}
      <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
        <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-xl border border-line-strong px-1.5 py-1 text-[11.5px] font-medium text-ink">
          {toolbarActions}

          {isGene && (
            <button
              type="button"
              onClick={() => toggleGene(node.id)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition ${
                node.disabled
                  ? "text-muted hover:bg-surface-2 hover:text-ink"
                  : "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              }`}
            >
              <Check className="h-3 w-3" />
              {node.disabled ? "已暂停" : "参与探索"}
            </button>
          )}

          {(toolbarActions || isGene) && <span className="mx-0.5 h-3.5 w-px bg-line-strong" />}

          <button
            type="button"
            onClick={() => openEditor(node.id)}
            aria-label={`编辑「${meta.label}」节点`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
          >
            编辑
          </button>

          <button
            type="button"
            onClick={() => duplicateNode(node.id)}
            title="复制节点"
            aria-label="复制节点"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Copy className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={deleteSelected}
            title="删除节点"
            aria-label="删除节点"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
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
          <span className="truncate text-[11.5px] font-medium text-muted group-hover:text-ink-2">
            {meta.label}
            {subtitle ? ` · ${subtitle}` : ""}
          </span>
          {node.status === "running" && (
            <span className="shrink-0 rounded-full bg-accent/20 px-1.5 py-0.5 text-[10px] font-medium text-accent-bright">
              推演中…
            </span>
          )}
          {node.stale && node.status !== "running" && (
            <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
              待更新
            </span>
          )}
        </div>

        {/* STATE 2 (Hover): subtle ... menu button appears */}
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
      </div>

      {/* Content-First Minimal Card Body */}
      <div className="relative">
        {/* Left Target Handle (drag-to-connect input socket) */}
        {hasInput && (
          <Handle
            type="target"
            position={Position.Left}
            className={`altera-handle !-left-1.5 ${
              selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          />
        )}

        <div
          className={`altera-card-shadow relative overflow-hidden rounded-2xl border bg-surface transition-[border-color,box-shadow] duration-200 ${
            selected
              ? "border-accent-bright ring-2 ring-accent/25"
              : "border-line group-hover:border-line-strong"
          }`}
        >
          {children}
        </div>

        {/* Right Source Handle (drag-to-connect output socket) */}
        {hasOutput && (
          <Handle
            type="source"
            position={Position.Right}
            className={`altera-handle !-right-1.5 ${
              selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          />
        )}

        {/* STATE 2 & 3 (Hover/Selected): FLORA quick-extend + button offset beside right socket */}
        {!hideQuickExtend && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onQuickExtend) onQuickExtend();
              else openEditor(node.id);
            }}
            title={quickExtendTitle}
            aria-label={quickExtendTitle}
            className={`nodrag nopan absolute top-1/2 -right-8 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-line-strong bg-surface text-muted shadow-md transition-all duration-150 hover:scale-110 hover:border-accent-bright hover:bg-accent hover:text-white ${
              selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* STATE 3 (Selected): Subtle bottom metadata / swatch strip */}
      {selected && footer}
    </section>
  );
}

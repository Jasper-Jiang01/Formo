import {
  Bookmark,
  Box,
  FileText,
  Image,
  LayoutGrid,
  Layers,
  Palette,
  Pencil,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { AUX_KINDS, CORE_KINDS, NODE_META } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const KIND_ICON: Record<Kind, typeof Image> = {
  asset: Image,
  brief: FileText,
  palette: Palette,
  layout: LayoutGrid,
  style: Box,
  generate: Sparkles,
  edit: Pencil,
  export: Layers,
};

export function LeftRail() {
  const drawerOpen = useCanvasStore((s) => s.drawerOpen);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const addNode = useCanvasStore((s) => s.addNode);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);

  const renderGroup = (title: string, kinds: Kind[]) => (
    <div className="mt-3.5">
      <div className="mb-1 px-1 text-[10.5px] font-semibold tracking-wider text-muted uppercase">
        {title}
      </div>
      <div className="flex flex-col gap-0.5">
        {kinds.map((k) => {
          const meta = NODE_META[k];
          const Icon = KIND_ICON[k];
          return (
            <button
              key={k}
              onClick={() => addNode(k)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-surface-2"
            >
              <span
                className="grid h-6 w-6 shrink-0 place-items-center rounded-lg"
                style={{
                  background: `color-mix(in srgb, ${meta.color} 15%, transparent)`,
                  color: meta.color,
                }}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink">{meta.label}</span>
                <span className="block truncate text-[11px] text-muted">{meta.tip}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* FLORA-style Floating Vertical Icon Dock */}
      <nav className="altera-glass fixed top-1/2 left-3.5 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-2xl border border-line-strong p-1.5">
        <Tooltip label="添加节点" side="right">
          <button
            onClick={() => toggleDrawer()}
            aria-label="添加节点"
            className={`grid h-9 w-9 place-items-center rounded-xl transition ${
              drawerOpen
                ? "bg-accent text-white shadow-[0_0_12px_rgba(124,98,255,0.45)]"
                : "bg-accent/15 text-accent-bright hover:bg-accent/25"
            }`}
          >
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>

        <Tooltip label="新增参考图片" side="right">
          <button
            onClick={() => addNode("asset")}
            aria-label="新增参考图片"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Image className="h-4 w-4" />
          </button>
        </Tooltip>

        <Tooltip label="新增情绪板" side="right">
          <button
            onClick={() => addNode("style")}
            aria-label="新增情绪板"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Sparkles className="h-4 w-4" />
          </button>
        </Tooltip>

        <Tooltip label="导出 .altera.json 配方收藏" side="right">
          <button
            onClick={exportRecipe}
            aria-label="收藏配方"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Bookmark className="h-4 w-4" />
          </button>
        </Tooltip>
      </nav>

      {/* Floating Node Picker Popover */}
      {drawerOpen && (
        <aside className="altera-glass fixed top-1/2 left-[68px] z-30 max-h-[74vh] w-[268px] -translate-y-1/2 overflow-y-auto rounded-2xl border border-line-strong p-3.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13.5px] font-semibold text-ink">添加节点</h2>
            <button
              onClick={() => toggleDrawer(false)}
              aria-label="关闭节点面板"
              className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {renderGroup("核心节点", CORE_KINDS)}
          {renderGroup("辅助节点", AUX_KINDS)}
        </aside>
      )}
    </>
  );
}

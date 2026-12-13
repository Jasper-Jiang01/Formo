import {
  Bookmark,
  Box,
  FileText,
  Hand,
  Image,
  LayoutGrid,
  Layers,
  MousePointer2,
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
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setToolMode = useCanvasStore((s) => s.setToolMode);

  const renderGroup = (title: string, kinds: Kind[]) => (
    <div className="mt-3.5">
      <div className="mb-1.5 px-1.5 text-[11px] font-medium tracking-wider text-muted uppercase">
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
              className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-fill-hover"
            >
              <span
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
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
      {/* FLORA-style Vertical Floating Tool Rail */}
      <nav className="altera-glass fixed top-1/2 left-2.5 z-20 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-[20px] border border-line p-1">
        <Tooltip label="添加节点" side="right">
          <button
            onClick={() => toggleDrawer()}
            aria-label="添加节点"
            className={`mb-0.5 grid h-10 w-10 place-items-center rounded-2xl transition ${
              drawerOpen
                ? "bg-primary text-primary-foreground ring-2 ring-primary/30"
                : "bg-primary text-primary-foreground hover:opacity-90"
            }`}
          >
            <Plus className="h-5 w-5 stroke-[2.2]" />
          </button>
        </Tooltip>

        <Tooltip label="新增参考图片" side="right">
          <button
            onClick={() => addNode("asset")}
            aria-label="新增参考图片"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Image className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <Tooltip label="新增情绪板" side="right">
          <button
            onClick={() => addNode("style")}
            aria-label="新增情绪板"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Sparkles className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <span className="my-0.5 h-px w-5 bg-line" />

        <Tooltip label="选择模式" side="right">
          <button
            onClick={() => setToolMode("select")}
            aria-label="选择模式"
            className={`grid h-10 w-10 place-items-center rounded-2xl transition ${
              toolMode === "select"
                ? "bg-fill-selected text-ink"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <MousePointer2 className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <Tooltip label="平移画布" side="right">
          <button
            onClick={() => setToolMode("pan")}
            aria-label="平移画布"
            className={`grid h-10 w-10 place-items-center rounded-2xl transition ${
              toolMode === "pan"
                ? "bg-fill-selected text-ink"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Hand className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <span className="my-0.5 h-px w-5 bg-line" />

        <Tooltip label="导出 .altera.json 配方收藏" side="right">
          <button
            onClick={exportRecipe}
            aria-label="收藏配方"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Bookmark className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>
      </nav>

      {/* Floating Node Picker Popover */}
      {drawerOpen && (
        <aside className="altera-glass fixed top-1/2 left-[66px] z-30 max-h-[74vh] w-[272px] -translate-y-1/2 overflow-y-auto rounded-2xl border border-line p-3.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13.5px] font-medium text-ink">添加节点</h2>
            <button
              onClick={() => toggleDrawer(false)}
              aria-label="关闭节点面板"
              className="grid h-7 w-7 place-items-center rounded-xl text-muted transition hover:bg-fill-hover hover:text-ink"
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

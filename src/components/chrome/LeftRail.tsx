import {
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
    <div className="mt-4">
      <div className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
        {title}
      </div>
      <div className="flex flex-col gap-1">
        {kinds.map((k) => {
          const meta = NODE_META[k];
          const Icon = KIND_ICON[k];
          return (
            <button
              key={k}
              onClick={() => addNode(k)}
              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-accent/15"
            >
              <span
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
                style={{
                  background: `color-mix(in srgb, ${meta.color} 18%, #181a22)`,
                  color: meta.color,
                  boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${meta.color} 32%, transparent)`,
                }}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink">{meta.label}</span>
                <span className="block truncate text-[11.5px] text-muted">{meta.tip}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <nav className="fixed top-[52px] bottom-0 left-0 z-20 flex w-[54px] flex-col items-center gap-2 border-r border-line bg-[#171921]/90 py-3 backdrop-blur-xl">
        <Tooltip label="添加节点（4 核心 + 3 辅助）" side="right">
          <button
            onClick={() => toggleDrawer()}
            className={`grid h-9 w-9 place-items-center rounded-xl transition ${
              drawerOpen
                ? "bg-accent text-white shadow-[0_0_14px_rgba(124,98,255,0.45)]"
                : "bg-accent/18 text-[#c8beff] ring-1 ring-accent/30 hover:bg-accent/30 hover:text-white"
            }`}
          >
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>

        <Tooltip label="导出 .altera.json 配方" side="right">
          <button
            onClick={exportRecipe}
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-white/10 hover:text-white"
          >
            <Layers className="h-4 w-4" />
          </button>
        </Tooltip>
      </nav>

      {drawerOpen && (
        <aside className="fixed top-[52px] bottom-0 left-[54px] z-20 w-[292px] overflow-y-auto border-r border-line-strong bg-[#181a23]/95 p-4 shadow-2xl backdrop-blur-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-white">添加节点</h2>
            <button
              onClick={() => toggleDrawer(false)}
              className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1 text-xs text-muted">4 个核心节点即可跑通探索，辅助节点按需添加。</p>

          {renderGroup("核心节点", CORE_KINDS)}
          {renderGroup("辅助节点", AUX_KINDS)}

          <div className="mt-4 rounded-xl border border-line bg-well p-2.5 text-[11.5px] leading-relaxed text-muted">
            导出已整合至顶栏与编辑卡，不再要求画布末尾必须连接导出节点。
          </div>
        </aside>
      )}
    </>
  );
}

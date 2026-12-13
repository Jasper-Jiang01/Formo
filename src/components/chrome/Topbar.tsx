import { CloudCheck, Download, Maximize2, Redo2, RotateCcw, Undo2 } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface TopbarProps {
  onFit: () => void;
}

export function Topbar({ onFit }: TopbarProps) {
  const projectName = useCanvasStore((s) => s.projectName);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);
  const resetExample = useCanvasStore((s) => s.resetExample);

  return (
    <header className="relative z-20 flex h-[52px] items-center gap-2 border-b border-line bg-[#171921]/90 px-4 backdrop-blur-xl">
      <div className="flex items-center gap-2.5 pr-1">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-gradient-to-br from-[#7c5cff] to-[#4e35d8] text-xs font-bold text-white shadow-[0_0_14px_rgba(124,98,255,0.45)]">
          A
        </span>
        <span className="text-[15.5px] font-bold tracking-tight text-white">Altera</span>
      </div>

      <span className="mx-1 h-4 w-px bg-line-strong" />

      <span className="rounded-lg px-2.5 py-1 text-sm font-semibold text-ink">
        {projectName}
      </span>

      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 text-xs text-muted">
        <CloudCheck className="h-3.5 w-3.5 text-emerald-400" />
        Local-First · Vite V1
      </span>

      <div className="flex-1" />

      <Tooltip label="撤销 ⌘Z">
        <button
          onClick={undo}
          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
        >
          <Undo2 className="h-4 w-4" />
        </button>
      </Tooltip>

      <Tooltip label="重做 ⇧⌘Z">
        <button
          onClick={redo}
          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
        >
          <Redo2 className="h-4 w-4" />
        </button>
      </Tooltip>

      <Tooltip label="适应视野 F">
        <button
          onClick={onFit}
          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </Tooltip>

      <Tooltip label="重置 3 方向示例">
        <button
          onClick={resetExample}
          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </Tooltip>

      <button
        onClick={exportRecipe}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 px-3 text-xs font-semibold text-ink-2 transition hover:border-accent-bright/60 hover:bg-[#292d3d] hover:text-white"
      >
        <Download className="h-3.5 w-3.5" />
        导出配方
      </button>

      <div className="grid h-8 w-8 place-items-center rounded-full border border-accent/40 bg-accent/20 text-xs font-bold text-[#c8beff]">
        J
      </div>
    </header>
  );
}

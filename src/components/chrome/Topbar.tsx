import {
  ChevronDown,
  Cpu,
  Download,
  Maximize2,
  Moon,
  Redo2,
  RotateCcw,
  Sun,
  Undo2,
} from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface TopbarProps {
  onFit: () => void;
}

export function Topbar({ onFit }: TopbarProps) {
  const projectName = useCanvasStore((s) => s.projectName);
  const nodes = useCanvasStore((s) => s.nodes);
  const theme = useCanvasStore((s) => s.theme);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const resetExample = useCanvasStore((s) => s.resetExample);

  const handleExportImage = () => {
    const target =
      nodes.find((n) => n.kind === "edit" && n.artwork) ||
      nodes.find((n) => n.kind === "generate" && n.directions?.length);
    if (target) void exportNodeImage(target.id, "png");
  };

  return (
    <header className="altera-glass fixed top-0 right-0 left-0 z-30 flex h-12 items-center gap-1.5 border-b border-line px-3.5">
      <div className="flex items-center gap-2 pr-1">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-gradient-to-br from-[#7c5cff] to-[#4e35d8] text-xs font-bold text-white shadow-[0_0_12px_rgba(124,98,255,0.4)]">
          A
        </span>
        <span className="text-[14.5px] font-semibold tracking-tight text-ink">Altera</span>
      </div>

      <span className="text-muted/50">/</span>

      <button
        onClick={resetExample}
        title="点击重置示例画布"
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13.5px] font-medium text-ink transition hover:bg-surface-2"
      >
        {projectName}
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </button>

      <div className="flex-1" />

      <Tooltip label="撤销 ⌘Z">
        <button
          onClick={undo}
          aria-label="撤销"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip label="重做 ⇧⌘Z">
        <button
          onClick={redo}
          aria-label="重做"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip label="适应视野 F">
        <button
          onClick={onFit}
          aria-label="适应视野"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip label={theme === "dark" ? "切换浅色主题" : "切换暗色主题"}>
        <button
          onClick={toggleTheme}
          aria-label="切换主题"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </Tooltip>

      <Tooltip label="重置示例">
        <button
          onClick={resetExample}
          aria-label="重置示例"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip label={aiConfig.enabled ? `BYOK 已启用 · ${aiConfig.model}` : "配置 BYOK / 本地模型"}>
        <button
          onClick={() => setSettingsOpen(true)}
          aria-label="模型配置"
          className="relative ml-1 inline-flex h-7 items-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-xs font-medium text-ink transition hover:border-accent-bright/60 hover:text-accent-bright"
        >
          <Cpu className="h-3.5 w-3.5" />
          模型
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              aiConfig.enabled ? "bg-emerald-400 shadow-[0_0_6px_#34d399]" : "bg-muted/50"
            }`}
          />
        </button>
      </Tooltip>

      <button
        onClick={handleExportImage}
        className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-xs font-medium text-ink transition hover:border-accent-bright/60 hover:text-accent-bright"
      >
        <Download className="h-3.5 w-3.5" />
        导出
      </button>

      <div className="ml-1 grid h-7 w-7 place-items-center rounded-full border border-accent/35 bg-accent/15 text-xs font-semibold text-accent-bright">
        J
      </div>
    </header>
  );
}

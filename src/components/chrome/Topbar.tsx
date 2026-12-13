import {
  ChevronDown,
  Cpu,
  Download,
  Maximize2,
  MoreHorizontal,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface TopbarProps {
  onFit: () => void;
}

function BrandEmblem() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 text-ink"
    >
      <circle cx="10" cy="5.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="14.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
      <circle cx="10" cy="14.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="5.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
    </svg>
  );
}

export function Topbar({ onFit }: TopbarProps) {
  const projectName = useCanvasStore((s) => s.projectName);
  const nodes = useCanvasStore((s) => s.nodes);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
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
    <>
      {/* FLORA-style Top-Left Floating Project Header */}
      <div className="pointer-events-auto fixed top-2.5 left-2.5 z-30 flex items-start gap-1.5">
        <button
          onClick={onFit}
          title="回到画布全景"
          aria-label="Altera 首页"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl transition hover:bg-fill-hover"
        >
          <BrandEmblem />
        </button>

        <div className="flex flex-col">
          <div className="flex h-8 items-center gap-0.5">
            <button
              onClick={resetExample}
              title="点击重置示例画布"
              className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[14px] font-medium tracking-tight text-ink transition hover:bg-fill-hover"
            >
              {projectName}
            </button>
            <Tooltip label="重置示例画布" side="bottom">
              <button
                onClick={resetExample}
                aria-label="项目菜单"
                className="grid h-7 w-7 place-items-center rounded-xl text-muted transition hover:bg-fill-hover hover:text-ink"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
          <span className="-mt-1 px-1.5 text-[11.5px] text-muted">
            Altera · 灵感探索工作台
          </span>
        </div>
      </div>

      {/* FLORA-style Top-Right Floating Tools Pill */}
      <header className="altera-glass fixed top-2.5 right-2.5 z-30 flex items-center gap-0.5 rounded-[20px] border border-line p-1">
        <Tooltip label="撤销 ⌘Z">
          <button
            onClick={undo}
            aria-label="撤销"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Undo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <Tooltip label="重做 ⇧⌘Z">
          <button
            onClick={redo}
            aria-label="重做"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Redo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <Tooltip label="适应视野 F">
          <button
            onClick={onFit}
            aria-label="适应视野"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Maximize2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <Tooltip label="重置示例">
          <button
            onClick={resetExample}
            aria-label="重置示例"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <RotateCcw className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <span className="mx-1 h-5 w-px bg-line" />

        <Tooltip label={aiConfig.enabled ? `BYOK 已启用 · ${aiConfig.model}` : "配置 BYOK / 本地模型"}>
          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="模型配置"
            className="inline-flex h-9 items-center gap-1.5 rounded-2xl border border-line bg-floating-control px-3 text-[13px] font-normal text-ink transition hover:bg-floating-control-hover"
          >
            <Cpu className="h-3.5 w-3.5 text-ink-2" />
            <span>模型</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                aiConfig.enabled ? "bg-jade shadow-[0_0_6px_var(--al-jade)]" : "bg-muted/60"
              }`}
            />
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </button>
        </Tooltip>

        <button
          onClick={handleExportImage}
          className="ml-0.5 inline-flex h-9 items-center gap-1.5 rounded-2xl bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
        >
          <Download className="h-3.5 w-3.5" />
          导出
        </button>
      </header>
    </>
  );
}

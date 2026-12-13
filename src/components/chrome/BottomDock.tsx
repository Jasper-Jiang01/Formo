import { ArrowUp, Hand, Minus, MousePointer2, Plus, Sparkles } from "lucide-react";
import { useState, type FormEvent } from "react";
import { NODE_META } from "@core/graph.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface BottomDockProps {
  onFit: () => void;
}

export function BottomDock({ onFit }: BottomDockProps) {
  const [phrase, setPhrase] = useState("");
  const scale = useCanvasStore((s) => s.scale);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const zoomBy = useCanvasStore((s) => s.zoomBy);
  const nodes = useCanvasStore((s) => s.nodes);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const quickExploreFromPrompt = useCanvasStore((s) => s.quickExploreFromPrompt);

  const selectedNode =
    selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

  const placeholder =
    selectedNode?.kind === "edit"
      ? "针对「编辑」节点局部微调，如：把按钮改成橙色 / 标题改成「夏日夜航」…"
      : selectedNode?.kind === "generate"
        ? "针对「探索」节点补充要求，重新发散 3 个方向…"
        : "输入你的想法，直接开启灵感探索…";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!phrase.trim()) return;
    quickExploreFromPrompt(phrase);
    setPhrase("");
  };

  return (
    <>
      {/* Bottom Left: Select / Pan */}
      <div className="altera-glass fixed bottom-4 left-4 z-20 flex items-center gap-0.5 rounded-xl border border-line-strong p-1">
        <button
          onClick={() => setToolMode("select")}
          title="选择模式"
          aria-label="选择模式"
          className={`grid h-7 w-7 place-items-center rounded-lg transition ${
            toolMode === "select"
              ? "bg-accent/20 text-accent-bright"
              : "text-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <MousePointer2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setToolMode("pan")}
          title="平移画布"
          aria-label="平移画布"
          className={`grid h-7 w-7 place-items-center rounded-lg transition ${
            toolMode === "pan"
              ? "bg-accent/20 text-accent-bright"
              : "text-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <Hand className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Bottom Center: Context-Aware Dynamic AI Input */}
      <form
        onSubmit={handleSubmit}
        className="altera-glass fixed bottom-4 left-1/2 z-20 flex w-[min(560px,54vw)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-line-strong p-1.5 transition focus-within:border-accent-bright focus-within:ring-2 focus-within:ring-accent/20"
      >
        {selectedNode ? (
          <span
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11.5px] font-medium"
            style={{
              background: `color-mix(in srgb, ${NODE_META[selectedNode.kind].color} 15%, transparent)`,
              color: NODE_META[selectedNode.kind].color,
            }}
          >
            <Sparkles className="h-3 w-3" />
            {NODE_META[selectedNode.kind].label}
          </span>
        ) : (
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl text-accent-bright">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
        )}
        <input
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-muted/80 focus:outline-none"
        />
        <button
          type="submit"
          aria-label="发送指令"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-[#8369ff] to-[#6346ee] text-white shadow-[0_2px_10px_rgba(114,86,255,0.4)] transition hover:from-[#917aff] hover:to-[#6e52f5]"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>

      {/* Bottom Right: Compact Zoom Capsule */}
      <div className="altera-glass fixed right-4 bottom-4 z-20 flex items-center gap-0.5 rounded-xl border border-line-strong p-1">
        <button
          onClick={() => zoomBy(1 / 1.15)}
          aria-label="缩小"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onFit}
          title="适应视野"
          className="h-7 rounded-lg px-2 text-xs font-medium tabular-nums text-ink-2 transition hover:bg-surface-2 hover:text-ink"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={() => zoomBy(1.15)}
          aria-label="放大"
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );
}

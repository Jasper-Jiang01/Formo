import { ArrowUp, Bookmark, Minus, Plus, Sparkles } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface BottomDockProps {
  onFit: () => void;
}

export function BottomDock({ onFit }: BottomDockProps) {
  const [phrase, setPhrase] = useState("");
  const scale = useCanvasStore((s) => s.scale);
  const zoomBy = useCanvasStore((s) => s.zoomBy);
  const quickExploreFromPrompt = useCanvasStore((s) => s.quickExploreFromPrompt);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!phrase.trim()) return;
    quickExploreFromPrompt(phrase);
    setPhrase("");
  };

  return (
    <>
      <div className="fixed bottom-4 left-[72px] z-20 flex items-center gap-1 rounded-xl border border-line-strong bg-[#171921]/90 p-1 shadow-2xl backdrop-blur-xl">
        <button
          onClick={() => zoomBy(1 / 1.15)}
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
          title="缩小"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onFit}
          className="h-7 rounded-lg px-2 text-xs font-semibold tabular-nums text-ink-2 transition hover:bg-white/10 hover:text-white"
          title="适应视野"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={() => zoomBy(1.15)}
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
          title="放大"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="fixed bottom-4 left-[calc(50%+27px)] z-20 flex w-[min(640px,50vw)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-accent/35 bg-[#181b24]/92 p-1.5 shadow-2xl backdrop-blur-2xl transition focus-within:border-accent-bright focus-within:ring-2 focus-within:ring-accent/25"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-accent-bright">
          <Sparkles className="h-4 w-4" />
        </span>
        <input
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          placeholder="输入一句话想法，自动建立需求与 3 个探索方向…"
          className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-[#6d7591] focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#8369ff] to-[#6346ee] px-4 text-xs font-semibold text-white shadow-[0_2px_12px_rgba(114,86,255,0.45)] transition hover:from-[#917aff] hover:to-[#6e52f5]"
        >
          <ArrowUp className="h-3.5 w-3.5" />
          直接探索
        </button>
      </form>

      <button
        onClick={exportRecipe}
        className="fixed right-4 bottom-4 z-20 inline-flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-[#171921]/90 px-3.5 text-xs font-medium text-ink-2 shadow-2xl backdrop-blur-xl transition hover:border-accent-bright/60 hover:bg-surface-2 hover:text-white"
      >
        <Bookmark className="h-3.5 w-3.5" />
        存为 .altera.json
      </button>
    </>
  );
}

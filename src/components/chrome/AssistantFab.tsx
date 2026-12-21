import { ChevronDown, LoaderCircle, Sparkles } from "lucide-react";
import type { PointerEvent } from "react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import "./assistant-fab.css";

interface AssistantFabProps {
  open: boolean;
  running: boolean;
  onToggle: () => void;
}

function followPointer({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLButtonElement>) {
  if (pointerType === "touch") return;
  const rect = currentTarget.getBoundingClientRect();
  // Normalized coordinates keep tracking independent of the pill's responsive size.
  currentTarget.style.setProperty("--aim-x", String((clientX - rect.left) / rect.width - 0.5));
  currentTarget.style.setProperty("--aim-y", String((clientY - rect.top) / rect.height - 0.5));
}

export function AssistantFab({ open, running, onToggle }: AssistantFabProps) {
  const Icon = open ? ChevronDown : running ? LoaderCircle : Sparkles;
  const idle = !open && !running;
  return (
    <Tooltip
      label={open ? "收起助手面板" : "快捷键"}
      shortcut={open ? undefined : "⌘ /"}
      side="top"
    >
      <button
        type="button"
        onClick={onToggle}
        onPointerMove={idle ? followPointer : undefined}
        onPointerLeave={({ currentTarget }) => {
          currentTarget.style.removeProperty("--aim-x");
          currentTarget.style.removeProperty("--aim-y");
        }}
        aria-label={open ? "收起助手面板" : "打开 AI 创意助手"}
        aria-expanded={open}
        aria-keyshortcuts="Meta+/ Control+/"
        className={`${idle ? "assistant-fab-ready" : ""} inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border text-[13px] font-semibold shadow-lg transition-colors lg:h-11 ${
          open
            ? "altera-glass w-10 border-node-border text-ink hover:bg-surface-2 lg:w-11"
            : "border-transparent bg-primary px-4 text-primary-foreground hover:opacity-92 lg:px-5"
        }`}
      >
        {idle && <span className="assistant-shimmer" aria-hidden="true" />}
        <span aria-hidden="true" className="assistant-symbol">
          <Icon size={18} className={running && !open ? "motion-safe:animate-spin" : undefined} />
        </span>
        {!open && <span>AI 创意助手</span>}
      </button>
    </Tooltip>
  );
}

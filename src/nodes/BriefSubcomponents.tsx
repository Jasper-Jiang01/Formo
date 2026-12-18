import * as Popover from "@radix-ui/react-popover";
import {
  AlignLeft,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  History,
  Loader2,
  Lock,
  MoreHorizontal,
  Paperclip,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import type { BriefAiSuggestion, CanvasNode } from "@core/types.ts";

type BriefDocument = NonNullable<CanvasNode["document"]>;

const DOC_BADGE_STYLE = {
  md: "bg-[#1b2d47] text-[#60a5fa]",
  pdf: "bg-[#3b1d22] text-[#f87171]",
  txt: "bg-surface-2 text-ink-2",
} as const;

export function BriefToolbar({
  isBusy,
  hasContent,
  hasText,
  hasOriginalText,
  polishOpen,
  moreOpen,
  onPolishOpenChange,
  onMoreOpenChange,
  onOrganize,
  onPolish,
  onLockCurrent,
  onHistory,
  onDuplicate,
  onSave,
  onAttachDoc,
  onClear,
  onDelete,
}: {
  isBusy: boolean;
  hasContent: boolean;
  hasText: boolean;
  hasOriginalText: boolean;
  polishOpen: boolean;
  moreOpen: boolean;
  onPolishOpenChange: (open: boolean) => void;
  onMoreOpenChange: (open: boolean) => void;
  onOrganize: () => void;
  onPolish: (style: BriefPolishStyle) => void;
  onLockCurrent: () => void;
  onHistory: () => void;
  onDuplicate: () => void;
  onSave: () => void;
  onAttachDoc: () => void;
  onClear: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-full border border-white/10 px-2 py-1 text-[12px] font-normal text-ink shadow-xl">
      <button
        type="button"
        disabled={isBusy || !hasContent}
        onClick={onOrganize}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08] disabled:opacity-45"
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-bright" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
        )}
        AI 整理
      </button>

      <Popover.Root open={polishOpen} onOpenChange={onPolishOpenChange}>
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={isBusy || !hasText}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink disabled:opacity-45"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            润色
            <ChevronDown className="h-3 w-3 text-muted" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={8}
            className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
          >
            <button
              type="button"
              onClick={() => onPolish("concise")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              精简提炼
            </button>
            <button
              type="button"
              onClick={() => onPolish("vivid")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              强化画面感
            </button>
            <button
              type="button"
              onClick={() => onPolish("structured")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              结构化分点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <span className="mx-1 h-3.5 w-px bg-white/15" />

      <button
        type="button"
        onClick={onLockCurrent}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Lock className="h-3.5 w-3.5" />
        锁定
      </button>

      <button
        type="button"
        onClick={onHistory}
        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 transition ${
          hasOriginalText
            ? "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
            : "text-muted hover:bg-white/[0.08]"
        }`}
      >
        <History className="h-3.5 w-3.5" />
        历史
      </button>

      <span className="mx-1 h-3.5 w-px bg-white/15" />

      <button
        type="button"
        onClick={onDuplicate}
        title="复制节点"
        aria-label="复制节点"
        className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onSave}
        title="保存需求"
        aria-label="保存需求"
        className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Bookmark className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={onMoreOpenChange}>
        <Popover.Trigger asChild>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={8}
            align="end"
            className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
          >
            <button
              type="button"
              onClick={() => {
                onMoreOpenChange(false);
                onAttachDoc();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <Paperclip className="h-3.5 w-3.5 text-muted" />
              添加文档
            </button>
            <button
              type="button"
              onClick={() => {
                onMoreOpenChange(false);
                onClear();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <RotateCcw className="h-3.5 w-3.5 text-muted" />
              清空内容
            </button>
            <button
              type="button"
              onClick={() => {
                onMoreOpenChange(false);
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 transition hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除节点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export function BriefSuggestionView({
  suggestion,
  onViewOriginal,
  onDismiss,
  onAdopt,
}: {
  suggestion: BriefAiSuggestion;
  onViewOriginal: () => void;
  onDismiss: () => void;
  onAdopt: () => void;
}) {
  return (
    <>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
            <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
            整理建议
          </span>
          <button
            type="button"
            onClick={onViewOriginal}
            className="nodrag nopan inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <AlignLeft className="h-3 w-3" />
            查看原文
          </button>
        </div>

        <p className="text-[13px] leading-[1.65] text-ink">{suggestion.text}</p>

        <div className="text-[11px] text-muted">{suggestion.sourceLabel}</div>
      </div>

      <div className="nodrag nopan mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 whitespace-nowrap rounded-lg px-2 py-1 text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          保留原文
        </button>
        <button
          type="button"
          onClick={onAdopt}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3.5 py-1.5 text-[12px] font-medium text-primary-foreground transition hover:opacity-90"
        >
          <Check className="h-3.5 w-3.5 shrink-0" />
          采用建议
        </button>
      </div>
    </>
  );
}

export function BriefDocumentCard({
  doc,
  onRemove,
}: {
  doc: BriefDocument;
  onRemove: () => void;
}) {
  return (
    <div className="nodrag nopan flex items-center gap-2.5 rounded-xl border border-line bg-well px-2.5 py-2">
      <span
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[10px] font-bold uppercase ${
          DOC_BADGE_STYLE[doc.ext]
        }`}
      >
        {doc.ext}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-medium text-ink">{doc.name}</div>
        {doc.status === "error" ? (
          <div className="text-[11px] text-amber-400">
            {doc.error || "未识别到文字"}
          </div>
        ) : (
          <div className="text-[11px] text-muted">
            已读取 ·{" "}
            {doc.ext === "pdf" && doc.pageCount
              ? `${doc.pageCount} 页`
              : `${doc.content.length} 字`}
            {(doc.charCount ?? 0) > doc.content.length && " · 仅使用前 " + doc.content.length + " 字"}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="移除文档"
        className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

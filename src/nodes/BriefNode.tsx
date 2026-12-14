import * as Popover from "@radix-ui/react-popover";
import {
  AlignLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Copy,
  FileUp,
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
import { memo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { briefContent, extractBriefFacts } from "@core/briefFacts.ts";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const DOC_BADGE_STYLE = {
  md: "bg-[#1b2d47] text-[#60a5fa]",
  pdf: "bg-[#3b1d22] text-[#f87171]",
  txt: "bg-surface-2 text-ink-2",
} as const;

export const BriefNode = memo(function BriefNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateBriefText = useCanvasStore((s) => s.updateBriefText);
  const attachBriefDocument = useCanvasStore((s) => s.attachBriefDocument);
  const removeBriefDocument = useCanvasStore((s) => s.removeBriefDocument);
  const organizeBrief = useCanvasStore((s) => s.organizeBrief);
  const adoptBriefSuggestion = useCanvasStore((s) => s.adoptBriefSuggestion);
  const dismissBriefSuggestion = useCanvasStore((s) => s.dismissBriefSuggestion);
  const restoreBriefOriginal = useCanvasStore((s) => s.restoreBriefOriginal);
  const lockBriefSnippet = useCanvasStore((s) => s.lockBriefSnippet);
  const unlockBriefSnippet = useCanvasStore((s) => s.unlockBriefSnippet);
  const polishBrief = useCanvasStore((s) => s.polishBrief);
  const startExploreFromBrief = useCanvasStore((s) => s.startExploreFromBrief);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const showToast = useCanvasStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [isDraggingDoc, setIsDraggingDoc] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [viewingOriginal, setViewingOriginal] = useState(false);
  const [polishOpen, setPolishOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const doc = node.document;
  const hasReadyDoc = Boolean(doc && doc.status === "ready");
  const hasDocError = Boolean(doc && doc.status === "error");
  const hasText = Boolean(node.text?.trim());
  const hasContent = hasText || hasReadyDoc;
  const isBusy = node.status === "running";
  const showSuggestionPreview = Boolean(node.aiSuggestion && !viewingOriginal);
  const lockedSnippets = node.lockedSnippets || [];
  const setBriefFact = useCanvasStore((s) => s.setBriefFact);
  const suggestions = extractBriefFacts(briefContent(node));
  const labels = { title: "标题", sub: "副标题", badge: "角标", cta: "按钮" };
  const fields = (Object.keys(labels) as (keyof typeof labels)[]).filter(
    (key) => node.lockedFacts?.[key] || suggestions[key],
  );

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void attachBriefDocument(node.id, file);
    e.target.value = "";
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingDoc) setIsDraggingDoc(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingDoc(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingDoc(false);
    void attachBriefDocument(node.id, file);
  };

  const syncSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    const raw = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    setSelectedSnippet(raw.length >= 2 ? raw : "");
  };

  const handleLockCurrent = () => {
    if (selectedSnippet) {
      lockBriefSnippet(node.id, selectedSnippet);
      setSelectedSnippet("");
      return;
    }
    const fallback = (node.title || node.text?.split(/[，,。；;\n]/)[0] || "").trim();
    if (fallback) {
      lockBriefSnippet(node.id, fallback.slice(0, 24));
    } else {
      showToast("先选中一段文字，再点击「锁定」");
    }
  };

  const handlePolish = (style: BriefPolishStyle) => {
    setPolishOpen(false);
    void polishBrief(node.id, style, selectedSnippet || undefined);
    setSelectedSnippet("");
  };

  const handleHistoryClick = () => {
    if (node.originalText !== undefined) {
      restoreBriefOriginal(node.id);
    } else {
      showToast("当前暂无可恢复的历史版本");
    }
  };

  const customToolbar = (
    <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-2xl border border-line px-1.5 py-1 text-[12px] font-normal text-ink">
      <button
        type="button"
        disabled={isBusy || !hasContent}
        onClick={() => {
          setViewingOriginal(false);
          void organizeBrief(node.id);
        }}
        className="inline-flex h-7 items-center gap-1.5 rounded-xl border border-line bg-fill-selected px-2.5 text-ink transition hover:bg-floating-control-hover disabled:opacity-45"
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-bright" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
        )}
        AI 整理
      </button>

      <Popover.Root open={polishOpen} onOpenChange={setPolishOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={isBusy || !hasText}
            className="inline-flex h-7 items-center gap-1 rounded-xl px-2.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-45"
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
              onClick={() => handlePolish("concise")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              精简提炼
            </button>
            <button
              type="button"
              onClick={() => handlePolish("vivid")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              强化画面感
            </button>
            <button
              type="button"
              onClick={() => handlePolish("structured")}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              结构化分点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <span className="mx-1 h-4 w-px bg-line" />

      <button
        type="button"
        onClick={handleLockCurrent}
        className="inline-flex h-7 items-center gap-1 rounded-xl px-2.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <Lock className="h-3.5 w-3.5" />
        锁定
      </button>

      <button
        type="button"
        onClick={handleHistoryClick}
        className={`inline-flex h-7 items-center gap-1 rounded-xl px-2.5 transition ${
          node.originalText !== undefined
            ? "text-ink-2 hover:bg-fill-hover hover:text-ink"
            : "text-muted hover:bg-fill-hover"
        }`}
      >
        <History className="h-3.5 w-3.5" />
        历史
      </button>

      <span className="mx-1 h-4 w-px bg-line" />

      <button
        type="button"
        onClick={() => duplicateNode(node.id)}
        title="复制节点"
        aria-label="复制节点"
        className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => {
          textareaRef.current?.focus();
          showToast("已保存当前需求");
        }}
        title="保存需求"
        aria-label="保存需求"
        className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <Bookmark className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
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
                setMoreOpen(false);
                triggerFilePicker();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <Paperclip className="h-3.5 w-3.5 text-muted" />
              添加文档
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                updateBriefText(node.id, "");
                removeBriefDocument(node.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <RotateCcw className="h-3.5 w-3.5 text-muted" />
              清空内容
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                deleteSelected();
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

  const headerRight =
    hasContent || node.savedAt ? (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted">
        <Cloud className="h-3 w-3" />
        已保存
      </span>
    ) : null;

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      headerRight={headerRight}
      customToolbar={customToolbar}
      disableEditDialog
      onQuickExtend={() => startExploreFromBrief(node.id)}
      quickExtendTitle="基于此需求开始探索"
    >
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex min-h-[212px] flex-col justify-between p-4 text-xs"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.pdf,.txt"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* STATE 03: Drag-over Document Dropzone */}
        {isDraggingDoc ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-accent-bright bg-[var(--al-accent-tint)] py-10 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent-bright">
              <FileUp className="h-5 w-5" />
            </span>
            <div>
              <div className="text-[13px] font-medium text-ink">松开以添加文档</div>
              <div className="mt-0.5 text-[11px] text-muted">支持 MD、PDF 和 TXT</div>
            </div>
          </div>
        ) : showSuggestionPreview && node.aiSuggestion ? (
          /* STATE 06: AI Organize Preview */
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                  <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
                  整理建议
                </span>
                <button
                  type="button"
                  onClick={() => setViewingOriginal(true)}
                  className="nodrag nopan inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  <AlignLeft className="h-3 w-3" />
                  查看原文
                </button>
              </div>

              <p className="text-[13px] leading-[1.65] text-ink">{node.aiSuggestion.text}</p>

              <div className="text-[11px] text-muted">{node.aiSuggestion.sourceLabel}</div>
            </div>

            <div className="nodrag nopan mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => {
                  setViewingOriginal(false);
                  dismissBriefSuggestion(node.id);
                }}
                className="shrink-0 whitespace-nowrap rounded-lg px-2 py-1 text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                保留原文
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewingOriginal(false);
                  adoptBriefSuggestion(node.id);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3.5 py-1.5 text-[12px] font-medium text-primary-foreground transition hover:opacity-90"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                采用建议
              </button>
            </div>
          </>
        ) : (
          /* STATES 01, 02, 04, 05, 07, 08, 09 */
          <>
            <div className="space-y-2.5">
              {/* Banner when temporarily viewing original while an AI suggestion is waiting */}
              {node.aiSuggestion && viewingOriginal && (
                <div className="nodrag nopan flex items-center justify-between rounded-xl border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-[11px]">
                  <span className="text-accent-bright">正在查看原文</span>
                  <button
                    type="button"
                    onClick={() => setViewingOriginal(false)}
                    className="font-medium text-ink underline-offset-2 hover:underline"
                  >
                    返回整理建议
                  </button>
                </div>
              )}

              {/* Embedded Document Card (States 04, 05, 09) */}
              {doc && (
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
                    onClick={() => removeBriefDocument(node.id)}
                    aria-label="移除文档"
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* STATE 09: Document Read Error Recovery Actions */}
              {hasDocError && !hasText ? (
                <div className="nodrag nopan space-y-2.5 pt-1">
                  <p className="text-[12px] text-ink-2">可以换一份文档，或直接粘贴文字。</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={triggerFilePicker}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-2.5 py-1.5 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      <RotateCcw className="h-3 w-3" />
                      更换文档
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeBriefDocument(node.id);
                        setTimeout(() => textareaRef.current?.focus(), 0);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-2.5 py-1.5 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      <AlignLeft className="h-3 w-3" />
                      输入文字
                    </button>
                  </div>
                </div>
              ) : (
                /* Editable Inline Brief Textarea (States 01, 02, 04, 05, 07, 08) */
                <textarea
                  ref={textareaRef}
                  value={node.text || ""}
                  onChange={(e) => updateBriefText(node.id, e.target.value)}
                  onSelect={syncSelection}
                  onKeyUp={syncSelection}
                  onMouseUp={syncSelection}
                  onContextMenu={(e) => {
                    syncSelection();
                    const el = textareaRef.current;
                    if (el && el.selectionEnd > el.selectionStart) {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  rows={doc ? 3 : 4}
                  placeholder={
                    doc ? "补充关键词或具体要求（可选）" : "写几个关键词，或把需求文档拖到这里..."
                  }
                  className="nodrag nopan w-full resize-none bg-transparent text-[13.5px] leading-[1.65] text-ink placeholder:text-muted/75 focus:outline-none"
                />
              )}

              {/* STATE 07: Text Selection Action Bar (Lock Original / Polish) */}
              {selectedSnippet && (
                <div className="nodrag nopan inline-flex items-center gap-1 rounded-xl border border-line-strong bg-well p-1 shadow-lg">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      lockBriefSnippet(node.id, selectedSnippet);
                      setSelectedSnippet("");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/18 px-2.5 py-1 text-[11.5px] font-medium text-accent-bright transition hover:bg-accent/28"
                  >
                    <Lock className="h-3 w-3" />
                    锁定原文
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handlePolish("concise")}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                  >
                    <Sparkles className="h-3 w-3" />
                    润色
                  </button>
                </div>
              )}

              {fields.length > 0 && !showSuggestionPreview && (
                <div className="nodrag nopan flex flex-wrap gap-1.5">
                  {fields.map((key) => {
                    const locked = node.lockedFacts?.[key];
                    const value = locked || suggestions[key];
                    const action = locked ? "解锁" : "锁定";
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={!!locked}
                        title={action + labels[key] + "「" + value + "」"}
                        onClick={() => setBriefFact(node.id, key, locked ? undefined : value)}
                        className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                          locked ? "border-accent/35 bg-accent/12 text-accent-bright" : "border-line text-ink-2"
                        }`}
                      >
                        {locked && <Lock className="h-3 w-3 shrink-0" />}
                        <span className="truncate">{labels[key]} · {value}</span>
                        <span className="shrink-0">{action}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* STATE 08 & Image 2: Locked Snippet Chips */}
              {lockedSnippets.length > 0 && (
                <div className="nodrag nopan flex flex-wrap gap-1.5 pt-0.5">
                  {lockedSnippets.map((snippet) => (
                    <span
                      key={snippet}
                      className="inline-flex max-w-full items-center gap-1 rounded-lg border border-accent/35 bg-accent/12 px-2 py-1 text-[11px] font-medium text-accent-bright"
                    >
                      <Lock className="h-3 w-3 shrink-0" />
                      <span className="truncate">{snippet}</span>
                      <button
                        type="button"
                        onClick={() => unlockBriefSnippet(node.id, snippet)}
                        aria-label={`移除锁定「${snippet}」`}
                        className="ml-0.5 rounded p-0.5 text-accent-bright/70 transition hover:bg-accent/20 hover:text-accent-bright"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* STATE 08: Adopted Suggestion Confirmation + Restore Original */}
              {node.adoptedSuggestion && (
                <div className="nodrag nopan flex items-center justify-between gap-2 pt-0.5 text-[11.5px]">
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-jade">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    已采用整理建议
                  </span>
                  {node.originalText !== undefined && (
                    <button
                      type="button"
                      onClick={() => restoreBriefOriginal(node.id)}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-muted transition hover:text-ink"
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" />
                      恢复原文
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Action Footer */}
            <div className="nodrag nopan mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  title="添加 MD / PDF / TXT 文档"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[12px] text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  {!hasReadyDoc && <span>添加文档</span>}
                </button>

                {hasDocError && !hasText ? (
                  <span className="shrink-0 whitespace-nowrap text-[11px] text-muted/70">
                    MD / PDF / TXT
                  </span>
                ) : hasContent ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setViewingOriginal(false);
                      void organizeBrief(node.id);
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[12px] text-muted transition hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-bright" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>AI 整理</span>
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                disabled={!hasContent || isBusy}
                onClick={() => startExploreFromBrief(node.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-[12.5px] font-medium transition ${
                  hasContent && !isBusy
                    ? "bg-primary text-primary-foreground hover:opacity-90"
                    : "cursor-not-allowed bg-surface-2 text-muted/70"
                }`}
              >
                <span>开始探索</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

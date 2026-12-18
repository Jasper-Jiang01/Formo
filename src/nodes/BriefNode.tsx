import {
  AlignLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  FileUp,
  Loader2,
  Lock,
  Paperclip,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { memo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { briefContent, editableFacts, extractBriefFacts, FACT_LABELS } from "@core/briefFacts.ts";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import { BriefDocumentCard, BriefSuggestionView, BriefToolbar } from "@/nodes/BriefSubcomponents.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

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
  const selectNode = useCanvasStore((s) => s.selectNode);
  const connectedGenId = useCanvasStore((s) => {
    const outIds = new Set(s.edges.filter((e) => e.from === node.id).map((e) => e.to));
    return s.nodes.find((n) => outIds.has(n.id) && n.kind === "generate")?.id;
  });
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
  const [editingFact, setEditingFact] = useState<keyof typeof labels | null>(null);
  const [factDraft, setFactDraft] = useState("");
  const [factsOpen, setFactsOpen] = useState(false);

  const doc = node.document;
  const hasReadyDoc = Boolean(doc && doc.status === "ready");
  const hasDocError = Boolean(doc && doc.status === "error");
  const hasText = Boolean(node.text?.trim());
  const hasContent = hasText || hasReadyDoc;
  const isBusy = node.status === "running";
  const showSuggestionPreview = Boolean(node.aiSuggestion && !viewingOriginal);
  const lockedSnippets = node.lockedSnippets || [];
  const setBriefFact = useCanvasStore((s) => s.setBriefFact);
  const lockBriefFacts = useCanvasStore((s) => s.lockBriefFacts);
  const legacy = Boolean(node.lockedFacts?.sub);
  const suggestions = (legacy ? extractBriefFacts : editableFacts)(briefContent(node));
  const labels = FACT_LABELS;
  const allFactKeys: (keyof typeof labels)[] = legacy
    ? ["title", "sub", "badge", "cta"]
    : ["title", "subtitle", "date", "time", "place", "price", "quota", "badge", "cta"];
  const fields = allFactKeys.filter(
    (key) => node.lockedFacts?.[key] || suggestions[key],
  );
  const missingFactKeys = allFactKeys.filter(
    (key) => !node.lockedFacts?.[key] && !suggestions[key],
  );
  const unlockedSuggestions = allFactKeys.filter(
    (key) => !node.lockedFacts?.[key] && Boolean(suggestions[key]),
  );
  const lockedFactKeys = allFactKeys.filter((key) => Boolean(node.lockedFacts?.[key]));
  const beginEditFact = (key: keyof typeof labels) => {
    setEditingFact(key);
    setFactDraft(node.lockedFacts?.[key] || suggestions[key] || "");
  };
  const commitEditFact = () => {
    if (!editingFact) return;
    const trimmed = factDraft.trim();
    setBriefFact(node.id, editingFact, trimmed || undefined);
    setEditingFact(null);
    setFactDraft("");
  };
  const lockAllSuggestions = () => lockBriefFacts(node.id);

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
    <BriefToolbar
      isBusy={isBusy}
      hasContent={hasContent}
      hasText={hasText}
      hasOriginalText={node.originalText !== undefined}
      polishOpen={polishOpen}
      moreOpen={moreOpen}
      onPolishOpenChange={setPolishOpen}
      onMoreOpenChange={setMoreOpen}
      onOrganize={() => {
        setViewingOriginal(false);
        void organizeBrief(node.id);
      }}
      onPolish={handlePolish}
      onLockCurrent={handleLockCurrent}
      onHistory={handleHistoryClick}
      onDuplicate={() => duplicateNode(node.id)}
      onSave={() => {
        textareaRef.current?.focus();
        showToast("已保存当前需求");
      }}
      onAttachDoc={triggerFilePicker}
      onClear={() => {
        updateBriefText(node.id, "");
        removeBriefDocument(node.id);
      }}
      onDelete={deleteSelected}
    />
  );

  const totalLockedCount = lockedFactKeys.length + lockedSnippets.length;
  const headerRight =
    totalLockedCount > 0 ? (
      <span className="text-[12px] font-medium text-muted">
        {totalLockedCount} 项锁定
      </span>
    ) : hasContent || node.savedAt ? (
      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-muted">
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
        className={`relative flex flex-col justify-between p-4 text-xs ${
          selected || !hasContent ? "min-h-[188px]" : "min-h-[112px]"
        }`}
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
          <BriefSuggestionView
            suggestion={node.aiSuggestion}
            onViewOriginal={() => setViewingOriginal(true)}
            onDismiss={() => {
              setViewingOriginal(false);
              dismissBriefSuggestion(node.id);
            }}
            onAdopt={() => {
              setViewingOriginal(false);
              adoptBriefSuggestion(node.id);
            }}
          />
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
                <BriefDocumentCard doc={doc} onRemove={() => removeBriefDocument(node.id)} />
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
                /* Editable Inline Brief Body (no title field needed) */
                <div className="space-y-1.5">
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
                    rows={doc ? 2 : 3}
                    placeholder={
                      doc ? "补充关键词或具体要求（可选）" : "描述你想设计的画面、用途或风格，或拖入文档…"
                    }
                    className="nodrag nopan w-full resize-none bg-transparent text-[13.5px] leading-[21px] text-ink placeholder:text-muted/65 focus:outline-none"
                  />
                </div>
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
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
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

              {/* Compact Locked Facts Pills (Figma 208:13192: bg-surface-2 rounded-[10px] h-[30px]) */}
              {hasContent && !showSuggestionPreview && !factsOpen && lockedFactKeys.length > 0 && (
                <div className="nodrag nopan flex flex-wrap gap-2 pt-1">
                  {lockedFactKeys.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFactsOpen(true)}
                      title={`已锁定${labels[key]}，点击展开编辑`}
                      className="inline-flex h-[30px] max-w-full items-center gap-1.5 rounded-[10px] bg-surface-2 px-2.5 text-[12px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                    >
                      <Lock className="h-3.5 w-3.5 shrink-0 text-muted" />
                      <span className="truncate">{node.lockedFacts?.[key]}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Expanded Required Facts Editor (only when user opens "必留信息") */}
              {hasContent && !showSuggestionPreview && factsOpen && (
                <div className="nodrag nopan space-y-1.5 rounded-xl border border-line/70 bg-well/40 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-medium text-muted">
                      必留信息
                    </span>
                    <div className="flex items-center gap-1.5">
                      {unlockedSuggestions.length > 0 && (
                        <button
                          type="button"
                          onClick={lockAllSuggestions}
                          className="inline-flex items-center gap-1 rounded-md bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-medium text-accent-bright transition hover:bg-accent/25"
                        >
                          <Lock className="h-2.5 w-2.5" />
                          全部锁定 ({unlockedSuggestions.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setFactsOpen(false);
                          setEditingFact(null);
                        }}
                        aria-label="收起必留信息"
                        className="rounded p-0.5 text-muted transition hover:bg-fill-hover hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {fields.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {fields.map((key) => {
                        const locked = node.lockedFacts?.[key];
                        const value = locked || suggestions[key];
                        const original = suggestions[key];
                        const changed = locked && original && locked.replace(/\s/g, "") !== original.replace(/\s/g, "");
                        const action = locked ? "解锁" : "锁定";
                        return (
                          <div
                            key={key}
                            className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                              locked ? "border-accent/35 bg-accent/12 text-accent-bright" : "border-line text-ink-2"
                            }`}
                          >
                            <button
                              type="button"
                              aria-pressed={!!locked}
                              title={action + labels[key] + "「" + value + "」"}
                              onClick={() => setBriefFact(node.id, key, locked ? undefined : value)}
                              className="inline-flex min-w-0 items-center gap-1 text-left"
                            >
                              {locked && <Lock className="h-3 w-3 shrink-0" />}
                              <span className="truncate">{labels[key]} · {value}</span>
                              {changed && (
                                <span className="shrink-0 text-ink" title={"需求原文为「" + original + "」，将优先使用已锁定值"}>
                                  与原文不同
                                </span>
                              )}
                              <span className="shrink-0 opacity-80">{action}</span>
                            </button>
                            <button
                              type="button"
                              title={`修改${labels[key]}`}
                              onClick={() => beginEditFact(key)}
                              className="ml-0.5 shrink-0 rounded px-1 text-[10px] text-muted transition hover:bg-fill-hover hover:text-ink"
                            >
                              改
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {missingFactKeys.length > 0 && editingFact === null && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] text-muted/80">补填：</span>
                      {missingFactKeys.map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => beginEditFact(key)}
                          className="rounded-md border border-dashed border-line px-1.5 py-0.5 text-[10.5px] text-muted transition hover:border-line-strong hover:text-ink"
                        >
                          + {labels[key]}
                        </button>
                      ))}
                    </div>
                  )}

                  {editingFact && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        commitEditFact();
                      }}
                      className="flex items-center gap-1.5 pt-0.5"
                    >
                      <span className="shrink-0 text-[10.5px] text-muted">{labels[editingFact]}</span>
                      <input
                        type="text"
                        autoFocus
                        value={factDraft}
                        onChange={(e) => setFactDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setEditingFact(null);
                            setFactDraft("");
                          }
                        }}
                        placeholder={`输入必留${labels[editingFact]}…`}
                        className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-[11.5px] text-ink placeholder:text-muted/70 focus:border-primary focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="h-7 shrink-0 rounded-lg bg-primary px-2 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                      >
                        锁定
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFact(null);
                          setFactDraft("");
                        }}
                        className="h-7 shrink-0 rounded-lg px-1.5 text-[11px] text-muted hover:text-ink"
                      >
                        取消
                      </button>
                    </form>
                  )}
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

            {/* Bottom Action Footer: clean resting note when unselected and has content */}
            {(selected || !hasContent || isBusy || factsOpen) && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="nodrag nopan mt-3.5 flex items-center justify-between gap-2 border-t border-line pt-2.5"
              >
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={triggerFilePicker}
                    title="添加 MD / PDF / TXT 文档"
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11.5px] text-muted transition hover:bg-fill-hover hover:text-ink"
                  >
                    <Paperclip className="h-3.5 w-3.5 shrink-0" />
                    {!hasReadyDoc && <span>附件</span>}
                  </button>

                  {hasContent && !hasDocError && (
                    <button
                      type="button"
                      onClick={() => setFactsOpen((v) => !v)}
                      className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11.5px] transition ${
                        factsOpen || lockedFactKeys.length > 0
                          ? "bg-accent/12 text-accent-bright"
                          : "text-muted hover:bg-fill-hover hover:text-ink"
                      }`}
                    >
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>
                        必留信息{lockedFactKeys.length > 0 ? ` (${lockedFactKeys.length})` : ""}
                      </span>
                    </button>
                  )}

                  {isBusy && (
                    <span className="inline-flex items-center gap-1 px-1.5 text-[11px] text-accent-bright">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      整理中…
                    </span>
                  )}
                </div>

                {connectedGenId !== undefined ? (
                  <button
                    type="button"
                    onClick={() => selectNode(connectedGenId)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-well px-2.5 text-[11.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <span>查看探索</span>
                    <ArrowRight className="h-3 w-3 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!hasContent || isBusy}
                    onClick={() => startExploreFromBrief(node.id)}
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[12px] font-medium transition ${
                      hasContent && !isBusy
                        ? "bg-primary text-primary-foreground hover:opacity-90"
                        : "cursor-not-allowed bg-surface-2 text-muted/70"
                    }`}
                  >
                    <span>开始探索</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </NodeFrame>
  );
});

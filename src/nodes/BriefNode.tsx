import { inspirationFields, inspirationText, rollInspiration, type Inspiration } from "@core/inspiration.ts";
import { ArrowLeft, Cloud, Dices, FileUp, Loader2, Lock, LockOpen, Sparkles } from "lucide-react";
import { memo, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ASSET_CARD_MIN_WIDTH } from "@core/assetTransforms.ts";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import { BriefDocumentCard, BriefToolbar } from "@/nodes/BriefSubcomponents.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const BriefNode = memo(function BriefNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateNode = useCanvasStore((s) => s.updateNode);
  const updateBriefText = useCanvasStore((s) => s.updateBriefText);
  const attachBriefDocument = useCanvasStore((s) => s.attachBriefDocument);
  const removeBriefDocument = useCanvasStore((s) => s.removeBriefDocument);
  const polishBrief = useCanvasStore((s) => s.polishBrief);
  const startExploreFromBrief = useCanvasStore((s) => s.startExploreFromBrief);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isComposingRef = useRef(false);
  const lastCommittedRef = useRef(node.text || "");
  const lastRollRef = useRef<Inspiration | undefined>(undefined);
  const [draftText, setDraftText] = useState(node.text || "");
  const [isDraggingDoc, setIsDraggingDoc] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [polishOpen, setPolishOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    const incoming = node.text || "";
    if (!isComposingRef.current && incoming !== lastCommittedRef.current) {
      lastCommittedRef.current = incoming;
      setDraftText(incoming);
      setSelectedSnippet("");
    }
  }, [node.text]);

  const doc = node.document;
  const hasReadyDoc = Boolean(doc && doc.status === "ready");
  const hasText = Boolean(draftText.trim());
  const hasContent = hasText || hasReadyDoc;
  const isBusy = node.status === "running";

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

  const handlePolish = (style: BriefPolishStyle) => {
    setPolishOpen(false);
    void polishBrief(node.id, style, selectedSnippet || undefined);
    setSelectedSnippet("");
  };

  const idea = node.inspiration;
  if (idea) {
    const frozen = idea.locked.length === inspirationFields.length;
    const start = () => startExploreFromBrief(node.id);
    return (
      <NodeFrame node={node} selected={Boolean(selected)} disableEditDialog
        widthOverride={320} onQuickExtend={start} quickExtendTitle="用这组灵感开始探索">
        <div className="nodrag nopan space-y-3 px-3 pb-3.5 pt-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              title="放弃这组灵感，返回空白设计需求（可撤销）"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-node-chip px-2.5 font-medium text-node-ink-2 transition-colors hover:bg-node-chip-hover hover:text-node-ink focus-visible:ring-2 focus-visible:ring-node-selected"
              onClick={() => {
                updateNode(node.id, { inspiration: undefined, text: "" });
                requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
              }}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              返回设计需求
            </button>
            <span className="pr-1 text-node-ink-2">本机随机 · 0 积分</span>
          </div>
          <div className="divide-y divide-node-border/50 rounded-[18px] bg-node-dock px-2.5">
            {inspirationFields.map((field) => {
              const locked = idea.locked.includes(field);
              const Icon = locked ? Lock : LockOpen;
              return (
                <button type="button" key={field} aria-pressed={locked}
                  aria-label={(locked ? "解锁" : "锁定") + field}
                  className="flex w-full items-center gap-3 rounded-xl px-1.5 py-2.5 text-left text-node-ink-2 hover:bg-node-chip/50 aria-pressed:text-node-accent"
                  onClick={() => updateNode(node.id, { inspiration: { ...idea,
                    locked: locked ? idea.locked.filter((f) => f !== field) : [...idea.locked, field] } })}>
                  <span>{field}</span>
                  <span className="flex-1 text-[13px] font-medium text-node-ink">{idea.values[field]}</span>
                  <Icon size={14} />
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between px-1 text-node-ink-2">
            <span>{frozen ? "解锁一项即可重摇" : "点击一行，锁定喜欢的条件"}</span>
            <button type="button" className="text-node-accent hover:opacity-85"
              onClick={() => updateNode(node.id, { inspiration: undefined }, "已转为可编辑的需求，可撤销")}>转为需求</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={frozen} className="flex h-9 items-center justify-center gap-2 rounded-[14px] bg-node-btn font-medium text-node-ink hover:bg-node-btn-hover disabled:opacity-40"
              onClick={() => {
                const inspiration = rollInspiration(idea);
                updateNode(node.id, { inspiration, text: inspirationText(inspiration) });
              }}><Dices size={15} />再摇一次</button>
            <button type="button" disabled={node.disabled} onClick={start}
              className="flex h-9 items-center justify-center gap-2 rounded-[14px] bg-primary font-semibold text-primary-foreground hover:opacity-90">
              <Sparkles size={15} />开始探索
            </button>
          </div>
          <p className="text-center text-node-ink-2/75">点击后确认模型与积分再生成，失败自动退回。</p>
        </div>
      </NodeFrame>
    );
  }

  const customToolbar = (
    <BriefToolbar
      isBusy={isBusy}
      hasText={hasText}
      polishOpen={polishOpen}
      moreOpen={moreOpen}
      onPolishOpenChange={setPolishOpen}
      onMoreOpenChange={setMoreOpen}
      onPolish={handlePolish}
      onDuplicate={() => duplicateNode(node.id)}
      onAttachDoc={triggerFilePicker}
      onClear={() => {
        setSelectedSnippet("");
        updateBriefText(node.id, "");
        removeBriefDocument(node.id);
      }}
      onDelete={() => {
        if (!selected) selectNode(node.id);
        deleteSelected();
      }}
    />
  );

  const headerRight = isBusy ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-node-chip px-2.5 py-0.5 text-[11.5px] font-medium text-node-accent">
      <Loader2 className="h-3 w-3 animate-spin" />
      润色中…
    </span>
  ) : hasContent || node.savedAt ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-node-chip px-2.5 py-0.5 text-[11.5px] font-medium text-node-ink-2">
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
      widthOverride={ASSET_CARD_MIN_WIDTH}
      onQuickExtend={() => startExploreFromBrief(node.id)}
      quickExtendTitle="基于此需求开始探索"
    >
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex min-h-[220px] flex-col px-4 pt-1 pb-4 text-xs"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.pdf,.txt"
          className="hidden"
          onChange={handleFileChange}
        />

        {isDraggingDoc ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-node-selected bg-node-chip/50 py-10 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-[14px] bg-node-chip text-node-accent">
              <FileUp className="h-5 w-5" />
            </span>
            <div>
              <div className="text-[13px] font-medium text-node-ink">松开以添加文档</div>
              <div className="mt-0.5 text-[11px] text-node-ink-2">支持 MD、PDF 和 TXT</div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-1 flex-col gap-3">
              {doc && (
                <BriefDocumentCard
                  doc={doc}
                  onRemove={() => removeBriefDocument(node.id)}
                />
              )}

              <textarea
                ref={textareaRef}
                aria-label="设计需求"
                value={draftText}
                placeholder="输入需求描述或关键词，也可拖入 MD / PDF / TXT 文档…"
                rows={hasReadyDoc ? 6 : 8}
                onPointerDown={(e) => e.stopPropagation()}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  const val = e.currentTarget.value;
                  lastCommittedRef.current = val;
                  setDraftText(val);
                  updateBriefText(node.id, val);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftText(val);
                  if (!isComposingRef.current) {
                    lastCommittedRef.current = val;
                    updateBriefText(node.id, val);
                  }
                }}
                onSelect={syncSelection}
                onKeyUp={syncSelection}
                onMouseUp={syncSelection}
                className="nodrag nopan w-full flex-1 resize-none bg-transparent text-[13.5px] leading-relaxed text-node-ink placeholder:text-node-ink-2/55 focus:outline-none"
              />
              {!isBusy && !doc && (
                <button
                  type="button"
                  onClick={() => {
                    const next = rollInspiration(lastRollRef.current);
                    lastRollRef.current = next;
                    const text = inspirationText(next);
                    lastCommittedRef.current = text;
                    setDraftText(text);
                    setSelectedSnippet("");
                    updateBriefText(node.id, text);
                  }}
                  className="nodrag nopan inline-flex items-center gap-1.5 self-start rounded-full bg-node-chip px-3.5 py-2 text-[12px] font-medium text-node-accent transition hover:bg-node-chip-hover"
                >
                  <Dices size={14} />
                  {hasText ? "换一组灵感" : "随机灵感"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

import { Cloud, FileUp, Loader2 } from "lucide-react";
import { memo, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ASSET_CARD_MIN_WIDTH } from "@core/assetTransforms.ts";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import { BriefDocumentCard, BriefToolbar } from "@/nodes/BriefSubcomponents.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const BriefNode = memo(function BriefNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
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
    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-bright">
      <Loader2 className="h-3 w-3 animate-spin" />
      润色中…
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
      widthOverride={ASSET_CARD_MIN_WIDTH}
      onQuickExtend={() => startExploreFromBrief(node.id)}
      quickExtendTitle="基于此关键词开始探索"
    >
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex min-h-[320px] flex-col p-4 text-xs"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.pdf,.txt"
          className="hidden"
          onChange={handleFileChange}
        />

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
                value={draftText}
                placeholder="输入需求描述或关键词，也可拖入 MD / PDF / TXT 文档…"
                rows={hasReadyDoc ? 8 : 11}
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
                className="nodrag nopan w-full flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-ink placeholder:text-muted/70 focus:outline-none"
              />
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

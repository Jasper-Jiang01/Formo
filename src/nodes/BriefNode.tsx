import { needsWorkflowPlanner, plannerAvailable } from "@core/workflowRouting.ts";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { liveWorkflowSummary, planWorkflow, slotLabel, workflowInputs, type WorkflowPlan } from "@core/workflowPlan.ts";
import { inspirationFields, inspirationText, rollInspiration } from "@core/inspiration.ts";
import { ArrowLeft, Cloud, Dices, FileUp, Loader2, Lock, LockOpen, Sparkles } from "lucide-react";
import { memo, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { inspirationQuote } from "@/store/briefActions.ts";
import { ASSET_CARD_MIN_WIDTH } from "@core/assetTransforms.ts";
import type { BriefPolishStyle } from "@core/briefDocument.ts";
import { BriefDocumentCard, BriefToolbar } from "@/nodes/BriefSubcomponents.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const BriefNode = memo(function BriefNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateNode = useCanvasStore((s) => s.updateNode);
  const updateBriefText = useCanvasStore((s) => s.updateBriefText);
  const attachBriefDocument = useCanvasStore((s) => s.attachBriefDocument);
  const removeBriefDocument = useCanvasStore((s) => s.removeBriefDocument);
  const polishBrief = useCanvasStore((s) => s.polishBrief);
  const wireBrief = useCanvasStore(s => s.wireBrief);
  const memory = useCanvasStore(s => s.agentNotes?.memory);
  const saveDna = useCanvasStore(s => s.saveProjectDna);
  const connected = useCanvasStore(s => s.edges.some(e => e.from === node.id &&
    s.nodes.some(n => n.id === e.to && n.kind === "generate")));
  const edited = useRef(false);
  const [autoWire, setAutoWire] = useState(true);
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

  const desktop = useDesktopCanvas();
  const [photoIds, setPhotoIds] = useState<number[]>([]);
  const canSee = useCanvasStore(s => plannerAvailable(s.aiConfig, "vision"));
  const canPlan = useCanvasStore(s => plannerAvailable(s.aiConfig));
  const planning = useCanvasStore(s => s.planningWorkflow === node.id);
  const planStatus = useCanvasStore(s => {
    const links = s.edges.filter(e => e.from === node.id);
    if (!links.length) return;
    if (links.length > 1) return false;
    const gen = s.nodes.find(n => n.id === links[0]?.to && n.kind === "generate");
    if (gen?.aiWorkflow) return liveWorkflowSummary(s.nodes, s.edges, gen);
    if (!gen || gen.directions?.length || gen.disabled || gen.branchBase || gen.status === "running" ||
        gen.exploreView === "matrix" || s.edges.some(e => e.to === gen.id && e.from !== node.id)) return false;
  });
  const canSuggest = desktop && !node.inspiration && !node.document && planStatus === undefined;
  const explicit = desktop && !node.inspiration && !planStatus && planWorkflow(draftText, undefined, false);
  const [manual, setManual] = useState<{ ids: number[]; mainId?: number }>();
  const openPlanner = desktop && !node.document && manual;
  const fork = planStatus !== undefined;
  const showPicker = !openPlanner && canSuggest && !explicit && canSee && !!draftText.trim();
  const readImages = showPicker && photoIds.length > 0;
  const workflow = explicit || (desktop && !node.inspiration && !readImages && !planStatus && planWorkflow(draftText, undefined, true, !canPlan));
  const aiSuggested = !openPlanner && canSuggest && !workflow && (readImages ||
    (canPlan && needsWorkflowPlanner(draftText)));
  const [bindings, setBindings] = useState<(number | undefined)[]>([]);
  const plan = (automatic = false) => {
    edited.current = false;
    if (openPlanner) {
      if (automatic || !draftText.trim() || (!openPlanner.ids.length && !canPlan) ||
          (openPlanner.ids.length && !canSee)) return;
      wireBrief(node.id, false, false, {
        manual: true, fork, planningImages: openPlanner.ids, mainId: openPlanner.mainId,
      });
      setManual(undefined);
      return;
    }
    wireBrief(node.id, false, automatic, desktop ? (readImages ? { planningImages: photoIds } : workflow ? bindings : []) : false);
  };
  const doc = node.document;
  const hasReadyDoc = Boolean(doc && doc.status === "ready");
  const hasText = Boolean(draftText.trim());
  const hasContent = hasText || hasReadyDoc;
  const isBusy = node.status === "running" || planning;

  const plannerButton = desktop && !doc && !node.disabled && !isBusy && !openPlanner && (
    <button type="button"
      className="nodrag nopan inline-flex items-center gap-1 rounded-lg bg-node-accent/15 px-2.5 py-1.5 text-[11px] font-semibold text-node-accent hover:bg-node-accent/25"
      title={fork ? "另建工作流，保留原有作品" : readImages ? "确认缩略图后由 AI 读图选节点、连线" : canPlan ? "点击直接由 AI 选节点并连线，生图需另行确认" : "根据需求选择节点并连线"}
      onClick={() => {
        edited.current = false;
        if (!fork && hasText && (canPlan || readImages)) {
          // A deliberate click is a planner request, even for a noun phrase. The
          // heuristic still controls blur, so typing alone cannot spend credits.
          const fixed = workflow && !("error" in workflow) && (explicit || bindings.some(Boolean));
          return wireBrief(node.id, false, false, {
            manual: true, planningImages: readImages ? photoIds : [],
            fixedBindings: fixed ? bindings : undefined,
          });
        }
        if (workflow && !fork) return plan();
        const { nodes, edges } = useCanvasStore.getState();
        const links = edges.filter(e => e.from === node.id);
        const target = links.length === 1 && nodes.find(n => n.id === links[0]?.to && n.kind === "generate" && !n.disabled);
        const photos = canSee && target ? collectUpstreamNodes(nodes, edges, target.id).filter(n =>
          n.kind === "asset" && n.role !== "Logo" && n.image &&
          edges.some(e => e.from === n.id && e.to === target.id && !e.dimension)) : [];
        const selected = photos.length <= 4 ? photos : [];
        const mains = selected.filter(n => !n.referenceOnly && n.role !== "只作参考");
        setManual({ ids: selected.map(n => n.id), mainId: mains.length === 1 ? mains[0]?.id : undefined });
        if (!hasText) textareaRef.current?.focus({ preventScroll: true });
      }}>
      <Sparkles size={13} aria-hidden />自动规划
    </button>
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

  const handlePolish = (style: BriefPolishStyle) => {
    setPolishOpen(false);
    void polishBrief(node.id, style, selectedSnippet || undefined);
    setSelectedSnippet("");
  };

  const idea = node.inspiration;
  const estimate = useCanvasStore((s) => idea ? inspirationQuote(s, node.id) : undefined);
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
          <p className="text-center text-node-ink-2/75">{estimate ?? "重摇免费，生成前请核对探索设置。"}</p>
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
      {planning ? "规划中…" : "润色中…"}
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
      onQuickExtend={() => workflow || aiSuggested ? plan() : startExploreFromBrief(node.id)}
      quickExtendTitle={workflow || aiSuggested ? "搭建工作流" : "基于此需求开始探索"}
    >
      <div
        data-brief-editor
        onPointerDownCapture={event => {
          // Some browsers don't focus buttons when clicked. A click still owns this action.
          if ((event.target as Element).closest("button, select, label")) edited.current = false;
        }}
        onBlur={event => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          if (!edited.current || isComposingRef.current) return;
          edited.current = false;
          if (autoWire) plan(true);
        }}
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
                rows={openPlanner ? 4 : hasReadyDoc ? 6 : 8}
                onPointerDown={(e) => e.stopPropagation()}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  const val = e.currentTarget.value;
                  edited.current = true;
                  lastCommittedRef.current = val;
                  setDraftText(val);
                  updateBriefText(node.id, val);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftText(val);
                  if (!isComposingRef.current) {
                    edited.current = true;
                    lastCommittedRef.current = val;
                    updateBriefText(node.id, val);
                  }
                }}
                onKeyDown={e => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !isComposingRef.current) {
                    e.preventDefault();
                    e.stopPropagation();
                    edited.current = false;
                    plan();
                  }
                }}
                onSelect={syncSelection}
                onKeyUp={syncSelection}
                onMouseUp={syncSelection}
                className="nodrag nopan w-full flex-1 resize-none bg-transparent text-[13.5px] leading-relaxed text-node-ink placeholder:text-node-ink-2/55 focus:outline-none"
              />
              {openPlanner && !isBusy && !node.disabled && (
                <section className="nodrag nopan space-y-2 rounded-xl bg-node-chip/50 p-2.5 text-[11px] leading-relaxed text-node-ink-2" aria-label="自动规划设置">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-node-accent"><Sparkles size={13} />自动规划</span>
                    <button type="button" className="hover:text-node-ink" onClick={() => setManual(undefined)}>收起</button>
                  </div>
                  <p>{fork ? "新建设计需求和探索，保留原有连线与作品。" : "根据需求选择节点并连线，生图需另行确认。"}</p>
                  {canSee && <PlannerPhotos ids={openPlanner.ids} mainId={openPlanner.mainId}
                    change={ids => setManual({ ...openPlanner, ids })} />}
                  {!canSee && !canPlan ? <p>当前未启用 AI，可在模型设置中启用，或收起后使用本地连线。</p> :
                    <div className="flex items-center justify-between gap-2">
                      <span>{!hasText ? "请先输入需求" : openPlanner.ids.length ? "确认后发送所选缩略图" : canPlan ? "仅发送需求文字" : "请先选择图片"}</span>
                      <button type="button" className="shrink-0 rounded-lg bg-primary px-2.5 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                        disabled={!hasText || (openPlanner.ids.length ? !canSee : !canPlan)}
                        onClick={() => plan()}>
                        {openPlanner.ids.length ? "AI 读图规划" : "AI 文字规划"} →
                      </button>
                    </div>}
                </section>
              )}
              {showPicker && !isBusy && !node.disabled && (
                <PlannerPhotos ids={photoIds} change={ids => {
                  edited.current = true;
                  setPhotoIds(ids);
                }} />
              )}
              {desktop && !openPlanner && !isBusy && !node.disabled && (aiSuggested || planStatus) && (
                <div role="status" className="nodrag nopan mb-2 rounded-xl bg-node-chip/60 p-2.5 text-[11px] leading-relaxed text-node-ink-2">
                  {aiSuggested ? readImages ? "确认后将发送所选图片的缩略图，AI 会判断分工并连线。" :
                    "建议 AI 规划图片用途和探索方向。点击「自动规划」直接搭建，生图前单独确认。" : planStatus}
                </div>
              )}
              {!openPlanner && workflow && !isBusy && !node.disabled && ("error" in workflow
                ? <p role="status" className="mb-2 text-xs text-node-ink-2">{workflow.error}</p>
                : <WorkflowPreview briefId={node.id} workflow={workflow} bindings={bindings}
                    bind={(index, id) => {
                      edited.current = true;
                      setBindings(previous => {
                        const next = [...previous];
                        next[index - 1] = id;
                        return next;
                      });
                    }} />)}
              {!openPlanner && hasContent && !isBusy && !node.disabled && (
                <div className="nodrag nopan flex flex-wrap items-center justify-between gap-2 border-t border-node-border pt-2 text-[11px] text-node-ink-2">
                  <label className="flex cursor-pointer items-center gap-1.5" title={aiSuggested ? "离开需求卡时先确认 AI 规划费用" : "离开需求卡后自动连线，不会调用模型"}>
                    <input type="checkbox" className="accent-current" checked={autoWire}
                      onChange={e => setAutoWire(e.target.checked)} />
                    自动连线
                  </label>
                  <div className="flex items-center gap-1.5">
                    {(aiSuggested || (workflow && canPlan && !fork)) && !readImages && <button type="button" className="px-1 text-node-ink-2 hover:text-node-ink"
                      onClick={() => { edited.current = false; wireBrief(node.id, false, false, workflow ? bindings : [], true); }}>
                      本地搭建
                    </button>}
                    {!aiSuggested && (!workflow || fork) && (
                      <button type="button" className="rounded-lg bg-node-chip px-2 py-1.5 font-medium text-node-ink hover:bg-node-chip-hover"
                        title="⌘ / Ctrl + Enter · 只搭建，不扣积分" onClick={() => plan()}>
                        {workflow ? "搭建工作流" : connected ? "查看探索" : "搭建探索"} →
                      </button>
                    )}
                    {plannerButton}
                  </div>
                  {memory && <div className="flex w-full items-center justify-between gap-1">
                    <button type="button" className="text-node-accent hover:underline"
                      title={memory.design.palette.name || memory.design.layout.summary}
                      onClick={() => { edited.current = false; wireBrief(node.id, true); }}>
                      连入项目 DNA · {memory.dimensions.length} 项
                    </button>
                    <button type="button" className="hover:text-node-ink" onClick={() => saveDna()}>忘记</button>
                  </div>}
                </div>
              )}
              {!openPlanner && !isBusy && !doc && !hasText && (
                <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const inspiration = rollInspiration();
                    updateNode(node.id, { inspiration, text: inspirationText(inspiration) });
                  }}
                  className="nodrag nopan inline-flex items-center gap-1.5 self-start rounded-full bg-node-chip px-3.5 py-2 text-[12px] font-medium text-node-accent transition hover:bg-node-chip-hover"
                >
                  <Dices size={14} />
                  随机灵感
                </button>
                {plannerButton}
                </div>
              )}
          </div>
        )}
      </div>
    </NodeFrame>
  );
});

function PlannerPhotos({ ids, mainId, change }: { ids: number[]; mainId?: number; change: (ids: number[]) => void }) {
  const nodes = useCanvasStore(s => s.nodes);
  const assets = nodes.filter(n => n.kind === "asset" && n.image && !n.disabled && n.role !== "Logo");
  if (!assets.length && !ids.length) return null;
  return (
    <div className="nodrag nopan mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-node-ink-2">
      {ids.map((id, index) => {
        const asset = assets.find(n => n.id === id);
        return (
          <button key={id} type="button" aria-label={"移除规划图 " + (index + 1)} title={asset?.name}
            className="flex items-center gap-1 rounded-lg bg-node-chip py-1 pl-1 pr-1.5 hover:bg-node-chip-hover"
            onClick={() => change(ids.filter(v => v !== id))}>
            {asset ? <img className="size-6 rounded object-contain" alt="" src={asset.image} /> : "已失效"}
            图 {index + 1}{mainId === id && " · 主图"} ×
          </button>
        );
      })}
      {ids.length < 4 && assets.some(n => !ids.includes(n.id)) && (
        <select value="" aria-label="选择 AI 规划图片" className="max-w-full truncate rounded-lg bg-node-chip p-1.5 text-node-ink"
          onChange={e => { if (e.target.value) change([...ids, Number(e.target.value)]); }}>
          <option value="">＋ 选择画布图片供 AI 规划</option>
          {assets.filter(n => !ids.includes(n.id)).map(n =>
            <option key={n.id} value={n.id}>{n.name || "图片"} · #{n.id}</option>)}
        </select>
      )}
    </div>
  );
}

function WorkflowPreview({ briefId, workflow, bindings, bind }: {
  briefId: number;
  workflow: WorkflowPlan;
  bindings: (number | undefined)[];
  bind: (index: number, id?: number) => void;
}) {
  const edges = useCanvasStore(s => s.edges);
  const nodes = useCanvasStore(s => s.nodes);
  const target = edges.find(e => e.from === briefId && nodes.some(n => n.id === e.to && n.kind === "generate"))?.to;
  const bound = target ? workflowInputs(nodes, edges, target) : [];
  const direct = edges.filter(e => e.to === target && nodes.some(n => n.id === e.from && n.kind === "asset"));
  const options = nodes.filter(n => n.kind === "asset" && n.role !== "Logo" && !n.disabled && n.image);
  return (
    <div className="nodrag nopan mb-2 space-y-1.5 rounded-xl bg-node-chip/60 p-2.5 text-[11px] text-node-ink-2">
      <div className="flex items-center justify-between">
        <span className="font-medium text-node-ink">图片分工</span>
        <span>{workflow.mode === "poster" ? "海报" : "纯视觉"}{workflow.ratio && " · " + workflow.ratio}
          {workflow.count && " · " + workflow.count + " 个方向"}</span>
      </div>
      {workflow.slots.map(slot => {
        const label = slotLabel(slot, workflow.styles);
        const index = slot.index - 1;
        const wired = bound.length ? bound.find(e => e.workflowSlot === slot.index) : direct[index];
        const source = wired && nodes.find(n => n.id === wired.from);
        return <div key={slot.index} className="flex items-center justify-between gap-1.5">
          <span>{label}</span>
          {source || bound.length || !options.length
            ? <span className="max-w-[48%] truncate text-node-ink">{source ? source.image ? source.name || "图片 " + source.id : "待上传" : bound.length ? "未连接" : "新建待上传"}</span>
            : <select aria-label={label} value={bindings[index] ?? ""}
                onChange={e => bind(slot.index, Number(e.target.value) || undefined)}
                className="w-[48%] truncate rounded-md bg-node-dock p-1 text-node-ink">
                <option value="">新建待上传</option>
                {options.map(n => <option key={n.id} value={n.id}>{n.name || "图片"} · #{n.id}</option>)}
              </select>}
        </div>;
      })}
    </div>
  );
}

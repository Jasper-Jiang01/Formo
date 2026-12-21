import { selectNodes } from "@/store/graphIndex.ts";
import { useShallow } from "zustand/react/shallow";
import * as Popover from "@radix-ui/react-popover";
import { Handle, NodeToolbar, Position } from "@xyflow/react";
import {
  Bookmark,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  GitBranch,
  ImagePlus,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  Pencil,
  Ungroup,
  Upload,
  Wand2,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { buildLocalDecomposition, mergeVlmDecomposition, updateDnaTrait } from "@core/designDeconstruct.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { asReference, boardItems, replaceBoardImage } from "@core/references.ts";
import type { DnaDimension } from "@core/types.ts";
import { BoardImages } from "@/components/nodes/BoardImages.tsx";
import { MoodboardDnaStrip, type MoodboardDnaDim } from "@/nodes/MoodboardDnaStrip.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { QuickExtendButton } from "@/nodes/QuickExtendButton.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateNode = useCanvasStore((s) => s.updateNode);
  const extractStyle = useCanvasStore((s) => s.extractDnaFromAsset);
  const saveCollection = useCanvasStore((s) => s.saveCollection);
  const isRenaming = useCanvasStore((s) => s.renamingNodeId === node.id);
  const setRenamingNodeId = useCanvasStore((s) => s.setRenamingNodeId);
  const toggleMoodboardCollapse = useCanvasStore((s) => s.toggleMoodboardCollapse);
  const ungroupMoodboard = useCanvasStore((s) => s.ungroupMoodboard);
  const connectMoodboardToExplore = useCanvasStore((s) => s.connectMoodboardToExplore);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const showToast = useCanvasStore((s) => s.showToast);

  const members = useCanvasStore(useShallow((s) => selectNodes(s.nodes).members.get(node.id) ?? []));
  const isGrouped = members.length > 0;
  const connectedDnaKey = useCanvasStore((s) =>
    s.edges
      .filter((e) => e.from === node.id && e.dimension)
      .map((e) => e.dimension)
      .join(","),
  );
  const connectedDnaDims = useMemo(
    () =>
      new Set<DnaDimension>(
        connectedDnaKey ? (connectedDnaKey.split(",") as DnaDimension[]) : [],
      ),
    [connectedDnaKey],
  );

  const [draftName, setDraftName] = useState(node.name || "参考");
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runInlineAnalyze = async () => {
    if (analyzing) return;
    if (isGrouped) {
      const targets = members.filter((m) => Boolean(m.image));
      if (!targets.length) return;
      setAnalyzing(true);
      try {
        await decomposeAsset(targets.map((member) => member.id), { spawnNodes: false });
      } finally {
        setAnalyzing(false);
      }
      return;
    }

    const items = boardItems(node);
    const primary = items[0];
    const activeImage = primary?.image || node.images?.[0] || "";
    if (!activeImage) return;

    setAnalyzing(true);
    const startProjectId = useCanvasStore.getState().projectId;
    const ctrl = new AbortController();
    try {
      const analyzed = await analyzeImageSource(
        activeImage,
        primary?.name || node.name || "参考图.png",
      );
      if (useCanvasStore.getState().projectId !== startProjectId) return;
      let finalDecomp = buildLocalDecomposition({
        name: primary?.name || node.name,
        analyzedColors: analyzed.colors,
        analyzedLock: analyzed.lockColor,
        analyzedPaletteName: analyzed.paletteName,
        analyzedRatio: analyzed.ratio,
        analyzedSize: [analyzed.width, analyzed.height],
        analyzedFocus: analyzed.focus,
        analyzedLayouts: analyzed.layouts,
        analyzedMoodTags: analyzed.moodTags,
      });
      let nextTags = analyzed.moodTags;

      const state = useCanvasStore.getState();
      if (!state.service) await state.refreshPlatform();
      if (useCanvasStore.getState().projectId !== startProjectId) return;
      if (useCanvasStore.getState().aiConfig.platform) {
        const aiCfg = await state.requestAi("vision", "参考图分析", ctrl.signal, activeImage);
        if (!aiCfg) return;
        const client = await import("@core/aiClient.ts");
        const outcome = await client.analyzeImageWithVlm(activeImage, aiCfg, ctrl.signal);
        if (useCanvasStore.getState().projectId !== startProjectId) return;
        if (outcome.data) {
          finalDecomp = mergeVlmDecomposition(finalDecomp, outcome.data);
          if (outcome.data.moodTags?.length) nextTags = outcome.data.moodTags;
        } else if (outcome.error) {
          showToast(`视觉分析回退至本机解构：${outcome.error}`);
        }
      }

      if (useCanvasStore.getState().projectId !== startProjectId) return;
      updateNode(
        node.id,
        {
          analyzedColors: analyzed.colors,
          analyzedLock: analyzed.lockColor,
          analyzedPaletteName: finalDecomp.palette.name,
          analyzedRatio: analyzed.ratio,
          analyzedLayouts: analyzed.layouts,
          analyzedMoodTags: nextTags,
          tags: nextTags,
          decomposition: finalDecomp,
        },
        finalDecomp.source === "vlm"
          ? "已完成参考图 AI 维度分析"
          : "已完成参考图本机维度分析",
      );
    } catch (err) {
      if (useCanvasStore.getState().projectId === startProjectId) {
        showToast(err instanceof Error ? err.message : "参考图维度分析失败");
      }
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    setDraftName(node.name || "参考");
  }, [node.name]);

  useEffect(() => {
    if (isRenaming) {
      setDraftName(node.name || "参考");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isRenaming, node.name]);

  const commitRename = () => {
    const trimmed = draftName.trim() || "参考";
    if (trimmed !== node.name) {
      updateNode(node.id, { name: trimmed }, `已命名为「${trimmed}」`);
    }
    setRenamingNodeId(null);
  };

  const cancelRename = () => {
    setDraftName(node.name || "参考");
    setRenamingNodeId(null);
  };

  // Single-image standalone moodboard
  if (!isGrouped) {
    const primaryItem = boardItems(node)[0];
    const activeSrc = primaryItem?.image || node.images?.[0] || "";
    const hasImage = Boolean(activeSrc);
    const sampled = primaryItem?.analyzedColors?.length ? primaryItem.analyzedColors : node.analyzedColors;

    const replaceSingleImage = async (file: File | undefined) => {
      if (!file) return;
      const startProjectId = useCanvasStore.getState().projectId;
      try {
        showToast("正在提取参考图色彩特征…");
        const analyzed = await analyzeImageSource(file);
        if (useCanvasStore.getState().projectId !== startProjectId) return;
        const item = asReference(analyzed);
        updateNode(
          node.id,
          {
            ...replaceBoardImage(item),
            tags: [],
            styleDna: undefined,
            analyzedColors: undefined,
            analyzedLock: undefined,
            analyzedPaletteName: undefined,
            analyzedRatio: undefined,
            analyzedLayouts: undefined,
            analyzedMoodTags: undefined,
            decomposition: undefined,
          },
          hasImage ? "已替换参考图" : "已上传参考图",
        );
      } catch {
        if (useCanvasStore.getState().projectId === startProjectId) {
          showToast("图片读取失败，请重试");
        }
      }
    };

    const triggerFilePicker = () => {
      fileInputRef.current?.click();
    };

    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      if (!isDragging) setIsDragging(true);
    };

    const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setIsDragging(false);
      }
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      const file = Array.from(e.dataTransfer.files || []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (file) {
        void replaceSingleImage(file);
      }
    };

    return (
      <div className="relative">
        <NodeFrame
          toolbarActions={
            hasImage ? (
              <>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void runInlineAnalyze()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink transition hover:bg-white/[0.08] disabled:opacity-60"
                >
                  {analyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  {analyzing ? "分析中…" : <><span className="hidden lg:inline">分析风格</span><span className="lg:hidden">智能分析</span></>}
                </button>
                <button
                  type="button"
                  disabled={analyzing}
                  title="创建独立的风格拆解卡，可编辑特征并连入多个方案"
                  onClick={() => extractStyle(node.id)}
                  className="inline-flex h-7 items-center rounded-full px-2 text-ink-2 hover:bg-fill-hover"
                >
                  提取风格
                </button>
                {sampled?.length ? <button type="button"
                  onClick={() => useCanvasStore.getState().extractPaletteFromAsset(node.id, sampled, primaryItem?.analyzedLock)}
                  title="将参考图的颜色存为独立色板" className="hidden h-7 items-center rounded-full px-2 text-ink-2 hover:bg-fill-hover lg:inline-flex">
                  提取配色
                </button> : null}
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
                >
                  <Upload className="h-3.5 w-3.5" />
                  替换图片
                </button>
                <span className="mx-0.5 h-3.5 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={() => saveCollection(node.id)}
                  className="inline-flex h-7 items-center rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
                >
                  收藏到本机
                </button>
              </>
            ) : null
          }
          node={node}
          selected={Boolean(selected)}
          disableEditDialog
          widthOverride={Math.max(node.width, 300)}
          onQuickExtend={() => connectMoodboardToExplore(node.id)}
          quickExtendTitle="将「参考」连接到探索"
        >
        <div
          data-board-id={node.id}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              void replaceSingleImage(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {!hasImage ? (
            <div className="px-3 pb-3">
              <div
                className={`flex h-[232px] flex-col items-center justify-center rounded-[18px] border border-dashed px-4 text-center transition ${
                  isDragging
                    ? "border-node-selected bg-node-chip/60"
                    : "border-node-border bg-node-dock/80"
                }`}
              >
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-[16px] bg-node-chip text-node-ink-2">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <div className="text-[14px] font-medium text-node-ink">
                  {isDragging ? "松开以添加参考图" : "拖入图片，或按 ⌘V 粘贴"}
                </div>
                <div className="mt-1 text-[11.5px] text-node-ink-2">
                  仅借用风格，可将多张参考连入同一探索
                </div>
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="nodrag nopan mt-4 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[14px] bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground transition hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  上传图片
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Inset single image with concentric 18px radius */}
              <div className="px-2.5 pb-2.5">
                <div className="relative w-full overflow-hidden rounded-[18px] bg-node-dock">
                  <SmoothImage
                    src={activeSrc}
                    alt={primaryItem?.name || "风格参考图"}
                    draggable={false}
                    className="block min-h-[180px] max-h-[360px] h-auto w-full object-cover"
                  />
                  {isDragging && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium text-white backdrop-blur-[2px]">
                      松开以替换参考图
                    </div>
                  )}
                </div>
              </div>
              {(node.decomposition || analyzing) && (
                <MoodboardDnaStrip
                  decomposition={node.decomposition}
                  analyzing={analyzing}
                  connectedDims={connectedDnaDims}
                  onReanalyze={() => void runInlineAnalyze()}
                  onUpdateTrait={(dim: MoodboardDnaDim, summary: string) => {
                    if (!node.decomposition) return;
                    const nextDecomp = updateDnaTrait(node.decomposition, dim, { summary });
                    updateNode(node.id, { decomposition: nextDecomp }, "已更新维度关键词");
                  }}
                />
              )}
              <SmoothCollapse open={Boolean(selected)}>
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="nodrag nopan border-t border-node-border/60 bg-node-dock/50 px-3.5 py-2.5"
                  >
                    <div className="mb-2 flex items-center justify-between text-[11px] text-node-ink-2">
                      借用这些特征，保留主图主体
                      {primaryItem && <button type="button" title="创建一张独立主图，保留当前参考和连线"
                        className="hidden rounded-full bg-node-chip px-2.5 py-1 text-node-ink-2 hover:bg-node-chip-hover hover:text-node-ink lg:block"
                        onClick={() => useCanvasStore.getState().insertImages(
                          [{ ...primaryItem, role: "作为主图", dimensions: [] }],
                          { x: node.x + Math.max(380, node.width) + 80, y: node.y },
                        )}>另作主图</button>}
                    </div>
                    <BoardImages
                      compact
                      hideSingleThumbnail
                      node={node}
                      update={(patch) => updateNode(node.id, patch)}
                    />
                  </div>
              </SmoothCollapse>
            </div>
          )}
        </div>
      </NodeFrame>
      </div>
    );
  }

  const boardTitle = node.name || "参考";

  const closeMenus = () => {
    setToolbarMenuOpen(false);
    setHeaderMenuOpen(false);
  };

  const moodboardMenuContent = (
    <Popover.Content
      side="bottom"
      sideOffset={8}
      align="end"
      collisionPadding={16}
      onClick={(e) => e.stopPropagation()}
      className="altera-glass nodrag nopan z-50 w-[224px] rounded-[12px] border border-line-strong p-1.5 text-xs text-ink shadow-2xl"
    >
      <div className="px-2.5 py-2 text-[12.5px] text-ink-2">
        {boardTitle} · {members.length} 张参考
      </div>
      <div className="my-1 h-px bg-line" />
      <button
        type="button"
        onClick={() => {
          closeMenus();
          if (node.collapsed) toggleMoodboardCollapse(node.id);
          setRenamingNodeId(node.id);
        }}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-ink transition hover:bg-fill-hover"
      >
        <Pencil className="h-3.5 w-3.5 text-ink-2" />
        重命名
      </button>
      <button
        type="button"
        onClick={() => {
          closeMenus();
          toggleMoodboardCollapse(node.id);
        }}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-ink transition hover:bg-fill-hover"
      >
        {node.collapsed ? (
          <>
            <ChevronsUpDown className="h-3.5 w-3.5 text-ink-2" />
            展开参考组
          </>
        ) : (
          <>
            <ChevronsDownUp className="h-3.5 w-3.5 text-ink-2" />
            折叠参考组
          </>
        )}
      </button>
      <button
        type="button"
        onClick={() => {
          closeMenus();
          connectMoodboardToExplore(node.id);
        }}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-ink transition hover:bg-fill-hover"
      >
        <GitBranch className="h-3.5 w-3.5 text-ink-2" />
        连接创意探索
      </button>
      <button
        type="button"
        onClick={() => {
          closeMenus();
          ungroupMoodboard(node.id);
        }}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-ink transition hover:bg-fill-hover"
      >
        <Ungroup className="h-3.5 w-3.5 text-ink-2" />
        解散参考组
      </button>
      <div className="my-1 h-px bg-line" />
      <button
        type="button"
        onClick={() => {
          closeMenus();
          saveCollection(node.id);
        }}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[12.5px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <Bookmark className="h-3.5 w-3.5" />
        收藏到本机
      </button>
    </Popover.Content>
  );

  // Collapsed Moodboard Card — matches AssetNode frame & proportions instead of a flat rectangle
  if (node.collapsed) {
    const memberImages = members.filter((m) => m.image).slice(0, 4);
    const collapsedFooter = (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="nodrag nopan mt-3"
      >
        <div className="flex h-[48px] items-center justify-between gap-2 rounded-[18px] border border-node-border bg-node-bg px-3 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.55)]">
          <span className="truncate text-[12px] text-node-ink-2">{members.length} 张参考图</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void runInlineAnalyze()}
              className="inline-flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-node-btn px-3 text-[12px] font-medium text-node-ink transition hover:bg-node-btn-hover disabled:opacity-60"
            >
              {analyzing ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5 shrink-0 text-node-accent" />
              )}
              <span>{analyzing ? "分析中…" : "分析维度"}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleMoodboardCollapse(node.id)}
              className="inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition hover:opacity-90"
            >
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
              <span>展开</span>
            </button>
          </div>
        </div>
      </div>
    );

    return (
      <div className="relative" data-board-id={node.id}>
        <NodeFrame
          node={node}
          selected={Boolean(selected)}
          subtitle={`${boardTitle} · ${members.length} 张`}
          widthOverride={300}
          disableEditDialog
          footer={collapsedFooter}
          onQuickExtend={() => connectMoodboardToExplore(node.id)}
          quickExtendTitle="整组连接到创意探索"
          toolbarActions={
            <>
              <button
                type="button"
                disabled={analyzing}
                onClick={() => void runInlineAnalyze()}
                className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08] disabled:opacity-60"
              >
                {analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {analyzing ? "分析中…" : "分析维度"}
              </button>
              <span className="mx-0.5 h-3.5 w-px bg-white/15" />
              <button
                type="button"
                onClick={() => toggleMoodboardCollapse(node.id)}
                className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
                展开
              </button>
              <span className="mx-0.5 h-3.5 w-px bg-white/15" />
              <Popover.Root open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    aria-label="参考操作"
                    className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>{moodboardMenuContent}</Popover.Portal>
              </Popover.Root>
            </>
          }
        >
          <div className="px-2.5 pb-2.5">
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              toggleMoodboardCollapse(node.id);
            }}
            className={`relative grid w-full gap-1.5 overflow-hidden rounded-[18px] bg-node-dock p-1 ${
              memberImages.length <= 1
                ? "aspect-[4/3] grid-cols-1"
                : memberImages.length === 2
                  ? "aspect-[4/3] grid-cols-2"
                  : "aspect-square grid-cols-2 grid-rows-2"
            }`}
          >
            {memberImages.length > 0 ? (
              memberImages.map((m, idx) => (
                <div
                  key={m.id}
                  className={`relative h-full w-full overflow-hidden rounded-[12px] bg-node-chip ${
                    memberImages.length === 3 && idx === 0 ? "row-span-2" : ""
                  }`}
                >
                  <SmoothImage
                    src={m.image!}
                    alt={m.name || "参考图"}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                </div>
              ))
            ) : (
              <div className="grid h-full w-full place-items-center text-[12px] text-node-ink-2">
                {members.length} 张参考图
              </div>
            )}
            {!selected && (
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md">
                {members.length} 张参考
              </div>
            )}
          </div>
          </div>
        </NodeFrame>
      </div>
    );
  }

  // Expanded Moodboard Container (`04.03.03`, `04.03.04`, `04.03.11`)
  return (
    <section
      data-board-id={node.id}
      data-node-card
      style={{
        width: node.width,
        height: node.height ?? 320,
      }}
      className={`group relative rounded-[28px] border-[1.5px] bg-node-bg/80 backdrop-blur-md transition-colors duration-200 ${
        selected
          ? "border-node-selected shadow-[0_0_0_1px_var(--al-node-border-selected),var(--al-node-ring-selected)]"
          : "border-node-border hover:border-node-border-hover"
      }`}
    >
      <NodeToolbar isVisible={Boolean(selected) && !isRenaming} position={Position.Top} offset={12}>
        <div className="altera-toolbar-enter nodrag nopan flex h-[40px] items-center gap-0.5 rounded-full border border-node-border bg-node-bg/95 px-2.5 text-[12px] text-node-ink shadow-[0_12px_28px_-6px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void runInlineAnalyze()}
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08] disabled:opacity-60"
          >
            {analyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            {analyzing ? "分析中…" : "分析维度"}
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-white/15" />
          <button
            type="button"
            onClick={() => setRenamingNodeId(node.id)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
          >
            <Pencil className="h-3.5 w-3.5" />
            重命名
          </button>
          <button
            type="button"
            onClick={() => toggleMoodboardCollapse(node.id)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            折叠
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-white/15" />
          <button
            type="button"
            onClick={() => connectMoodboardToExplore(node.id)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
          >
            <GitBranch className="h-3.5 w-3.5 text-accent-bright" />
            整组连接
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-white/15" />
          <Popover.Root open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label="参考操作"
                className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>{moodboardMenuContent}</Popover.Portal>
          </Popover.Root>
        </div>
      </NodeToolbar>

      {/* Container Top Header Bar (drag handle for moving the entire moodboard group) */}
      <div className="flex h-[54px] cursor-grab items-center justify-between px-5 active:cursor-grabbing">
        {isRenaming ? (
          <div
            className="nodrag nopan flex items-center gap-2"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-[36px] w-[228px] items-center gap-2 rounded-[9px] border border-primary bg-[#10100f]/90 px-3">
              <LayoutGrid className="h-4 w-4 shrink-0 text-ink-2" />
              <input
                ref={inputRef}
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") commitRename();
                  else if (e.key === "Escape") cancelRename();
                }}
                className="w-full bg-transparent text-[14px] font-medium text-ink outline-none"
                placeholder="输入参考名称"
              />
            </div>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={commitRename}
              className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Check className="h-3.5 w-3.5" />
              完成
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingNodeId(node.id);
                }}
                title="点击修改参考名称"
                className="nodrag nopan flex min-w-0 items-center gap-2.5 text-left transition hover:opacity-85"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[11px] bg-node-chip text-node-ink">
                  <LayoutGrid className="h-4 w-4 shrink-0" />
                </span>
                <span className="truncate text-[14.5px] font-semibold text-node-ink">{boardTitle}</span>
              </button>
              <span className="shrink-0 text-[12.5px] text-node-ink-2">{members.length} 张参考</span>
            </div>

            <div className="nodrag nopan flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMoodboardCollapse(node.id);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-node-chip px-3 text-[12.5px] text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink"
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
                折叠
              </button>
              <Popover.Root open={headerMenuOpen} onOpenChange={setHeaderMenuOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    aria-label="参考操作"
                    className="grid size-8 place-items-center rounded-full bg-node-chip text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>{moodboardMenuContent}</Popover.Portal>
              </Popover.Root>
            </div>
          </>
        )}
      </div>

      {/* Right-side Whole-Group Connection Handle & Quick-Extend (+) */}
      <Handle
        type="source"
        position={Position.Right}
        className="altera-handle !-right-[7px]"
      />
      <QuickExtendButton
        visible
        accentRing
        title="整组连接到创意探索"
        onClick={() => connectMoodboardToExplore(node.id)}
      />
    </section>
  );
});

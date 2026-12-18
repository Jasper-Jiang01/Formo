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
import { memo, useEffect, useRef, useState, type DragEvent } from "react";
import { buildLocalDecomposition, mergeVlmDecomposition } from "@core/designDeconstruct.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { boardItems } from "@core/references.ts";
import { BoardImages } from "@/components/nodes/BoardImages.tsx";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { QuickExtendButton } from "@/nodes/QuickExtendButton.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const importImages = useCanvasStore((s) => s.importImages);
  const updateNode = useCanvasStore((s) => s.updateNode);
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

  const [draftName, setDraftName] = useState(node.name || "情绪板");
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
        for (const member of targets) {
          await decomposeAsset(member.id, { spawnNodes: false });
        }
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
        primary?.name || node.name || "情绪板参考图.png",
      );
      if (useCanvasStore.getState().projectId !== startProjectId) return;
      let finalDecomp = buildLocalDecomposition({
        name: primary?.name || node.name,
        analyzedColors: analyzed.colors,
        analyzedLock: analyzed.lockColor,
        analyzedPaletteName: analyzed.paletteName,
        analyzedRatio: analyzed.ratio,
        analyzedLayouts: analyzed.layouts,
        analyzedMoodTags: analyzed.moodTags,
      });
      let nextTags = analyzed.moodTags;

      const aiCfg = useCanvasStore.getState().aiConfig;
      const canUseCloudVlm =
        aiCfg.enabled &&
        Boolean(aiCfg.platform ? aiCfg.platform.routes.vision : aiCfg.apiKey);
      if (canUseCloudVlm) {
        const ok = await confirmAction({
          title: "调用云端视觉模型分析情绪板？",
          description: "将发送当前参考图用于视觉维度识别（配色、构图、质感与氛围），按视觉读图计费。",
          confirmLabel: "确认分析",
        });
        if (useCanvasStore.getState().projectId !== startProjectId) return;
        if (ok) {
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
          ? "已完成情绪板 AI 维度分析"
          : "已完成情绪板本机维度分析",
      );
    } catch (err) {
      if (useCanvasStore.getState().projectId === startProjectId) {
        showToast(err instanceof Error ? err.message : "情绪板维度分析失败");
      }
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    setDraftName(node.name || "情绪板");
  }, [node.name]);

  useEffect(() => {
    if (isRenaming) {
      setDraftName(node.name || "情绪板");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isRenaming, node.name]);

  const commitRename = () => {
    const trimmed = draftName.trim() || "情绪板";
    if (trimmed !== node.name) {
      updateNode(node.id, { name: trimmed }, `已命名为「${trimmed}」`);
    }
    setRenamingNodeId(null);
  };

  const cancelRename = () => {
    setDraftName(node.name || "情绪板");
    setRenamingNodeId(null);
  };

  // Legacy / empty standalone moodboard created before grouping
  if (!isGrouped) {
    const count = node.images?.length || 0;
    const isFull = count >= 4;

    const triggerFilePicker = () => {
      if (isFull) return;
      fileInputRef.current?.click();
    };

    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
      if (isFull || !e.dataTransfer.types.includes("Files")) return;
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
      if (isFull) return;
      const files = Array.from(e.dataTransfer.files || []).filter((f) =>
        f.type.startsWith("image/"),
      );
      if (files.length) {
        void importImages(files, { boardId: node.id });
      }
    };

    return (
      <div className="relative">
        <NodeFrame
          toolbarActions={
            count ? (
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
                  {analyzing ? "分析中…" : "分析维度"}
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
          subtitle={`${count} / 4`}
          widthOverride={Math.max(node.width, 300)}
          onQuickExtend={() => connectMoodboardToExplore(node.id)}
          quickExtendTitle="将情绪板连接到探索"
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
            multiple
            accept="image/*"
            disabled={isFull}
            className="hidden"
            onChange={(e) => {
              void importImages(Array.from(e.target.files || []), { boardId: node.id });
              e.target.value = "";
            }}
          />

          {count === 0 ? (
            <div className="p-3">
              <div
                className={`flex h-[244px] flex-col items-center justify-center rounded-xl border border-dashed px-4 text-center transition ${
                  isDragging
                    ? "border-accent-bright bg-[var(--al-accent-tint)]"
                    : "border-line-strong bg-well/60"
                }`}
              >
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-ink-2">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <div className="text-[14px] font-medium text-ink">
                  {isDragging ? "松开以添加参考图" : "拖入图片，或按 ⌘V 粘贴"}
                </div>
                <div className="mt-1 text-[11.5px] text-muted">
                  JPG、PNG、WebP · 最多 4 张参考图
                </div>
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="nodrag nopan mt-4 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-4 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  上传图片
                </button>
              </div>
            </div>
          ) : (
            <div>
              {count === 1 ? (
                /* Full-bleed single image — stays exact same size whether selected or not */
                <div className="relative w-full overflow-hidden bg-well">
                  <SmoothImage
                    src={node.images![0]!}
                    alt="参考图 1"
                    draggable={false}
                    className="block min-h-[180px] max-h-[360px] h-auto w-full object-cover"
                  />
                </div>
              ) : (
                /* Full-bleed proportional collage — stays exact same size whether selected or not */
                <div
                  className={`grid gap-0.5 bg-well ${
                    count === 2 ? "aspect-[4/3] grid-cols-2" : "aspect-square grid-cols-2 grid-rows-2"
                  }`}
                >
                  {(node.images || []).slice(0, 4).map((src, idx) => (
                    <div
                      key={`${idx}-${src.slice(0, 24)}`}
                      className={`relative h-full w-full overflow-hidden bg-well ${
                        count === 3 && idx === 0 ? "row-span-2" : ""
                      }`}
                    >
                      <SmoothImage
                        src={src}
                        alt={`参考图 ${idx + 1}`}
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="nodrag nopan flex items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {node.analyzedColors?.length ? (
                    <span className="flex h-3.5 w-14 shrink-0 overflow-hidden rounded-full border border-white/15">
                      {node.analyzedColors.slice(0, 5).map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          className="flex-1"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                  ) : null}
                  <p className="min-w-0 flex-1 truncate text-[12px] leading-[18px] text-ink-2">
                    {node.tags?.length ? node.tags.slice(0, 4).join(" · ") : `${count} 张参考图`}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void runInlineAnalyze()}
                  title="自动分析画面风格与维度"
                  className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-surface-2 px-2 text-[11px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-60"
                >
                  {analyzing ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  ) : (
                    <Wand2 className="h-3 w-3 shrink-0" />
                  )}
                  <span>{analyzing ? "分析中…" : "分析"}</span>
                </button>
              </div>
              {selected && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  className="nodrag nopan space-y-2.5 border-t border-line bg-surface/60 px-3 py-2.5"
                >
                  <BoardImages
                    compact
                    hideSingleThumbnail
                    node={node}
                    update={(patch) => updateNode(node.id, patch)}
                  />
                  {!isFull && (
                    <button
                      type="button"
                      onClick={triggerFilePicker}
                      className={`nodrag nopan flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-dashed text-[11.5px] transition ${
                        isDragging
                          ? "border-accent-bright bg-[var(--al-accent-tint)] text-accent-bright"
                          : "border-line-strong text-ink-2 hover:border-accent-bright hover:text-ink"
                      }`}
                    >
                      ＋ 添加参考图 ({count}/4)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </NodeFrame>
      </div>
    );
  }

  const boardTitle = node.name || "情绪板";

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
            展开情绪板
          </>
        ) : (
          <>
            <ChevronsDownUp className="h-3.5 w-3.5 text-ink-2" />
            折叠情绪板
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
        解散情绪板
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
        <div className="flex h-[48px] items-center justify-between gap-2 rounded-[12px] border border-line bg-surface px-3">
          <span className="truncate text-[12px] text-ink-2">{members.length} 张参考图</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void runInlineAnalyze()}
              className="inline-flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-surface-2 px-2.5 text-[12px] font-medium text-ink transition hover:bg-fill-hover disabled:opacity-60"
            >
              {analyzing ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{analyzing ? "分析中…" : "分析维度"}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleMoodboardCollapse(node.id)}
              className="inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-primary px-2.5 text-[12px] font-medium text-primary-foreground transition hover:opacity-90"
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
                    aria-label="情绪板操作"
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
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              toggleMoodboardCollapse(node.id);
            }}
            className={`relative grid w-full gap-0.5 overflow-hidden bg-well ${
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
                  className={`relative h-full w-full overflow-hidden bg-well ${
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
              <div className="grid h-full w-full place-items-center text-[12px] text-muted">
                {members.length} 张参考图
              </div>
            )}
            {!selected && (
              <div className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md">
                {members.length} 张参考
              </div>
            )}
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
      className={`group relative rounded-[22px] border bg-[#112024]/55 transition-colors duration-200 ${
        selected
          ? "border-primary shadow-[0_0_0_1px_rgba(250,250,242,0.22)]"
          : "border-line-strong hover:border-primary/65"
      }`}
    >
      <NodeToolbar isVisible={Boolean(selected) && !isRenaming} position={Position.Top} offset={12}>
        <div className="altera-glass altera-toolbar-enter nodrag nopan flex items-center gap-0.5 rounded-full border border-white/10 px-2 py-1 text-[12px] text-ink shadow-xl">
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
                aria-label="情绪板操作"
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
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-[36px] w-[228px] items-center gap-2 rounded-[9px] border border-primary bg-[#10100f]/90 px-3">
              <LayoutGrid className="h-4 w-4 shrink-0 text-ink-2" />
              <input
                ref={inputRef}
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  else if (e.key === "Escape") cancelRename();
                }}
                className="w-full bg-transparent text-[14px] font-medium text-ink outline-none"
                placeholder="输入情绪板名称"
              />
            </div>
            <button
              type="button"
              onClick={commitRename}
              className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Check className="h-3.5 w-3.5" />
              完成
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingNodeId(node.id);
                }}
                title="点击修改情绪板名称"
                className="nodrag nopan flex min-w-0 items-center gap-2 text-left transition hover:opacity-85"
              >
                <LayoutGrid className="h-[18px] w-[18px] shrink-0 text-ink-2" />
                <span className="truncate text-[15.5px] font-semibold text-ink">{boardTitle}</span>
              </button>
              <span className="shrink-0 text-[13px] text-ink-2">{members.length} 张参考</span>
            </div>

            <div className="nodrag nopan flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMoodboardCollapse(node.id);
                }}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-[13px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
                折叠
              </button>
              <Popover.Root open={headerMenuOpen} onOpenChange={setHeaderMenuOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    aria-label="情绪板操作"
                    className="grid h-[34px] w-[34px] place-items-center rounded-[9px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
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
        className="altera-handle !-right-1.5 !border-primary/70 !bg-[#191918]"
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

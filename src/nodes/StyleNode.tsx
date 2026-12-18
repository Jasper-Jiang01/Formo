import { exploreEdges, selectNodes } from "@/store/graphIndex.ts";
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
  Link2,
  MoreHorizontal,
  Pencil,
  Ungroup,
  Upload,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { ASSET_CARD_MIN_WIDTH } from "@core/assetTransforms.ts";
import {
  COLLAPSED_BOARD_WIDTH,
  computeCollapsedPreviewLayout,
} from "@core/moodboard.ts";
import { BoardImages } from "@/components/nodes/BoardImages.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { QuickExtendButton } from "@/nodes/QuickExtendButton.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const selectNode = useCanvasStore((s) => s.selectNode);
  const importImages = useCanvasStore((s) => s.importImages);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const saveCollection = useCanvasStore((s) => s.saveCollection);
  const isRenaming = useCanvasStore((s) => s.renamingNodeId === node.id);
  const edgeAwakened = useCanvasStore(
    (s) => s.hoveredEdge?.from === node.id || s.hoveredEdge?.to === node.id,
  );
  const setRenamingNodeId = useCanvasStore((s) => s.setRenamingNodeId);
  const toggleMoodboardCollapse = useCanvasStore((s) => s.toggleMoodboardCollapse);
  const ungroupMoodboard = useCanvasStore((s) => s.ungroupMoodboard);
  const connectMoodboardToExplore = useCanvasStore((s) => s.connectMoodboardToExplore);

  const members = useCanvasStore(useShallow((s) => selectNodes(s.nodes).members.get(node.id) ?? []));
  const isGrouped = members.length > 0;
  const connectedExploreId = useCanvasStore((s) => {
    const targets = exploreEdges(s.nodes, s.edges, node.id);
    return targets.length === 1 ? targets[0]?.to : undefined;
  });

  const [draftName, setDraftName] = useState(node.name || "情绪板");
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const previewRects = useMemo(
    () => (node.collapsed && isGrouped ? computeCollapsedPreviewLayout(members, 330, 112) : []),
    [node.collapsed, isGrouped, members],
  );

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
      <NodeFrame
        toolbarActions={
          count ? (
            <button
              type="button"
              onClick={() => saveCollection(node.id)}
              className="inline-flex h-7 items-center rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
            >
              收藏到本机
            </button>
          ) : null
        }
        node={node}
        selected={Boolean(selected)}
        subtitle={(node.name || "情绪板") + " · " + count + "/4"}
        widthOverride={count >= 2 ? 560 : Math.max(node.width, ASSET_CARD_MIN_WIDTH)}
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
            <div className="space-y-2.5 p-2.5">
              <BoardImages node={node} update={(patch) => updateNode(node.id, patch)} />
              <button
                type="button"
                disabled={isFull}
                onClick={triggerFilePicker}
                className={`nodrag nopan flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed p-2 text-[11.5px] transition ${
                  isFull
                    ? "cursor-not-allowed border-line text-muted"
                    : isDragging
                      ? "border-accent-bright bg-[var(--al-accent-tint)] text-accent-bright"
                      : "cursor-pointer border-line-strong text-ink-2 hover:border-accent-bright hover:text-ink"
                }`}
              >
                {isFull ? "已满 · 移除图片后再添加" : "＋ 拖入或选择参考图 · 最多 4 张"}
              </button>
              {node.tags?.length ? (
                <p className="text-[11px] text-ink-2">{node.tags.join(" · ")}</p>
              ) : null}
              <p className="text-[10px] text-muted">框选画布上多张参考图也可直接打组创建情绪板</p>
            </div>
          )}
        </div>
      </NodeFrame>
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

  // Collapsed Moodboard Summary Card (`04.03.06` & `04.03.09`)
  if (node.collapsed) {
    return (
      <section
        data-board-id={node.id}
        data-node-card
        style={{ width: COLLAPSED_BOARD_WIDTH }}
        className={`group relative rounded-[17px] border bg-[#112024]/95 transition-colors duration-200 ${
          selected
            ? "border-primary shadow-[0_0_0_1px_rgba(250,250,242,0.22)]"
            : "border-line-strong hover:border-primary/65"
        }`}
      >
        <NodeToolbar isVisible={Boolean(selected) && !isRenaming} position={Position.Top} offset={12}>
          <div className="altera-glass altera-toolbar-enter nodrag nopan flex items-center gap-0.5 rounded-full border border-white/10 px-2 py-1 text-[12px] text-ink shadow-xl">
            <button
              type="button"
              onClick={() => toggleMoodboardCollapse(node.id)}
              className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
              展开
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

        {/* Header */}
        <div className="flex cursor-grab items-center justify-between px-4 pt-3 pb-2.5 active:cursor-grabbing">
          {isRenaming ? (
            <div
              className="nodrag nopan flex w-full items-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-1 items-center gap-2 rounded-[9px] border border-primary bg-[#10100f]/90 px-2.5 py-1.5">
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
                  className="w-full bg-transparent text-[13.5px] font-medium text-ink outline-none"
                  placeholder="输入情绪板名称"
                />
              </div>
              <button
                type="button"
                onClick={commitRename}
                className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-[9px] bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
              >
                <Check className="h-3.5 w-3.5" />
                完成
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingNodeId(node.id);
                }}
                title="点击修改情绪板名称"
                className="nodrag nopan flex min-w-0 items-center gap-2 text-left transition hover:opacity-85"
              >
                <LayoutGrid className="h-4 w-4 shrink-0 text-ink-2" />
                <span className="truncate text-[14.5px] font-semibold text-ink">{boardTitle}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMoodboardCollapse(node.id);
                }}
                className="nodrag nopan inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-[9px] bg-primary px-3 text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
                展开
              </button>
            </>
          )}
        </div>

        {/* Proportional spatial thumbnail preview (`04.03.06`) */}
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            toggleMoodboardCollapse(node.id);
          }}
          className="relative mx-3.5 h-[112px] overflow-hidden rounded-[10px] bg-[#0b1518]/70"
        >
          {previewRects.map(({ node: m, left, top, width, height }) => (
            <div
              key={m.id}
              style={{ left, top, width, height }}
              className="absolute overflow-hidden rounded-[7px] border border-[#fafaf2]/15 bg-surface"
            >
              {m.image ? (
                <SmoothImage
                  src={m.image}
                  alt={m.name || "参考图"}
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-[10px] text-muted">
                  空
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-[12.5px] text-ink-2">{members.length} 张参考</span>
          {connectedExploreId ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                selectNode(connectedExploreId);
              }}
              className="nodrag nopan inline-flex h-[32px] items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium text-[#23afd0] transition hover:bg-[#00a2c7]/15"
            >
              <Link2 className="h-3.5 w-3.5" />
              已连接探索
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                connectMoodboardToExplore(node.id);
              }}
              className="nodrag nopan inline-flex h-[32px] items-center gap-1.5 rounded-[9px] border border-line bg-[#222221] px-3 text-[12.5px] font-medium text-ink transition hover:border-line-strong hover:bg-fill-hover"
            >
              <GitBranch className="h-3.5 w-3.5" />
              整组连接
            </button>
          )}
        </div>

        {/* Source handle & quick-connect button */}
        <Handle
          type="source"
          position={Position.Right}
          className="altera-handle !-right-1.5 !border-primary/70 !bg-[#191918]"
        />
        <QuickExtendButton
          visible
          accentRing
          awakened={edgeAwakened}
          title="整组连接到创意探索"
          onClick={() => connectMoodboardToExplore(node.id)}
        />
      </section>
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

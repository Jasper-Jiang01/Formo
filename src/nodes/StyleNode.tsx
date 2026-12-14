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
  LayoutGrid,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Ungroup,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  COLLAPSED_BOARD_WIDTH,
  computeCollapsedPreviewLayout,
} from "@core/moodboard.ts";
import { BoardImages } from "@/components/nodes/BoardImages.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const StyleNode = memo(function StyleNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const selectNode = useCanvasStore((s) => s.selectNode);
  const importImages = useCanvasStore((s) => s.importImages);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const saveCollection = useCanvasStore((s) => s.saveCollection);
  const isRenaming = useCanvasStore((s) => s.renamingNodeId === node.id);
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
  const inputRef = useRef<HTMLInputElement>(null);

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
    return (
      <NodeFrame
        toolbarActions={
          count ? (
            <button
              type="button"
              onClick={() => saveCollection(node.id)}
              className="rounded-lg px-2 py-1 text-ink-2 hover:bg-fill-hover"
            >
              收藏到本机
            </button>
          ) : null
        }
        node={node}
        selected={Boolean(selected)}
        subtitle={(node.name || "情绪板") + " · " + count + "/4"}
      >
        <div data-board-id={node.id} className="space-y-2 p-2">
          <BoardImages node={node} update={(patch) => updateNode(node.id, patch)} />
          <label className="nodrag nopan grid cursor-pointer place-items-center rounded-lg border border-dashed border-line-strong p-2 text-[11px] text-ink-2 hover:border-accent-bright">
            {count === 4 ? "已满 · 移除图片后再添加" : "＋ 拖入或选择参考图 · 最多 4 张"}
            <input
              type="file"
              multiple
              accept="image/*"
              disabled={count === 4}
              className="hidden"
              onChange={(e) => {
                void importImages(Array.from(e.target.files || []), { boardId: node.id });
                e.target.value = "";
              }}
            />
          </label>
          {node.tags?.length ? (
            <p className="text-[11px] text-ink-2">{node.tags.join(" · ")}</p>
          ) : null}
          <p className="text-[10px] text-muted">框选画布上多张参考图也可直接打组创建情绪板</p>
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
        <GitBranch className="h-3.5 w-3.5 text-[#31d1e9]" />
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
            ? "border-[#31d1e9] shadow-[0_0_0_1px_rgba(49,209,233,0.3)]"
            : "border-[#29525a] hover:border-[#31d1e9]/65"
        }`}
      >
        <NodeToolbar isVisible={Boolean(selected) && !isRenaming} position={Position.Top} offset={12}>
          <div className="altera-glass altera-toolbar-enter nodrag nopan flex h-12 items-center gap-1 rounded-[14px] border border-line-strong px-2 text-xs text-ink shadow-2xl">
            <button
              type="button"
              onClick={() => toggleMoodboardCollapse(node.id)}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
              展开
            </button>
            <button
              type="button"
              onClick={() => connectMoodboardToExplore(node.id)}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] bg-accent/20 px-3.5 font-medium text-accent-bright transition hover:bg-accent/30"
            >
              <GitBranch className="h-3.5 w-3.5" />
              整组连接
            </button>
            <Popover.Root open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  aria-label="情绪板操作"
                  className="grid h-[34px] w-[34px] place-items-center rounded-[9px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                >
                  <MoreHorizontal className="h-4 w-4" />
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
              <div className="flex flex-1 items-center gap-2 rounded-[9px] border border-[#31d1e9] bg-[#10100f]/90 px-2.5 py-1.5">
                <LayoutGrid className="h-4 w-4 shrink-0 text-[#31d1e9]" />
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
                <LayoutGrid className="h-4 w-4 shrink-0 text-[#31d1e9]" />
                <span className="truncate text-[14.5px] font-semibold text-ink">{boardTitle}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMoodboardCollapse(node.id);
                }}
                className="nodrag nopan inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-[9px] bg-accent/20 px-3 text-[12.5px] font-medium text-accent-bright transition hover:bg-accent/30"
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
                <img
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
              className="nodrag nopan inline-flex h-[32px] items-center gap-1.5 rounded-[9px] border border-line bg-[#222221] px-3 text-[12.5px] font-medium text-ink transition hover:border-[#31d1e9]/60 hover:text-[#31d1e9]"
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
          className="altera-handle !-right-1.5 !border-[#31d1e9] !bg-[#191918]"
        />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            connectMoodboardToExplore(node.id);
          }}
          title="整组连接到创意探索"
          aria-label="整组连接到创意探索"
          className="nodrag nopan absolute top-1/2 -right-3.5 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-[#31d1e9] bg-[#191918] text-ink shadow-md transition hover:scale-110 hover:bg-[#31d1e9] hover:text-[#111]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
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
          ? "border-[#31d1e9] shadow-[0_0_0_1px_rgba(49,209,233,0.28)]"
          : "border-[#29525a] hover:border-[#31d1e9]/60"
      }`}
    >
      <NodeToolbar isVisible={Boolean(selected) && !isRenaming} position={Position.Top} offset={12}>
        <div className="altera-glass altera-toolbar-enter nodrag nopan flex h-12 items-center gap-1 rounded-[14px] border border-line-strong px-2 text-xs text-ink shadow-2xl">
          <button
            type="button"
            onClick={() => setRenamingNodeId(node.id)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Pencil className="h-3.5 w-3.5" />
            重命名
          </button>
          <button
            type="button"
            onClick={() => toggleMoodboardCollapse(node.id)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            折叠
          </button>
          <button
            type="button"
            onClick={() => connectMoodboardToExplore(node.id)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] bg-accent/20 px-3.5 font-medium text-accent-bright transition hover:bg-accent/30"
          >
            <GitBranch className="h-3.5 w-3.5" />
            整组连接
          </button>
          <Popover.Root open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label="情绪板操作"
                className="grid h-[34px] w-[34px] place-items-center rounded-[9px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <MoreHorizontal className="h-4 w-4" />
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
            <div className="flex h-[36px] w-[228px] items-center gap-2 rounded-[9px] border border-[#31d1e9] bg-[#10100f]/90 px-3">
              <LayoutGrid className="h-4 w-4 shrink-0 text-[#31d1e9]" />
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
                <LayoutGrid className="h-[18px] w-[18px] shrink-0 text-[#31d1e9]" />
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
        className="altera-handle !-right-1.5 !border-[#31d1e9] !bg-[#191918]"
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          connectMoodboardToExplore(node.id);
        }}
        title="整组连接到创意探索"
        aria-label="整组连接到创意探索"
        className="nodrag nopan absolute top-1/2 -right-3.5 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-[#31d1e9] bg-[#191918] text-ink shadow-md transition hover:scale-110 hover:bg-[#31d1e9] hover:text-[#111]"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </section>
  );
});

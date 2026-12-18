import { Copy, Folder, Maximize2, Minimize2, Ungroup } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { GroupSectionNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const GroupSectionNode = memo(function GroupSectionNode({
  data,
  selected,
}: GroupSectionNodeProps) {
  const { group, width, height, memberCount, summary } = data;
  const renameCanvasGroup = useCanvasStore((s) => s.renameCanvasGroup);
  const toggleCanvasGroupCollapse = useCanvasStore((s) => s.toggleCanvasGroupCollapse);
  const duplicateCanvasGroup = useCanvasStore((s) => s.duplicateCanvasGroup);
  const ungroupCanvasGroup = useCanvasStore((s) => s.ungroupCanvasGroup);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(group.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(group.name);
  }, [group.name]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commitName = () => {
    setEditing(false);
    const clean = draft.trim();
    if (clean && clean !== group.name) {
      renameCanvasGroup(group.id, clean);
    } else {
      setDraft(group.name);
    }
  };

  if (group.collapsed) {
    return (
      <div
        style={{ width, height }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if ((e.target as HTMLElement).closest("button, input, textarea, .nodrag")) return;
          toggleCanvasGroupCollapse(group.id);
        }}
        className={`group/sec flex flex-col justify-center rounded-2xl border bg-surface/95 px-3.5 py-2.5 shadow-[var(--al-shadow-float)] backdrop-blur-md transition ${
          selected
            ? "border-primary ring-2 ring-primary/20"
            : "border-line-strong hover:border-primary/65"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl border border-line bg-well text-ink">
              <Folder className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              {editing ? (
                <input
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitName();
                    if (e.key === "Escape") {
                      setDraft(group.name);
                      setEditing(false);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="nodrag nopan w-36 rounded-md border border-primary bg-well px-1.5 py-0.5 text-xs font-medium text-ink outline-none"
                />
              ) : (
                <div
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditing(true);
                  }}
                  className="truncate text-[13px] font-medium text-ink"
                  title="双击重命名，或双击卡片空白处展开"
                >
                  {group.name}
                </div>
              )}
              <div className="truncate text-[11px] text-muted">
                {memberCount} 个节点{summary ? ` · ${summary}` : ""}
              </div>
            </div>
          </div>

          <div className="nodrag nopan flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="展开分组"
              aria-label="展开分组"
              onClick={(e) => {
                e.stopPropagation();
                toggleCanvasGroupCollapse(group.id);
              }}
              className="grid h-7 w-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="复制整组"
              aria-label="复制整组"
              onClick={(e) => {
                e.stopPropagation();
                duplicateCanvasGroup(group.id);
              }}
              className="grid h-7 w-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="解散分组 (⇧⌘G)"
              aria-label="解散分组"
              onClick={(e) => {
                e.stopPropagation();
                ungroupCanvasGroup(group.id);
              }}
              className="grid h-7 w-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <Ungroup className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{ width, height }}
      className={`group/sec pointer-events-none relative rounded-[22px] border transition ${
        selected
          ? "border-primary/80 bg-white/[0.035] ring-1 ring-primary/20"
          : "border-line-strong/80 bg-white/[0.018] hover:border-line-strong"
      }`}
    >
      {/* Draggable Header Bar */}
      <div
        className={`pointer-events-auto flex h-10 cursor-grab items-center justify-between gap-2 rounded-t-[21px] border-b px-3.5 active:cursor-grabbing ${
          selected ? "border-primary/30 bg-surface/85 backdrop-blur-md" : "border-line/70 bg-surface/65 backdrop-blur-md"
        } backdrop-blur-sm`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Folder className="h-3.5 w-3.5 shrink-0 text-ink-2" />
          {editing ? (
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitName();
                if (e.key === "Escape") {
                  setDraft(group.name);
                  setEditing(false);
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className="nodrag nopan w-44 rounded-md border border-primary bg-well px-1.5 py-0.5 text-xs font-medium text-ink outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(true);
              }}
              title="双击重命名，拖住标题栏移动整组"
              className="truncate text-[12.5px] font-medium text-ink"
            >
              {group.name}
            </span>
          )}
          <span className="shrink-0 rounded-md bg-well/80 px-1.5 py-0.5 text-[10.5px] text-muted">
            {memberCount}
          </span>
        </div>

        <div className="nodrag nopan flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="折叠分组"
            aria-label="折叠分组"
            onClick={(e) => {
              e.stopPropagation();
              toggleCanvasGroupCollapse(group.id);
            }}
            className="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="复制整组"
            aria-label="复制整组"
            onClick={(e) => {
              e.stopPropagation();
              duplicateCanvasGroup(group.id);
            }}
            className="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="解散分组 (⇧⌘G)"
            aria-label="解散分组"
            onClick={(e) => {
              e.stopPropagation();
              ungroupCanvasGroup(group.id);
            }}
            className="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <Ungroup className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
});

import * as Popover from "@radix-ui/react-popover";
import { Copy, Ellipsis, Pencil, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ProjectMeta } from "@core/projects.ts";
import { NODE_ICON_SRC } from "@/components/chrome/NodePreviewCard.tsx";
import { MoonPosters } from "./WorkspaceShowcase.tsx";

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚更新";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN");
}

function ProjectCover({ project }: { project: ProjectMeta }) {
  const icon = project.template === "icon-color" ? "palette" : project.nodeCount > 1 ? "generate" : "brief";
  return (
    <div
      className="relative grid aspect-[1.9] w-full shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-well transition-colors group-hover:border-line-strong"
      style={{
        backgroundImage: `radial-gradient(ellipse at 50% 110%, color-mix(in srgb, ${project.accent} 30%, transparent), transparent 90%), radial-gradient(circle, var(--al-dot) 1px, transparent 1px)`,
        backgroundSize: "100% 100%, 16px 16px",
      }}
    >
      {project.template === "poster-demo" ? (
        <div className="w-[76%] @container">
          <MoonPosters />
        </div>
      ) : (
        <div className="relative grid w-full place-items-center">
          {project.nodeCount > 1 && (
            <svg
              aria-hidden="true"
              viewBox="0 0 320 100"
              className="absolute top-1/2 w-full -translate-y-1/2 fill-none stroke-ink-2/35"
            >
              <path d="M-2 8 C82 8 63 50 135 50 H185 C250 50 230 12 322 12 M-2 92 C82 92 63 50 135 50 M185 50 C250 50 230 88 322 88" />
            </svg>
          )}
          <img
            alt=""
            src={NODE_ICON_SRC[icon]}
            className="relative w-[19%] rounded-[24%] shadow-lg transition-transform motion-safe:group-hover:scale-105"
          />
        </div>
      )}
      <span className="absolute bottom-3 left-3 rounded-md bg-surface/85 px-2 py-1 text-[11px] text-ink-2">
        {project.nodeCount} 个节点
      </span>
    </div>
  );
}

interface TileProps {
  project: ProjectMeta;
  list: boolean;
  favorite: boolean;
  onFavorite: () => void;
  onOpen: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function ProjectTile({
  project,
  list,
  favorite,
  onFavorite,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: TileProps) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const type = { blank: "自由画布", "icon-color": "图标调色", "poster-demo": "海报探索" }[project.template];
  const action = "flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-fill-hover";
  return (
    <article
      onClick={() => {
        if (!editing && !menu) onOpen();
      }}
      className={`group relative flex min-w-0 gap-1 ${
        !editing ? "cursor-pointer" : ""
      } ${list ? "items-center border-b border-line py-3" : "items-end"}`}
    >
      <div className={`flex min-w-0 flex-1 ${list ? "items-center gap-4" : "flex-col gap-3"}`}>
        {!list && <ProjectCover project={project} />}
        {list && (
          <img
            alt=""
            src={
              NODE_ICON_SRC[
                project.template === "icon-color"
                  ? "palette"
                  : project.template === "blank"
                    ? "generate"
                    : "style"
              ]
            }
            className="size-9"
          />
        )}
        <div className={`min-w-0 flex-1 ${list ? "" : "pr-16"}`}>
          {editing ? (
            <input
              autoFocus
              aria-label="项目名称"
              defaultValue={project.name}
              onClick={(e) => e.stopPropagation()}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (name && name !== project.name) onRename(name);
                setEditing(false);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape") e.currentTarget.value = project.name;
                if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
              }}
              className="w-full rounded bg-well px-1 text-sm ring-1 ring-accent"
            />
          ) : (
            <button
              type="button"
              className="block w-full cursor-pointer truncate text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onClick={(e) => {
                e.stopPropagation();
                onOpen();
              }}
            >
              {project.name}
            </button>
          )}
          <div className="mt-1 text-xs text-ink-2">
            {type} · {formatRelativeTime(project.updatedAt)}
          </div>
        </div>
      </div>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex ${list ? "" : "absolute right-0 bottom-3"}`}
      >
        <button
          type="button"
          aria-label={favorite ? "取消收藏" : "收藏项目"}
          aria-pressed={favorite}
          onClick={(e) => {
            e.stopPropagation();
            onFavorite();
          }}
          className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-fill-hover aria-pressed:text-ink"
        >
          <Star size={15} fill={favorite ? "currentColor" : "none"} />
        </button>
        <Popover.Root open={menu} onOpenChange={setMenu}>
          <Popover.Trigger
            aria-label="项目操作"
            onClick={(e) => e.stopPropagation()}
            className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-fill-hover"
          >
            <Ellipsis size={18} />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={4}
              onClick={(e) => e.stopPropagation()}
              className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-[13px] text-ink"
              onCloseAutoFocus={(e) => {
                if (editing) e.preventDefault();
              }}
            >
              <button
                type="button"
                className={action}
                onClick={() => {
                  setMenu(false);
                  setEditing(true);
                }}
              >
                <Pencil size={14} />
                重命名
              </button>
              <button
                type="button"
                className={action}
                onClick={() => {
                  setMenu(false);
                  onDuplicate();
                }}
              >
                <Copy size={14} />
                复制项目
              </button>
              <button
                type="button"
                className={action}
                onClick={() => {
                  setMenu(false);
                  if (window.confirm(`确定删除项目「${project.name}」吗？此操作不可撤销。`)) onDelete();
                }}
              >
                <Trash2 size={14} />
                删除项目
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </article>
  );
}

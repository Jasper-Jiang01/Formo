import * as Popover from "@radix-ui/react-popover";
import {
  ArrowRight,
  Clock,
  Copy,
  FolderOpen,
  Layers,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Search,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { AuthUser } from "@core/auth.ts";
import type { ProjectMeta, ProjectTemplate } from "@core/projects.ts";

interface WorkspaceHomeProps {
  projects: ProjectMeta[];
  user: AuthUser | null;
  onOpenProject: (id: string) => void;
  onCreateProject: (name: string, template: ProjectTemplate) => Promise<void>;
  onRenameProject: (id: string, name: string) => void;
  onDuplicateProject: (id: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
}

const TEMPLATES: Array<{
  id: ProjectTemplate;
  title: string;
  desc: string;
  icon: string;
  defaultName: string;
}> = [
  {
    id: "blank",
    title: "空白画布",
    desc: "从零自由搭建参考、需求与探索节点",
    icon: "/node-icons/explore.png",
    defaultName: "新灵感探索",
  },
  {
    id: "icon-color",
    title: "图标 / 视觉调色",
    desc: "预置无字纯视觉链路，上传图标即发散多套配色",
    icon: "/node-icons/palette.png",
    defaultName: "图标配色探索",
  },
  {
    id: "poster-demo",
    title: "海报 3 方向示例",
    desc: "基于「月球漫游」完整画布，体验跨版混搭与导出",
    icon: "/node-icons/moodboard.png",
    defaultName: "活动海报探索",
  },
];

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

function BrandEmblem() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-4 w-4 text-ink">
      <circle cx="10" cy="5.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="14.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
      <circle cx="10" cy="14.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="5.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
    </svg>
  );
}

export function WorkspaceHome({
  projects,
  user,
  onOpenProject,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenAuth,
  onSignOut,
}: WorkspaceHomeProps) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, query]);

  const handleQuickCreate = async (template: ProjectTemplate, defaultName: string) => {
    if (creating) return;
    setCreating(true);
    try {
      await onCreateProject(defaultName, template);
    } finally {
      setCreating(false);
    }
  };

  const commitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) onRenameProject(id, clean);
    setRenamingId(null);
  };

  return (
    <div className="altera-grid h-screen w-screen overflow-y-auto text-ink">
      {/* Sticky Top Header */}
      <header className="altera-glass sticky top-0 z-20 border-b border-line px-6 py-3">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-xl border border-line bg-surface-2">
              <BrandEmblem />
            </span>
            <div>
              <div className="text-[14.5px] font-semibold tracking-tight text-ink">Altera 工作台</div>
              <div className="text-[11px] text-muted">本地优先 · AI 灵感探索画布</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative hidden w-60 sm:block">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索项目…"
                className="h-9 w-full rounded-xl border border-line bg-well pr-3 pl-8 text-[12.5px] text-ink placeholder:text-muted/70 focus:border-accent-bright"
              />
            </div>

            <button
              type="button"
              disabled={creating}
              onClick={() => void handleQuickCreate("blank", `未命名探索 ${projects.length + 1}`)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              新建项目
            </button>

            {user ? (
              <Popover.Root>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-2.5 text-[12.5px] text-ink hover:border-line-strong"
                  >
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.name || ""}
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    ) : (
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-accent/25 text-[10.5px] font-semibold text-accent-bright">
                        {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="max-w-[120px] truncate">{user.name || user.email}</span>
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    align="end"
                    sideOffset={8}
                    className="altera-glass z-50 w-52 rounded-2xl border border-line p-2 text-xs text-ink"
                  >
                    <div className="border-b border-line px-2 py-1.5">
                      <div className="truncate font-medium text-ink">{user.name}</div>
                      {user.email && <div className="truncate text-[11px] text-muted">{user.email}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-rose-400 hover:bg-rose-500/12"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      退出登录
                    </button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 text-[12.5px] text-ink-2 hover:border-line-strong hover:text-ink"
              >
                <LogIn className="h-3.5 w-3.5" />
                登录 / 注册
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-6 py-8">
        {/* Quick Start Templates */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[12.5px] font-medium tracking-wide text-muted">快速开始</h2>
            {!user && (
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
                <UserIcon className="h-3 w-3" />
                当前为本机游客模式，画布自动保存在浏览器 IndexedDB
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={creating}
                onClick={() => void handleQuickCreate(tpl.id, tpl.defaultName)}
                className="altera-tile-enter group flex items-center gap-3.5 rounded-2xl border border-line bg-surface p-4 text-left hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_10px_28px_-14px_rgba(0,0,0,0.65)] disabled:opacity-50"
              >
                <img
                  src={tpl.icon}
                  alt={tpl.title}
                  draggable={false}
                  className="h-11 w-11 shrink-0 rounded-xl object-contain shadow-sm transition-transform duration-200 group-hover:scale-105"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-medium text-ink">{tpl.title}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted">
                    {tpl.desc}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Recent Projects Grid */}
        <section className="mt-9">
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-[13px] font-medium text-ink-2">
              我的项目 <span className="ml-1 text-muted">({filtered.length})</span>
            </h2>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface/50 py-14 text-center">
              <FolderOpen className="mb-2.5 h-8 w-8 text-muted/70" />
              <div className="text-sm text-ink-2">没有找到匹配的项目</div>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-3 rounded-xl border border-line bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:text-ink"
              >
                清空搜索
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((project) => (
                <div
                  key={project.id}
                  onClick={() => {
                    if (renamingId !== project.id) onOpenProject(project.id);
                  }}
                  className="altera-tile-enter group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-line bg-surface hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_30px_-14px_rgba(0,0,0,0.65)]"
                >
                  {/* Visual Canvas Preview Header */}
                  <div
                    className="relative flex h-32 items-center justify-center overflow-hidden border-b border-line bg-well"
                    style={{
                      backgroundImage: `radial-gradient(circle at 25% 20%, color-mix(in srgb, ${project.accent} 24%, transparent), transparent 65%), radial-gradient(circle at center, var(--al-dot) 1px, transparent 1px)`,
                      backgroundSize: "100% 100%, 18px 18px",
                    }}
                  >
                    <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface/85 px-3.5 py-2 backdrop-blur-md">
                      <img
                        src={
                          project.template === "icon-color"
                            ? "/node-icons/palette.png"
                            : project.template === "poster-demo"
                              ? "/node-icons/moodboard.png"
                              : "/node-icons/explore.png"
                        }
                        alt=""
                        draggable={false}
                        className="h-6 w-6 rounded-md object-contain"
                      />
                      <span className="text-xs font-medium text-ink-2">
                        {project.nodeCount} 个节点
                      </span>
                    </div>

                    {/* Hover Actions */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-2.5 right-2.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100"
                    >
                      <button
                        type="button"
                        title="重命名"
                        onClick={() => {
                          setRenamingId(project.id);
                          setRenameDraft(project.name);
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface/90 text-ink-2 backdrop-blur hover:border-line-strong hover:text-ink"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="复制项目"
                        onClick={() => void onDuplicateProject(project.id)}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface/90 text-ink-2 backdrop-blur hover:border-line-strong hover:text-ink"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="删除项目"
                        onClick={() => {
                          if (window.confirm(`确定删除项目「${project.name}」吗？此操作不可撤销。`)) {
                            void onDeleteProject(project.id);
                          }
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface/90 text-muted backdrop-blur hover:border-rose-500/40 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      {renamingId === project.id ? (
                        <input
                          autoFocus
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(project.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitRename(project.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          className="w-full rounded-lg border border-accent-bright bg-well px-2 py-0.5 text-[13.5px] font-medium text-ink"
                        />
                      ) : (
                        <div className="truncate text-[14px] font-medium text-ink">
                          {project.name}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatRelativeTime(project.updatedAt)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Layers className="h-3 w-3" />
                          {project.template === "icon-color"
                            ? "纯视觉"
                            : project.template === "poster-demo"
                              ? "海报探索"
                              : "自由画布"}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

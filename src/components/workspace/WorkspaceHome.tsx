import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as Popover from "@radix-ui/react-popover";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import {
  ArrowUpRight,
  ChevronRight,
  Copy,
  FolderClosed,
  FolderOpen,
  House,
  LayoutGrid,
  LayoutTemplate,
  List,
  Settings2,
  Sparkles,
  UserRound,
  ArrowRight,
  LogOut,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { AuthUser } from "@core/auth.ts";
import type {
  DuplicateProjectResult,
  HeroRemixPreset,
  ProjectMeta,
  ProjectTemplate,
} from "@core/projects.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import { SmoothImage, preloadImages } from "@/components/ui/SmoothImage.tsx";
import { trackEvent } from "@core/telemetry.ts";
import { HeroPlayground } from "./HeroPlayground.tsx";
import { ProjectTile } from "./ProjectTile.tsx";
import { MoonPosters } from "./WorkspaceShowcase.tsx";

import { useCanvasStore } from "@/store/canvasStore.ts";

const Settings = lazy(() =>
  import("../chrome/ModelSettingsDialog.tsx").then((m) => ({ default: m.ModelSettingsDialog })),
);

interface WorkspaceHomeProps {
  projects: ProjectMeta[];
  user: AuthUser | null;
  onOpenProject: (id: string) => void;
  onOpenFocusMode: (demoPreset?: HeroRemixPreset) => void;
  onCreateProject: (
    name: string,
    template: ProjectTemplate,
    remixPreset?: HeroRemixPreset,
  ) => Promise<void>;
  onCreateFromGraph: (
    name: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    accent?: string,
  ) => Promise<void>;
  onRenameProject: (id: string, name: string) => void;
  onDuplicateProject: (id: string) => Promise<DuplicateProjectResult | null>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
}

const showcaseTemplates = [
  {
    id: "poster-demo" as const,
    artwork: "/templates/studio-poster.png",
    tag: "海报 · 报名卡",
    engineBadge: "本机即用 · 可混搭",
    title: "多方案海报与跨稿混搭",
    desc: "借 A 稿配色、留 B 稿版式，替换文案即可导出 SVG",
    cover: "",
    imgClass: "",
    frameClass: "bg-gradient-to-br from-[#16192c] via-[#1c2338] to-[#2b1f26]",
    name: "活动海报混搭",
  },
  {
    id: "ecommerce-scene" as const,
    artwork: "/templates/studio-phone.png",
    tag: "电商 · 小红书",
    engineBadge: "需云端生图",
    title: "产品主图场景发散",
    desc: "锁住瓶身结构，一键发散 3 组商业光影场景",
    cover: "/templates/ecommerce-hero.jpg",
    imgClass: "h-full w-full object-cover object-[center_20%]",
    frameClass: "bg-[#1a1816]",
    name: "电商主图发散",
  },
  {
    id: "ip-style" as const,
    artwork: "/templates/studio-rabbit.png",
    tag: "IP · 角色视觉",
    engineBadge: "需云端生图",
    title: "角色场景与氛围发散",
    desc: "保持角色造型，快速探索多世界观与光影氛围",
    cover: "/templates/ip-character.jpg",
    imgClass: "h-full w-full object-cover object-[center_18%]",
    frameClass: "bg-[#12141a]",
    name: "IP 角色视觉发散",
  },
  {
    id: "icon-color" as const,
    artwork: "/templates/studio-forest.png",
    tag: "App 图标 · 品牌",
    engineBadge: "需云端生图",
    title: "图标配色与材质发散",
    desc: "连入色板控色，批量探索玻璃与金属质感方案",
    cover: "/templates/app-icon.jpg",
    imgClass: "h-full w-full object-contain p-3",
    frameClass: "bg-[#09090c]",
    name: "图标配色探索",
  },
] as const;

const pages = [
  { title: "首页", icon: House },
  { title: "我的项目", icon: FolderClosed },
  { title: "已收藏", icon: Star },
  { title: "画布模板", icon: LayoutTemplate },
] as const;

const favoritesKey = "altera_favorites_v1";
function readFavorites(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
    return Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const tool =
  "grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink aria-pressed:bg-white/[0.18] aria-pressed:text-ink";
const row =
  "flex h-10 2xl:h-11 w-full items-center gap-3 rounded-[10px] px-3.5 text-[13.5px] 2xl:text-[14px] font-normal text-ink-2 transition hover:bg-white/[0.05] hover:text-ink aria-[current=page]:bg-white/[0.09] aria-[current=page]:text-ink";

function preloadTemplateCovers() {
  preloadImages(showcaseTemplates.map((tpl) => tpl.cover).filter(Boolean));
}

export function WorkspaceHome({
  projects,
  user,
  onOpenProject,
  onOpenFocusMode,
  onCreateProject,
  onCreateFromGraph,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenAuth,
  onSignOut,
}: WorkspaceHomeProps) {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const openSettings = useCanvasStore((s) => s.setSettingsOpen);
  const [page, setPage] = useState<(typeof pages)[number]["title"]>("我的项目");
  const [query, setQuery] = useState("");
  const [list, setList] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [creating, setCreating] = useState(false);
  const [favorites, setFavorites] = useState(readFavorites);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const home = page === "首页";
  const keyword = query.trim().toLowerCase();
  const filtered = projects.filter(
    (p) =>
      (page !== "已收藏" || favorites.includes(p.id)) && p.name.toLowerCase().includes(keyword),
  );
  const templates = showcaseTemplates.filter((t) =>
    [t.title, t.tag, t.name, t.desc].join(" ").toLowerCase().includes(keyword),
  );
  const recent = home && !keyword;
  const visible = recent ? filtered.slice(0, 4) : filtered;

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = "Formo · AI 探索工作台";
    }
    preloadTemplateCovers();
    preloadImages([
      "/demos/studio-front-cool.jpg",
      "/demos/studio-angle-warm.jpg",
      "/demos/studio-hero-dark.jpg",
    ]);
    trackEvent("landing_view");
    function keydown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDrawer(false);
        requestAnimationFrame(() => {
          search.current?.focus();
          search.current?.select();
        });
      }
      if (e.key === "Escape") setDrawer(false);
    }
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeDrawer = () => setDrawer(false);
    desktop.addEventListener("change", closeDrawer);
    window.addEventListener("keydown", keydown);
    return () => {
      desktop.removeEventListener("change", closeDrawer);
      window.removeEventListener("keydown", keydown);
    };
  }, []);

  function navigate(title: typeof page) {
    setPage(title);
    setQuery("");
    setDrawer(false);
    main.current?.scrollTo(0, 0);
  }

  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter((v) => v !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(next));
    } catch {
      setError("浏览器存储不可用，收藏仅在本次浏览中有效。");
    }
  }

  async function create(template: ProjectTemplate, name: string, remixPreset?: HeroRemixPreset) {
    if (creating) return;
    setCreating(true);
    try {
      await onCreateProject(name, template, remixPreset);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `无法新建项目：${err.message}`
          : "无法新建项目，请检查本机存储空间后重试。",
      );
    } finally {
      setCreating(false);
    }
  }

  async function createFromGraph(
    name: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    accent?: string,
  ) {
    if (creating) return;
    setCreating(true);
    try {
      await onCreateFromGraph(name, nodes, edges, accent);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `无法新建项目：${err.message}`
          : "无法新建项目，请检查本机存储空间后重试。",
      );
    } finally {
      setCreating(false);
    }
  }

  const newProject = () => void create("blank", `未命名探索 ${projects.length + 1}`);
  const session = user?.name || user?.email || "本机游客";
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const commitSidebarRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) onRenameProject(id, clean);
    setRenamingId(null);
  };

  const handleDuplicate = async (id: string) => {
    setError("");
    setNotice("");
    try {
      const res = await onDuplicateProject(id);
      if (res) {
        setNotice(`已创建副本「${res.meta.name}」（已校验共 ${res.nodeCount} 个节点）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "无法复制项目，请检查本机存储空间。");
    }
  };

  return (
    <div className="flex h-dvh w-full bg-canvas text-ink [&_button:enabled]:cursor-pointer [&_button:disabled]:opacity-50">
      <button
        type="button"
        aria-label="关闭侧栏"
        aria-hidden={!drawer}
        tabIndex={drawer ? 0 : -1}
        className={`fixed inset-0 z-20 bg-canvas/70 backdrop-blur-xl transition-opacity duration-300 ease-out md:hidden ${
          drawer ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setDrawer(false)}
      />
      <aside
        aria-hidden={collapsed && !drawer ? true : undefined}
        className={`fixed inset-y-0 left-0 z-30 flex shrink-0 overflow-hidden border-line bg-canvas transition-[width,transform,opacity,border-color] duration-300 ease-out md:static md:my-5 2xl:my-6 md:rounded-[18px] 2xl:rounded-[20px] md:bg-well ${
          drawer
            ? "w-[232px] translate-x-0 border-r opacity-100"
            : "w-[232px] -translate-x-full border-r opacity-0 pointer-events-none md:pointer-events-auto md:translate-x-0"
        } ${
          collapsed
            ? "md:w-0 md:border-r-0 md:opacity-0 md:pointer-events-none"
            : "md:ml-5 2xl:ml-6 md:w-[232px] 2xl:w-[252px] md:border-0 md:opacity-100"
        }`}
      >
        <div className="flex h-full w-[232px] 2xl:w-[252px] shrink-0 flex-col px-4 pb-3.5">
          <div className="group/brand flex h-16 2xl:h-20 shrink-0 items-center justify-between px-1 pt-1">
            <button
              type="button"
              className="flex items-center"
              onClick={() => navigate("我的项目")}
            >
              <FormoLogo className="h-6 2xl:h-7" />
            </button>
            <button
              type="button"
              className={`${tool} opacity-0 transition group-hover/brand:opacity-100 focus-visible:opacity-100 md:opacity-0`}
              aria-label="收起侧栏"
              onClick={() => {
                if (drawer) setDrawer(false);
                else setCollapsed(true);
              }}
            >
              <PanelLeft size={16} />
            </button>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={newProject}
            className="mt-1 flex h-10 2xl:h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-primary text-[13px] 2xl:text-[14px] font-medium text-primary-foreground transition hover:opacity-90"
          >
            <Plus size={15} /> 新建项目
          </button>
          <div className="min-h-0 flex-1 overflow-y-auto pt-6 2xl:pt-7 pb-3">
            <nav className="space-y-1">
              {pages.map(({ title, icon: Icon }) => (
                <button
                  key={title}
                  type="button"
                  className={row}
                  aria-current={page === title ? "page" : undefined}
                  onClick={() => navigate(title)}
                >
                  <Icon size={17} strokeWidth={1.65} className="shrink-0" />
                  <span className="truncate">{title}</span>
                  {title === "我的项目" || title === "已收藏" ? (
                    <span className="ml-auto font-mono text-[12px] font-medium text-muted">
                      {title === "我的项目"
                        ? projects.length
                        : projects.filter((p) => favorites.includes(p.id)).length}
                    </span>
                  ) : null}
                </button>
              ))}
            </nav>
            <h2 className="mx-1 mt-5 mb-2 border-t border-line pt-5 pl-2.5 text-[12px] font-normal text-muted">
              最近打开
            </h2>
            <div className="space-y-0.5">
              {projects.slice(0, 4).map((p) => {
                const isFav = favorites.includes(p.id);
                const isRenaming = renamingId === p.id;
                return (
                  <ContextMenu.Root key={p.id}>
                    <ContextMenu.Trigger asChild>
                      {isRenaming ? (
                        <div className="flex h-9 items-center gap-2.5 rounded-[10px] bg-fill-hover px-3">
                          <input
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => commitSidebarRename(p.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitSidebarRename(p.id);
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setRenamingId(null);
                              }
                            }}
                            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenProject(p.id)}
                          className="group flex h-9 2xl:h-10 w-full items-center gap-2.5 rounded-[10px] px-3 text-[13px] 2xl:text-[13.5px] font-medium text-ink-2 transition hover:bg-white/[0.05] hover:text-ink"
                        >
                          {p.template === "poster-demo" && p.id === "default" ? (
                            <img
                              src="/moon.png"
                              alt=""
                              className="size-[22px] shrink-0 rounded-[5px] object-cover"
                            />
                          ) : (
                            <span
                              className="grid size-[22px] shrink-0 place-items-center rounded-[5px] text-[#141413]"
                              style={{ backgroundColor: p.accent || "#b6b2fc" }}
                            >
                              <FolderClosed size={12} strokeWidth={2} />
                            </span>
                          )}
                          <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                        </button>
                      )}
                    </ContextMenu.Trigger>
                    <ContextMenu.Portal>
                      <ContextMenu.Content className="altera-glass z-[100] min-w-[168px] rounded-xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl">
                        <ContextMenu.Item
                          onSelect={() => onOpenProject(p.id)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none transition hover:bg-fill-hover data-[highlighted]:bg-fill-hover"
                        >
                          <FolderOpen size={14} className="text-ink-2" />
                          打开项目
                        </ContextMenu.Item>
                        <ContextMenu.Item
                          onSelect={() => toggleFavorite(p.id)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none transition hover:bg-fill-hover data-[highlighted]:bg-fill-hover"
                        >
                          <Star
                            size={14}
                            className={isFav ? "fill-amber-400 text-amber-400" : "text-ink-2"}
                          />
                          {isFav ? "取消收藏" : "收藏项目"}
                        </ContextMenu.Item>
                        <ContextMenu.Item
                          onSelect={() => {
                            setRenamingId(p.id);
                            setRenameDraft(p.name);
                          }}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none transition hover:bg-fill-hover data-[highlighted]:bg-fill-hover"
                        >
                          <Pencil size={14} className="text-ink-2" />
                          重命名
                        </ContextMenu.Item>
                        <ContextMenu.Item
                          onSelect={() => void handleDuplicate(p.id)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none transition hover:bg-fill-hover data-[highlighted]:bg-fill-hover"
                        >
                          <Copy size={14} className="text-ink-2" />
                          创建副本
                        </ContextMenu.Item>
                        <ContextMenu.Separator className="my-1 h-px bg-line" />
                        <ContextMenu.Item
                          onSelect={() => {
                            void confirmAction({
                              title: `删除项目「${p.name}」？`,
                              description: "此操作无法撤销。",
                              confirmLabel: "删除项目",
                              destructive: true,
                            }).then((ok) => {
                              if (ok) void onDeleteProject(p.id);
                            });
                          }}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-rose-400 outline-none transition hover:bg-rose-500/15 data-[highlighted]:bg-rose-500/15"
                        >
                          <Trash2 size={14} />
                          删除项目
                        </ContextMenu.Item>
                      </ContextMenu.Content>
                    </ContextMenu.Portal>
                  </ContextMenu.Root>
                );
              })}
            </div>
          </div>
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                onClick={
                  user
                    ? undefined
                    : (e) => {
                        e.preventDefault();
                        onOpenAuth();
                      }
                }
                className="flex h-[60px] 2xl:h-[66px] items-center gap-2.5 border-t border-line px-1 pt-2 text-left transition hover:opacity-90"
              >
                {user?.avatarUrl ? (
                  <img className="size-9 shrink-0 rounded-full object-cover" alt="" src={user.avatarUrl} />
                ) : (
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
                    {user ? session[0] : <UserRound size={17} strokeWidth={1.7} />}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">
                  <span className="block truncate text-[13px] font-medium leading-[18px] text-ink">
                    {user ? session : "登录 / 注册"}
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] font-medium leading-[16px] text-muted">
                    {user ? "个人工作区" : session}
                  </span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-muted" />
              </button>
            </Popover.Trigger>
            {user && (
              <Popover.Portal>
                <Popover.Content
                  side="top"
                  sideOffset={12}
                  className="altera-glass z-50 w-64 space-y-1 rounded-2xl border border-line p-3 text-sm text-ink"
                >
                  <div className="border-b border-line px-3 py-4">
                    <p className="truncate font-medium">{session}</p>
                    <p className="mt-1 text-xs text-muted">个人工作区　·　已登录</p>
                  </div>
                  <Popover.Close className={row} onClick={() => navigate("我的项目")}>
                    <FolderClosed size={17} />
                    我的项目
                  </Popover.Close>
                  <Popover.Close className={row} onClick={() => openSettings(true)}>
                    <Settings2 size={17} />
                    生成设置
                  </Popover.Close>
                  <Popover.Close
                    className={row}
                    onClick={async () => {
                      if (
                        await confirmAction({
                          title: "退出当前账号？",
                          description: "本地已保存的画布数据不会丢失。",
                          confirmLabel: "退出登录",
                        })
                      )
                        await onSignOut();
                    }}
                  >
                    <LogOut size={17} />
                    退出登录
                  </Popover.Close>
                </Popover.Content>
              </Popover.Portal>
            )}
          </Popover.Root>
          {settingsOpen && (
            <Suspense fallback={null}>
              <Settings />
            </Suspense>
          )}
        </div>
      </aside>

      <main ref={main} inert={drawer} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1634px] px-5 pb-16 sm:px-8 xl:pl-[54px] xl:pr-[4.7vw]">
          <header className="relative flex h-16 items-center gap-2.5 lg:h-20 2xl:h-24">
            <button
              type="button"
              aria-label="展开侧栏"
              className={`${tool} ${collapsed ? "" : "md:hidden"}`}
              onClick={() =>
                window.matchMedia("(min-width: 768px)").matches
                  ? setCollapsed(false)
                  : setDrawer(true)
              }
            >
              <PanelLeft size={17} />
            </button>
            <h1 className="sr-only">{page}</h1>
            <div className="relative mr-auto flex h-10 2xl:h-11 min-w-0 flex-1 max-w-[440px] 2xl:max-w-[486px] items-center gap-2.5 rounded-[10px] border border-line-strong bg-well px-3.5 focus-within:border-accent">
              <Search className="shrink-0 text-muted" size={15} />
              <input
                ref={search}
                aria-label="搜索项目"
                placeholder="搜索项目与模板…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  main.current?.scrollTo(0, 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                }}
                className="min-w-0 flex-1 text-[13.5px] 2xl:text-[14px] placeholder:text-muted"
              />
              {query ? (
                <button type="button" aria-label="清除关键词" onClick={() => setQuery("")}>
                  <X size={14} />
                </button>
              ) : (
                <kbd className="hidden font-mono text-[11px] text-muted sm:block">⌘ K</kbd>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpenFocusMode()}
              className="studio-action"
              aria-label="从我的需求开始"
            >
              <Sparkles size={14} />
              <span className="hidden sm:inline">从我的需求开始</span>
            </button>
            <button
              type="button"
              aria-label="新建项目"
              className="studio-action studio-primary"
              disabled={creating}
              onClick={newProject}
            >
              <Plus size={15} />
              <span className="hidden sm:inline">新建项目</span>
            </button>
          </header>
          {error && (
            <button
              type="button"
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-sm text-rose-300"
              onClick={() => setError("")}
            >
              {error}
              <X size={14} />
            </button>
          )}
          {notice && (
            <button
              type="button"
              role="status"
              className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300"
              onClick={() => setNotice("")}
            >
              {notice}
              <X size={14} />
            </button>
          )}
          {!keyword && home && (
            <HeroPlayground creating={creating} onCreateFromGraph={createFromGraph} />
          )}
          {recent && (
            <section>
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-xl xl:text-[23px] font-medium">场景模板</h2>
                <button
                  type="button"
                  className="studio-action !h-10"
                  onClick={() => navigate("画布模板")}
                >
                  <ArrowRight size={15} />
                  全部模板
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-[22px]">
                {showcaseTemplates.map((tpl, i) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={creating}
                    onClick={() => void create(tpl.id, tpl.name)}
                    title={tpl.title + " · " + tpl.engineBadge}
                    className="group flex items-center gap-3 rounded-2xl bg-surface border border-line p-3 transition hover:bg-surface-2 2xl:gap-4"
                  >
                    <img
                      className="w-[35%] max-w-[114px] aspect-[374/218] rounded-lg object-cover"
                      src={`/templates/studio-mini-${i}.png`}
                      alt=""
                    />
                    <span className="text-sm 2xl:text-base">
                      {["海报混搭", "产品摄影", "角色设计", "图标配色"][i]}
                    </span>
                    <ArrowUpRight size={17} className="ml-auto text-ink-2 group-hover:text-ink" />
                  </button>
                ))}
              </div>
            </section>
          )}
          {!recent && (
            <div className="mb-7 2xl:mb-8 flex items-end justify-between gap-3 pt-2 2xl:pt-4">
              <div>
                <h2 className="text-2xl sm:text-[26px] 2xl:text-[32px] font-medium leading-tight tracking-[-0.02em] text-ink">
                  {keyword ? "搜索结果" : page}
                </h2>
                <p className="mt-1.5 text-[13px] 2xl:text-[14px] leading-5 text-ink-2">
                  {keyword
                    ? "按名称查找本机项目与模板"
                    : page === "画布模板"
                      ? "选择一个起点，在副本中继续创作。"
                      : page === "已收藏"
                        ? `${visible.length} 个收藏项目`
                        : `${projects.length} 个本机项目   ·   按最近编辑排序`}
                </p>
              </div>
              {visible.length > 0 && (keyword || page !== "画布模板") && (
                <div className="flex h-10 2xl:h-11 items-center gap-1 rounded-[12px] border border-line bg-surface p-1">
                  {[LayoutGrid, List].map((Icon, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={i ? "列表视图" : "网格视图"}
                      aria-pressed={list === Boolean(i)}
                      className="grid h-8 w-10 2xl:h-9 2xl:w-12 place-items-center rounded-[8px] text-muted transition hover:text-ink aria-pressed:bg-white/[0.18] aria-pressed:text-ink"
                      onClick={() => setList(Boolean(i))}
                    >
                      <Icon size={15} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {((keyword && templates.length > 0) || (!keyword && page === "画布模板")) && (
            <section
              aria-label="画布模板"
              className="grid grid-cols-1 lg:grid-cols-2 gap-x-[26px] gap-y-8"
            >
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={creating}
                  onClick={() => void create(tpl.id, tpl.name)}
                  title={tpl.desc}
                  className="group min-w-0 rounded-[18px] border border-line bg-surface p-[9px] text-left hover:border-line-strong hover:bg-surface-2 transition"
                >
                  <img
                    src={tpl.artwork}
                    alt=""
                    className="w-full aspect-[712/276] rounded-xl object-cover"
                  />
                  <div className="flex items-center justify-between gap-3 px-3.5 pt-4 pb-2">
                    <div className="min-w-0">
                      <h3 className="text-base xl:text-[19px] font-medium leading-7">
                        {tpl.title}
                      </h3>
                      <p className="mt-1.5 text-[13px] leading-5 text-muted">
                        {tpl.tag}　·　{tpl.engineBadge}
                      </p>
                    </div>
                    <span className="studio-action hidden sm:inline-flex">
                      <ArrowUpRight size={16} />
                      使用模板
                    </span>
                  </div>
                </button>
              ))}
            </section>
          )}
          {(page !== "画布模板" || keyword) &&
            !(keyword && templates.length && !visible.length) && (
              <section className={recent || (keyword && templates.length) ? "mt-10" : ""}>
                {recent && (
                  <div className="mb-4 flex items-center gap-1">
                    <h2 className="mr-auto text-xl xl:text-[23px] font-medium">最近项目</h2>
                    <button
                      type="button"
                      onClick={() => navigate("我的项目")}
                      className="studio-action !h-10"
                    >
                      <ArrowRight size={15} /> 全部项目
                    </button>
                  </div>
                )}
                {!visible.length && keyword && (
                  <div className="mx-auto mt-[clamp(70px,15vh,170px)] flex max-w-lg flex-col items-center text-center">
                    <Search size={46} className="text-muted" />
                    <p className="mt-8 text-2xl font-medium break-all">
                      没有找到「{query.trim()}」
                    </p>
                    <p className="mt-6 text-[15px] text-ink-2">
                      试试更短的关键词，或浏览全部项目。
                    </p>
                    <div className="mt-10 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        className="studio-action"
                        onClick={() => {
                          search.current?.focus();
                          search.current?.select();
                        }}
                      >
                        修改搜索词
                      </button>
                      <button
                        type="button"
                        className="studio-action studio-primary"
                        onClick={() => navigate("我的项目")}
                      >
                        <X size={16} />
                        清除搜索
                      </button>
                    </div>
                  </div>
                )}
                {!visible.length && !recent && !keyword && (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center">
                      <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl border border-line bg-well text-muted">
                        <Star className="h-4 w-4" />
                      </div>
                      <p className="text-sm font-medium text-ink">
                        {page === "已收藏" ? "还没有收藏的项目" : "还没有项目"}
                      </p>
                      <p className="mt-1 text-xs text-ink-2">
                        在项目卡片右下角点亮星标即可收藏常复用项目，也可以先从下面挑一个模板开始。
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground transition hover:opacity-90"
                          onClick={() => onOpenFocusMode()}
                        >
                          90 秒新建混搭
                        </button>
                        {!keyword && (
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-4 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                            onClick={() => navigate("我的项目")}
                          >
                            浏览我的项目
                          </button>
                        )}
                      </div>
                    </div>
                    {!keyword && (
                      <div>
                        <h3 className="mb-3 text-xs font-medium text-muted">推荐先试这几个场景</h3>
                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                          {showcaseTemplates.map((tpl) => (
                            <button
                              key={`fav-empty-${tpl.id}`}
                              type="button"
                              disabled={creating}
                              onClick={() => void create(tpl.id, tpl.name)}
                              className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left transition hover:border-line-strong hover:bg-surface-2"
                            >
                              <div
                                className={`relative h-28 w-full overflow-hidden ${tpl.frameClass}`}
                              >
                                {tpl.cover ? (
                                  <SmoothImage
                                    src={tpl.cover}
                                    alt={tpl.title}
                                    loading="eager"
                                    className={`${tpl.imgClass} transition-transform duration-500 ease-out motion-safe:group-hover:scale-105`}
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center px-3 pt-3">
                                    <MoonPosters />
                                  </div>
                                )}
                              </div>
                              <div className="px-3.5 py-2.5">
                                <div className="truncate text-[13px] font-medium text-ink">
                                  {tpl.title}
                                </div>
                                <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-2">
                                  {tpl.desc}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {list && !recent && visible.length > 0 && (
                  <div className="project-columns project-heading">
                    <span>项目名称</span>
                    <span>节点</span>
                    <span>最近编辑</span>
                    <span>保存位置</span>
                  </div>
                )}
                <div
                  className={
                    list && !recent
                      ? ""
                      : "grid grid-cols-1 gap-x-[22px] gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  }
                >
                  {visible.map((project) => (
                    <ProjectTile
                      key={project.id}
                      project={project}
                      list={list && !recent}
                      favorite={favorites.includes(project.id)}
                      onOpen={() => onOpenProject(project.id)}
                      onFavorite={() => toggleFavorite(project.id)}
                      onRename={(name) => onRenameProject(project.id, name)}
                      onDuplicate={() => void handleDuplicate(project.id)}
                      onDelete={() =>
                        void onDeleteProject(project.id).catch(() => setError("删除失败，请重试。"))
                      }
                    />
                  ))}
                  {recent && visible.length < 4 && (
                    <button
                      type="button"
                      onClick={newProject}
                      disabled={creating}
                      className="flex min-h-[196px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong text-[13px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                    >
                      <Plus size={22} strokeWidth={1.5} />
                      新建项目
                    </button>
                  )}
                </div>
              </section>
            )}
        </div>
      </main>
    </div>
  );
}

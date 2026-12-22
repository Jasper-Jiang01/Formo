import { workspaceKey } from "@core/workspaceScope.ts";
import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as Popover from "@radix-ui/react-popover";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import {
  ArrowUpRight,
  ChevronRight,
  Copy,
  FlaskConical,
  FolderClosed,
  FolderOpen,
  House,
  LayoutGrid,
  LayoutTemplate,
  List,
  Coins,
  UserRound,
  LogOut,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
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
import { materializeRecipeGraph, parseRecipeJson } from "@core/recipe.ts";
import { sceneTemplates } from "@core/sceneTemplates.ts";
import { trackEvent } from "@core/telemetry.ts";
import { ProjectTile } from "./ProjectTile.tsx";
import { ScenePreview } from "./ScenePreview.tsx";

import { useCanvasStore } from "@/store/canvasStore.ts";

const Playground = lazy(() =>
  import("./HeroPlayground.tsx").then((m) => ({ default: m.HeroPlayground })),
);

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

const pages = [
  { title: "首页", icon: House },
  { title: "我的项目", icon: FolderClosed },
  { title: "已收藏", icon: Star },
  { title: "视觉配方", icon: FlaskConical },
  { title: "画布模板", icon: LayoutTemplate },
] as const;

const RECIPE_SCENARIO_BADGE: Record<string, { stage: string; summary: string }> = {
  "poster-demo": {
    stage: "提案方向定调",
    summary: "拆解参考图配色与版式基因，并行对比 3 套视觉方向并混搭收敛",
  },
  "ecommerce-scene": {
    stage: "品牌棚拍控光",
    summary: "锁定商品主体结构，控制布光与环境材质变量探索高定商业主图",
  },
  "ip-style": {
    stage: "风格迁移与系列化",
    summary: "固定角色与品牌视觉语法，稳定延展系列画面并预览周边应用",
  },
  "icon-color": {
    stage: "材质与配色实验",
    summary: "在同一图形骨架上正交对比配色与材质表面，快速定调品牌视觉符号",
  },
};

const favoritesKey = workspaceKey("altera_favorites_v1");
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
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] xl:text-sm font-normal text-ink-2 transition hover:bg-fill-hover hover:text-ink aria-[current=page]:bg-fill-selected aria-[current=page]:text-ink";

export function WorkspaceHome({
  projects,
  user,
  onOpenProject,
  onOpenFocusMode,
  onCreateProject,
  onCreateFromGraph,
  onRenameProject: renameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenAuth,
  onSignOut,
}: WorkspaceHomeProps) {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const openSettings = useCanvasStore((s) => s.setSettingsOpen);
  const [page, setPage] = useState<(typeof pages)[number]["title"]>("首页");
  const [query, setQuery] = useState("");
  const [list, setList] = useState(false);
  const [columns, setColumns] = useState(4);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [creating, setCreating] = useState(false);
  const [favorites, setFavorites] = useState(readFavorites);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const recipeInput = useRef<HTMLInputElement>(null);
  const home = page === "首页";
  const keyword = query.trim().toLowerCase();
  const filtered = projects.filter(
    (p) =>
      (page !== "已收藏" || favorites.includes(p.id)) && p.name.toLowerCase().includes(keyword),
  );
  const templates = sceneTemplates.filter((t) =>
    [t.title, t.tag, t.label, t.desc].join(" ").toLowerCase().includes(keyword),
  );
  const recent = home && !keyword;
  const visible = recent ? filtered.slice(0, 12) : filtered;

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = "Formo · AI 品牌视觉实验室";
    }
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

  function onRenameProject(id: string, name: string) {
    try {
      renameProject(id, name);
    } catch {
      setError("项目名称保存失败，请检查浏览器存储空间。");
    }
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

  async function importRecipeFromFile(file: File) {
    if (creating) return;
    setCreating(true);
    setError("");
    try {
      const text = await file.text();
      const recipe = parseRecipeJson(text);
      const { nodes, edges } = materializeRecipeGraph(recipe);
      trackEvent("demo_interact", {
        meta: { action: "recipe_import", nodeCount: nodes.length, edgeCount: edges.length },
      });
      await onCreateFromGraph(recipe.name || "导入配方", nodes, edges);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "无法读取该配方文件，请确认它是有效的 .altera.json。",
      );
      main.current?.scrollTo(0, 0);
    } finally {
      setCreating(false);
      if (recipeInput.current) recipeInput.current.value = "";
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

  const viewControls = (
    <div className="flex shrink-0 items-center gap-1">
      {!list && (
        <input
          type="range"
          min={3}
          max={5}
          value={columns}
          aria-label="每行项目数"
          aria-valuetext={`每行 ${columns} 个项目`}
          onChange={(e) => setColumns(e.currentTarget.valueAsNumber)}
          className="project-density mr-2 hidden @[660px]:block"
        />
      )}
      {[LayoutGrid, List].map((Icon, i) => (
        <button
          key={i}
          type="button"
          aria-label={i ? "列表视图" : "网格视图"}
          aria-pressed={list === Boolean(i)}
          className="grid size-7 place-items-center rounded-md text-muted transition hover:text-ink aria-pressed:bg-surface-2 aria-pressed:text-ink pointer-coarse:size-9"
          onClick={() => setList(Boolean(i))}
        >
          <Icon size={15} />
        </button>
      ))}
    </div>
  );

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
        className={`fixed inset-y-0 left-0 z-30 flex shrink-0 overflow-hidden border-line bg-canvas transition-[width,transform,opacity,border-color] duration-300 ease-out md:static md:bg-well ${
          drawer
            ? "w-[232px] translate-x-0 border-r opacity-100"
            : "w-[232px] max-md:invisible -translate-x-full border-r opacity-0 pointer-events-none md:pointer-events-auto md:translate-x-0"
        } ${
          collapsed
            ? "md:w-0 md:border-r-0 md:opacity-0 md:pointer-events-none"
            : "md:w-[168px] xl:w-[196px] 2xl:w-[216px] md:border-0 md:opacity-100"
        }`}
      >
        <div className="flex h-full w-[232px] shrink-0 flex-col px-3 pb-3 md:w-[168px] xl:w-[196px] 2xl:w-[216px]">
          <div className="group/brand flex h-16 shrink-0 items-center justify-between pl-2">
            <button type="button" className="flex items-center" onClick={() => navigate("首页")}>
              <FormoLogo className="h-5 xl:h-[22px]" />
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
            className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary text-[13px] xl:text-sm font-medium text-primary-foreground transition hover:opacity-90"
          >
            <Plus size={15} /> 新建项目
          </button>
          <div className="min-h-0 flex-1 overflow-y-auto pt-4 pb-3">
            <nav className="space-y-0.5">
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
            <h2 className="mx-1 mt-4 mb-1.5 border-t border-line pt-4 pl-1.5 text-xs font-normal text-muted">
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
                          className="group flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                        >
                          <span
                            aria-hidden="true"
                            className="size-2 shrink-0 rounded-[2px] ring-2 ring-line"
                            style={{ backgroundColor: p.accent }}
                          />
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
                              if (ok)
                                void onDeleteProject(p.id).catch(() =>
                                  setError("删除失败，请重试。"),
                                );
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
          <button
            type="button"
            className={`${row} mb-2 shrink-0`}
            onClick={() => openSettings(true)}
          >
            <Coins size={17} strokeWidth={1.65} />
            我的积分
            <span className="ml-auto text-[12px] text-accent-bright">充值</span>
          </button>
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
                className="flex h-14 shrink-0 items-center gap-2 border-t border-line px-1 pt-2 text-left transition hover:opacity-90"
              >
                {user?.avatarUrl ? (
                  <img
                    className="size-8 shrink-0 rounded-full object-cover"
                    alt=""
                    src={user.avatarUrl}
                  />
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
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
                    <Coins size={17} />
                    我的积分
                  </Popover.Close>
                  <Popover.Close
                    className={row}
                    onClick={async () => {
                      if (
                        await confirmAction({
                          title: "退出当前账号？",
                          description:
                            "项目仅保存在此浏览器。退出后显示本机游客项目，重新登录可查看此账号的项目。",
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
              <Settings onOpenAuth={onOpenAuth} />
            </Suspense>
          )}
        </div>
      </aside>

      <main ref={main} inert={drawer} className="min-w-0 flex-1 overflow-y-auto">
        <div className="@container mx-auto max-w-[1680px] px-3 pb-8 sm:px-5 lg:px-[2.2vw]">
          <header className="relative flex h-16 items-center gap-2.5 xl:h-[72px]">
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
            <div className="relative mr-auto flex h-9 min-w-0 flex-1 max-w-[340px] items-center gap-2 rounded-lg border border-line bg-well px-3 focus-within:border-accent">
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
                className="min-w-0 flex-1 text-[13px] placeholder:text-muted"
              />
              {query ? (
                <button type="button" aria-label="清除关键词" onClick={() => setQuery("")}>
                  <X size={14} />
                </button>
              ) : (
                <kbd className="hidden font-mono text-[11px] text-muted sm:block">⌘ K</kbd>
              )}
            </div>
            {!keyword && (home || page === "我的项目") && (
              <button
                type="button"
                disabled={creating}
                onClick={() => onOpenFocusMode()}
                title="写下品牌主题，拆解设计基因并对比多个提案方向"
                className="hidden h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink hover:bg-fill-hover md:flex"
              >
                从我的需求开始 <ArrowUpRight size={15} />
              </button>
            )}
            <button
              type="button"
              disabled={creating}
              onClick={newProject}
              className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-[13px] font-medium text-primary-foreground md:hidden"
            >
              <Plus size={14} /> 新建项目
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
          {recent && (
            <section aria-label="场景模板">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-medium xl:text-lg">场景模板</h2>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => onOpenFocusMode()}
                  className="flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink md:hidden"
                >
                  从我的需求开始 <ArrowUpRight size={15} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 @[420px]:grid-cols-2 @[520px]:gap-3 @[660px]:grid-cols-4 @[980px]:gap-4">
                {sceneTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={creating}
                    onClick={() => void create(tpl.id, tpl.title)}
                    title={tpl.desc}
                    className="group flex min-w-0 items-center gap-2 rounded-2xl bg-surface border border-line p-2 text-left transition hover:bg-surface-2 hover:border-line-strong @[960px]:gap-3 @[960px]:p-3 2xl:gap-4"
                  >
                    <ScenePreview scene={tpl} compact />
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap text-[13px] font-medium @[380px]:text-sm 2xl:text-base">
                        {tpl.label}
                      </span>
                      <span className="mt-1 block truncate text-xs text-ink-2 @max-[380px]:hidden">
                        {tpl.tag}
                      </span>
                    </span>
                    <ArrowUpRight
                      size={17}
                      className="ml-auto shrink-0 text-ink-2 group-hover:text-ink @max-[380px]:hidden @[660px]:@max-[840px]:hidden"
                    />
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
                    : page === "视觉配方"
                      ? "沉淀可复用的品牌视觉骨架：导入脱敏 .altera.json 或一键 Fork 实验室精选配方。"
                      : page === "画布模板"
                        ? "选择一个起点，在副本中继续创作。"
                        : page === "已收藏"
                          ? `${visible.length} 个收藏项目`
                          : `${projects.length} 个本机项目   ·   按最近编辑排序`}
                </p>
              </div>
              {visible.length > 0 && (keyword || (page !== "画布模板" && page !== "视觉配方")) && viewControls}
            </div>
          )}
          {page === "视觉配方" && !keyword && (
            <section aria-label="视觉配方库" className="space-y-6">
              <div className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <FlaskConical size={16} className="shrink-0 text-ink-2" />
                    <span>导入脱敏视觉配方（.altera.json）</span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-5 text-ink-2">
                    仅还原节点骨架、基因连线与设计规则，不含客户原图或私密文案。在任意画布顶栏可一键导出自己的品牌配方。
                  </p>
                </div>
                <div className="shrink-0">
                  <input
                    ref={recipeInput}
                    type="file"
                    accept=".json,.altera.json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void importRecipeFromFile(file);
                    }}
                  />
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => recipeInput.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    <Upload size={14} /> 导入配方创建画布
                  </button>
                </div>
              </div>
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-base font-medium text-ink">实验室精选配方 · 一键 Fork</h3>
                  <span className="text-xs text-muted">提案探索定调 · 风格迁移与系列化</span>
                </div>
                <div className="grid grid-cols-1 gap-x-[26px] gap-y-4 sm:gap-y-7 lg:grid-cols-2">
                  {sceneTemplates.map((tpl) => {
                    const meta = RECIPE_SCENARIO_BADGE[tpl.id];
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={creating}
                        onClick={() => void create(tpl.id, `${tpl.label} · 配方副本`)}
                        title={meta?.summary ?? tpl.desc}
                        className="group min-w-0 rounded-[18px] border border-line bg-surface p-[9px] text-left transition hover:border-line-strong hover:bg-surface-2"
                      >
                        <ScenePreview scene={tpl} />
                        <div className="flex items-center justify-between gap-3 px-2 pt-3 pb-2 sm:px-3.5 sm:pt-4">
                          <div className="min-w-0">
                            <span className="inline-flex items-center rounded-md border border-line bg-fill-hover px-2 py-0.5 text-[11px] font-medium text-ink-2">
                              {meta?.stage ?? tpl.tag}
                            </span>
                            <h4 className="mt-2 text-base font-medium leading-7 xl:text-[18px]">
                              {tpl.title}
                            </h4>
                            <p className="mt-1 text-[13px] leading-5 text-muted">
                              {meta?.summary ?? tpl.desc}
                            </p>
                          </div>
                          <span className="hidden shrink-0 sm:inline-flex">
                            <span className="studio-action">
                              <ArrowUpRight size={16} />
                              Fork 配方
                            </span>
                          </span>
                          <ArrowUpRight
                            size={16}
                            className="mt-1 shrink-0 self-start text-ink-2 sm:hidden"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
          {((keyword && templates.length > 0) || (!keyword && page === "画布模板")) && (
            <section
              aria-label="画布模板"
              className="grid grid-cols-1 lg:grid-cols-2 gap-x-[26px] gap-y-4 sm:gap-y-8"
            >
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={creating}
                  onClick={() => void create(tpl.id, tpl.title)}
                  title={tpl.desc}
                  className="group min-w-0 rounded-[18px] border border-line bg-surface p-[9px] text-left hover:border-line-strong hover:bg-surface-2 transition"
                >
                  <ScenePreview scene={tpl} />
                  <div className="flex items-center justify-between gap-3 px-2 pt-3 pb-2 sm:px-3.5 sm:pt-4">
                    <div className="min-w-0">
                      <h3 className="text-base xl:text-[19px] font-medium leading-7">
                        {tpl.title}
                      </h3>
                      <p className="mt-1.5 text-[13px] leading-5 text-muted">{tpl.desc}</p>
                    </div>
                    <span className="hidden shrink-0 sm:inline-flex">
                      <span className="studio-action">
                        <ArrowUpRight size={16} />
                        使用模板
                      </span>
                    </span>
                    <ArrowUpRight
                      size={16}
                      className="shrink-0 self-start mt-1 text-ink-2 sm:hidden"
                    />
                  </div>
                </button>
              ))}
            </section>
          )}
          {page === "画布模板" && !keyword && (
            <div className="mt-8">
              <Suspense
                fallback={
                  <p role="status" className="mb-6 text-sm text-muted">
                    正在准备示例…
                  </p>
                }
              >
                <Playground
                  creating={creating}
                  onCreateFromGraph={async (...args) => {
                    if (creating) return;
                    setCreating(true);
                    setError("");
                    try {
                      await onCreateFromGraph(...args);
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "无法保存新项目，请检查浏览器存储空间。",
                      );
                      main.current?.scrollTo(0, 0);
                    } finally {
                      setCreating(false);
                    }
                  }}
                />
              </Suspense>
            </div>
          )}
          {((page !== "画布模板" && page !== "视觉配方") || keyword) &&
            !(keyword && templates.length && !visible.length) && (
              <section
                aria-label={recent ? "最近项目" : undefined}
                className={recent || (keyword && templates.length) ? "mt-6" : ""}
              >
                {recent && (
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-medium xl:text-lg">最近项目</h2>
                    {viewControls}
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
                        点击项目上的星标即可收藏常用项目，也可以先从下面挑一个模板开始。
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
                          {sceneTemplates.map((tpl) => (
                            <button
                              key={`fav-empty-${tpl.id}`}
                              type="button"
                              disabled={creating}
                              onClick={() => void create(tpl.id, tpl.title)}
                              className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left transition hover:border-line-strong hover:bg-surface-2"
                            >
                              <ScenePreview scene={tpl} />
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
                {list && visible.length > 0 && (
                  <div className="project-columns project-heading">
                    <span>项目名称</span>
                    <span>节点</span>
                    <span>最近编辑</span>
                    <span>保存位置</span>
                  </div>
                )}
                <div
                  className={
                    list
                      ? ""
                      : `grid grid-cols-2 gap-x-3 gap-y-3 @[510px]:grid-cols-3 @[760px]:gap-x-3.5 @[980px]:gap-x-4 @[980px]:gap-y-5 ${
                          columns === 5
                            ? "@[660px]:grid-cols-5"
                            : columns === 4
                              ? "@[660px]:grid-cols-4"
                              : ""
                        }`
                  }
                >
                  {visible.map((project) => (
                    <ProjectTile
                      key={project.id}
                      project={project}
                      list={list}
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
                  {recent && !visible.length && (
                    <button
                      type="button"
                      onClick={newProject}
                      disabled={creating}
                      className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong text-[13px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                    >
                      <Plus size={22} strokeWidth={1.5} />
                      新建项目
                    </button>
                  )}
                </div>
              </section>
            )}
          {!keyword && (
            <p className="mt-7 text-xs leading-5 text-muted">
              {user
                ? "当前账号的项目仅保存在此浏览器。登录前的项目可退出账号后查看。"
                : "游客项目保存在此浏览器，登录后单独保存。"}
              换设备或清除数据前，请先导出作品。
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

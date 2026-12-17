import * as ContextMenu from "@radix-ui/react-context-menu";
import * as Popover from "@radix-ui/react-popover";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import {
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Copy,
  FolderClosed,
  FolderOpen,
  GitMerge,
  HardDrive,
  House,
  LayoutGrid,
  LayoutTemplate,
  List,
  LogIn,
  LogOut,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AuthUser } from "@core/auth.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import {
  buildHeroRemixGraph,
  type DuplicateProjectResult,
  type HeroRemixPreset,
  type ProjectMeta,
  type ProjectTemplate,
} from "@core/projects.ts";
import { SmoothImage, preloadImages } from "@/components/ui/SmoothImage.tsx";
import { trackEvent } from "@core/telemetry.ts";
import { ProjectTile } from "./ProjectTile.tsx";
import { MoonPosters } from "./WorkspaceShowcase.tsx";

const HERO_COLOR_PRESETS = [
  { id: "sunset", label: "A1 · 落日橘海" },
  { id: "paper", label: "A2 · 森林剪纸" },
] as const;

const HERO_LAYOUT_PRESETS = [
  { id: "editorial", label: "B1 · 居中展演" },
  { id: "ticket", label: "B2 · 票面分栏" },
] as const;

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
  onRenameProject: (id: string, name: string) => void;
  onDuplicateProject: (id: string) => Promise<DuplicateProjectResult | null>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
}

const showcaseTemplates = [
  {
    id: "poster-demo" as const,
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
  "grid size-8 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-fill-hover hover:text-ink aria-pressed:bg-fill-selected aria-pressed:text-ink";
const row =
  "flex h-10 w-full items-center gap-3 rounded-lg px-3 text-[13px] text-ink-2 hover:bg-fill-hover hover:text-ink aria-[current=page]:bg-fill-selected aria-[current=page]:text-ink";

function BrandEmblem() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-7 text-ink">
      <circle cx="10" cy="5.5" r="3.05" fill="currentColor" opacity="0.95" />
      <circle cx="14.5" cy="10" r="3.05" fill="currentColor" opacity="0.72" />
      <circle cx="10" cy="14.5" r="3.05" fill="currentColor" opacity="0.95" />
      <circle cx="5.5" cy="10" r="3.05" fill="currentColor" opacity="0.72" />
    </svg>
  );
}
function preloadTemplateCovers() {
  preloadImages(showcaseTemplates.map((tpl) => tpl.cover).filter(Boolean));
}

export function WorkspaceHome({
  projects,
  user,
  onOpenProject,
  onOpenFocusMode,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenAuth,
  onSignOut,
}: WorkspaceHomeProps) {
  const [page, setPage] = useState<(typeof pages)[number]["title"]>("首页");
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
    (p) => (page !== "已收藏" || favorites.includes(p.id)) && p.name.toLowerCase().includes(keyword),
  );
  const recent = home && !keyword;
  const visible = recent ? filtered.slice(0, 4) : filtered;

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = "Formo · 设计工作台";
    }
    preloadTemplateCovers();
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

  async function create(
    template: ProjectTemplate,
    name: string,
    remixPreset?: HeroRemixPreset,
  ) {
    if (creating) return;
    setCreating(true);
    try {
      await onCreateProject(name, template, remixPreset);
    } catch {
      setError("无法新建项目，请检查本机存储空间后重试。");
    } finally {
      setCreating(false);
    }
  }

  const newProject = () => void create("blank", `未命名探索 ${projects.length + 1}`);
  const session = user?.name || user?.email || "本机游客";
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [heroColorIdx, setHeroColorIdx] = useState(0);
  const [heroLayoutIdx, setHeroLayoutIdx] = useState(0);
  const heroColor = HERO_COLOR_PRESETS[heroColorIdx]!;
  const heroLayout = HERO_LAYOUT_PRESETS[heroLayoutIdx]!;
  const heroPreviewSvgs = useMemo(() => {
    const { preview } = buildHeroRemixGraph({ colorId: heroColor.id, layoutId: heroLayout.id });
    return {
      color: renderArtworkSvg(preview.color, null, `home-a-${heroColor.id}-${heroLayout.id}`),
      layout: renderArtworkSvg(preview.layout, null, `home-b-${heroColor.id}-${heroLayout.id}`),
      combined: renderArtworkSvg(preview.combined, null, `home-d-${heroColor.id}-${heroLayout.id}`),
    };
  }, [heroColor, heroLayout]);
  const startRemixDemo = () => {
    onOpenFocusMode({
      colorId: heroColor.id,
      layoutId: heroLayout.id,
    });
  };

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
    <div className="flex h-dvh w-full bg-well text-ink [&_button:enabled]:cursor-pointer [&_button:disabled]:opacity-50">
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
        className={`fixed inset-y-0 left-0 z-30 flex shrink-0 overflow-hidden border-line bg-canvas transition-[width,transform,opacity,border-color] duration-300 ease-out md:static ${
          drawer
            ? "w-60 translate-x-0 border-r opacity-100"
            : "w-60 -translate-x-full border-r opacity-0 pointer-events-none md:pointer-events-auto md:translate-x-0"
        } ${
          collapsed
            ? "md:w-0 md:border-r-0 md:opacity-0 md:pointer-events-none"
            : "md:w-60 md:border-r md:opacity-100 xl:w-64"
        }`}
      >
        <div className="flex h-full w-60 shrink-0 flex-col px-4 pb-4 xl:w-64">
        <div className="flex h-20 shrink-0 items-center justify-between px-1">
          <button
            type="button"
            className="flex items-center gap-2 text-[23px] font-semibold tracking-[-0.05em]"
            onClick={() => navigate("首页")}
          >
            <BrandEmblem />
            Formo
          </button>
          <button
            type="button"
            className={tool}
            aria-label="收起侧栏"
            onClick={() => {
              if (drawer) setDrawer(false);
              else setCollapsed(true);
            }}
          >
            <PanelLeft size={17} />
          </button>
        </div>
        <button
          type="button"
          disabled={creating}
          onClick={newProject}
          className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          <Plus size={17} /> 新建项目
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto py-6">
          <nav className="space-y-1">
            {pages.map(({ title, icon: Icon }) => (
              <button
                key={title}
                type="button"
                className={row}
                aria-current={page === title ? "page" : undefined}
                onClick={() => navigate(title)}
              >
                <Icon size={17} strokeWidth={1.7} />
                {title}
              </button>
            ))}
          </nav>
          <h2 className="mx-2 mt-6 mb-2 border-t border-line pt-6 pl-1 text-xs text-muted">最近项目</h2>
          <div className="space-y-0.5">
            {projects.slice(0, 6).map((p) => {
              const isFav = favorites.includes(p.id);
              const isRenaming = renamingId === p.id;
              return (
                <ContextMenu.Root key={p.id}>
                  <ContextMenu.Trigger asChild>
                    {isRenaming ? (
                      <div className="flex h-9 items-center gap-2 rounded-lg bg-fill-hover px-3">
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
                          className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenProject(p.id)}
                        className={`${row} group`}
                      >
                        <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                        {isFav && (
                          <Star size={12} className="shrink-0 fill-amber-400 text-amber-400" />
                        )}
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
        <div className="flex items-center justify-between px-2 pb-3">
          <span className="inline-flex items-center gap-2 text-xs text-ink-2">
            <HardDrive size={15} />
            本地自动保存
          </span>
          <div className="flex">
            <Popover.Root>
              <Popover.Trigger aria-label="使用帮助" className={tool}>
                <CircleHelp size={16} />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="top"
                  sideOffset={6}
                  className="altera-glass z-50 w-64 space-y-2 rounded-xl border border-line p-4 text-xs leading-5 text-ink-2"
                >
                  <strong className="text-ink">如何开始探索？</strong>
                  <p>
                    选择空白画布，连接参考图、需求与探索节点。也可以打开「月球漫游」，对比并混搭三套方案。
                  </p>
                  <p>画布保存在当前浏览器中。清理网站数据前，请先导出作品。</p>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </div>
        <button
          type="button"
          className="flex items-center gap-3 border-t border-line px-2 pt-4 text-left text-[13px]"
          onClick={
            user
              ? () => {
                  void confirmAction({
                    title: "退出当前账号？",
                    description: "本地已保存的画布数据不会丢失。",
                    confirmLabel: "退出登录",
                  }).then((ok) => {
                    if (ok) void onSignOut();
                  });
                }
              : onOpenAuth
          }
        >
          {user?.avatarUrl ? (
            <img className="size-8 rounded-full" alt="" src={user.avatarUrl} />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 font-medium">
              {user ? session[0] : "访"}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">{session}</span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-ink-2">
            {user ? (
              <>
                退出登录 <LogOut size={14} />
              </>
            ) : (
              <>
                登录 / 注册 <LogIn size={14} />
              </>
            )}
          </span>
        </button>
        </div>
      </aside>

      <main ref={main} inert={drawer} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1640px] px-5 pb-16 sm:px-8 xl:px-12 2xl:px-16">
          <header className="relative flex h-20 items-center gap-3 lg:h-23">
            <button
              type="button"
              aria-label="展开侧栏"
              className={`${tool} ${collapsed ? "" : "md:hidden"}`}
              onClick={() =>
                window.matchMedia("(min-width: 768px)").matches ? setCollapsed(false) : setDrawer(true)
              }
            >
              <PanelLeft size={18} />
            </button>
            <h1 className="shrink-0 text-[17px] font-semibold">{page}</h1>
            <div className="relative ml-auto flex h-10 min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 focus-within:border-accent sm:absolute sm:left-1/2 sm:w-[42%] sm:max-w-100 sm:-translate-x-1/2">
              <Search className="shrink-0 text-ink-2" size={16} />
              <input
                ref={search}
                aria-label="搜索项目"
                placeholder="搜索项目"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  main.current?.scrollTo(0, 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                }}
                className="min-w-0 flex-1 text-[13px] placeholder:text-ink-2"
              />
              {query ? (
                <button type="button" aria-label="清除关键词" onClick={() => setQuery("")}>
                  <X size={15} />
                </button>
              ) : (
                <kbd className="hidden text-[11px] text-ink-2 sm:block">⌘ K</kbd>
              )}
            </div>
            <button
              type="button"
              aria-label="新建项目"
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground md:hidden"
              disabled={creating}
              onClick={newProject}
            >
              <Plus size={18} />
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
            <section className="mb-7 overflow-hidden rounded-2xl border border-line bg-surface p-5 sm:p-6">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-2xl space-y-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 text-[11px] font-medium text-accent-bright">
                    <GitMerge className="h-3 w-3" />
                    无需配置模型 · 60 秒体验跨稿混搭
                  </span>
                  <h2 className="text-[20px] font-semibold leading-snug tracking-tight text-ink sm:text-[22px]">
                    从一张灵感，到一整套设计。
                  </h2>
                  <p className="text-[13px] leading-relaxed text-ink-2">
                    拆解你喜欢的设计，重组自己的创意，一键延展成完整的视觉系列——支持联动改字、单张锁定与可编辑 SVG / PNG 导出。
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11.5px] text-muted">
                    <span className="rounded-lg border border-line bg-well/70 px-2 py-1">1. 拆解 A 配色 + B 版式</span>
                    <span>→</span>
                    <span className="rounded-lg border border-line bg-well/70 px-2 py-1">2. 重组生成组合稿 D</span>
                    <span>→</span>
                    <span className="rounded-lg border border-line bg-well/70 px-2 py-1">3. 一键延展整套系列物料</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={creating}
                      onClick={startRemixDemo}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13.5px] font-medium text-primary-foreground transition hover:opacity-90"
                    >
                      <GitMerge size={15} />
                      试一次混搭
                    </button>
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => onOpenFocusMode()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      <Plus size={15} />
                      从我的需求开始
                    </button>
                  </div>
                </div>

                {/* Interactive real-poster A + B -> D remix preview */}
                <div className="flex shrink-0 flex-col gap-2 rounded-xl border border-line/80 bg-well/75 p-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        trackEvent("demo_interact", { meta: { slot: "A_color" } });
                        setHeroColorIdx((i) => (i + 1) % HERO_COLOR_PRESETS.length);
                      }}
                      title="点击切换借用的配色方案"
                      className="group flex w-[88px] flex-col gap-1.5 text-left"
                    >
                      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-white/15 shadow-sm transition group-hover:border-accent/70 [&_svg]:h-full [&_svg]:w-full">
                        <div
                          className="h-full w-full"
                          dangerouslySetInnerHTML={{ __html: heroPreviewSvgs.color }}
                        />
                        <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-white/90 backdrop-blur-xs">
                          换配色
                        </span>
                      </div>
                      <span className="truncate text-[10px] font-medium text-ink-2 group-hover:text-ink">
                        {heroColor.label}
                      </span>
                    </button>
                    <span className="pb-4 text-xs font-medium text-muted">+</span>
                    <button
                      type="button"
                      onClick={() => {
                        trackEvent("demo_interact", { meta: { slot: "B_layout" } });
                        setHeroLayoutIdx((i) => (i + 1) % HERO_LAYOUT_PRESETS.length);
                      }}
                      title="点击切换保留的版式骨架"
                      className="group flex w-[88px] flex-col gap-1.5 text-left"
                    >
                      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-line shadow-sm transition group-hover:border-accent/70 [&_svg]:h-full [&_svg]:w-full">
                        <div
                          className="h-full w-full"
                          dangerouslySetInnerHTML={{ __html: heroPreviewSvgs.layout }}
                        />
                        <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-white/90 backdrop-blur-xs">
                          换版式
                        </span>
                      </div>
                      <span className="truncate text-[10px] font-medium text-ink-2 group-hover:text-ink">
                        {heroLayout.label}
                      </span>
                    </button>
                    <span className="pb-4 text-xs font-medium text-muted">→</span>
                    <div className="flex w-[98px] flex-col gap-1.5">
                      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-accent/60 shadow-lg ring-1 ring-accent/25 [&_svg]:h-full [&_svg]:w-full">
                        <div
                          className="h-full w-full"
                          dangerouslySetInnerHTML={{ __html: heroPreviewSvgs.combined }}
                        />
                        <span className="absolute top-1 right-1 whitespace-nowrap rounded bg-accent/90 px-1.5 py-0.5 text-[8.5px] font-semibold text-white">
                          D 组合
                        </span>
                      </div>
                      <span className="truncate whitespace-nowrap text-[10px] font-semibold text-accent-bright">
                        SVG 可编辑
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}
          {!keyword && (home || page === "画布模板") && (
            <section>
              <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">场景模板</h2>
                  <span className="text-xs text-muted">
                    海报模板支持本机零配置体验，商业生图模板开启云端模型后效果更佳
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-4">
                {showcaseTemplates.map((tpl) => (
                  <button
                    type="button"
                    key={tpl.id}
                    disabled={creating}
                    onClick={() => void create(tpl.id, tpl.name)}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface-2 hover:shadow-[0_14px_32px_-18px_rgba(0,0,0,0.75)]"
                  >
                    <div className={`relative h-36 w-full overflow-hidden ${tpl.frameClass}`}>
                      {tpl.cover ? (
                        <SmoothImage
                          src={tpl.cover}
                          alt={tpl.title}
                          loading="eager"
                          className={`${tpl.imgClass} transition-transform duration-500 ease-out motion-safe:group-hover:scale-105`}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center px-3 pt-4 transition-transform duration-500 ease-out motion-safe:group-hover:scale-105">
                          <MoonPosters />
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/55 to-transparent" />
                      <span className="absolute top-2.5 left-2.5 rounded-full border border-white/12 bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/85 backdrop-blur-md">
                        {tpl.tag}
                      </span>
                      <span className="absolute top-2.5 right-2.5 rounded-full border border-white/12 bg-black/55 px-2 py-0.5 text-[10px] text-white/80 backdrop-blur-md">
                        {tpl.engineBadge}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between px-3.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-medium text-ink">
                          {tpl.title}
                        </span>
                        <ArrowUpRight
                          size={14}
                          className="shrink-0 text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink"
                        />
                      </div>
                      <p className="mt-1 line-clamp-1 text-[11.5px] text-ink-2">{tpl.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
          {(page !== "画布模板" || keyword) && (
            <section className={recent ? "mt-8" : ""}>
              <div className="mb-4 flex items-center gap-1">
                <h2 className="mr-auto text-base font-medium">
                  {keyword ? "搜索结果" : recent ? "最近项目" : "项目列表"}
                </h2>
                {recent && (
                  <button
                    type="button"
                    onClick={() => navigate("我的项目")}
                    className="mr-2 flex items-center gap-1 border-r border-line pr-3 text-xs text-ink-2 hover:text-ink"
                  >
                    查看全部 <ChevronRight size={14} />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="网格视图"
                  aria-pressed={!list}
                  className={tool}
                  onClick={() => setList(false)}
                >
                  <LayoutGrid size={16} />
                </button>
                <button
                  type="button"
                  aria-label="列表视图"
                  aria-pressed={list}
                  className={tool}
                  onClick={() => setList(true)}
                >
                  <List size={17} />
                </button>
              </div>
              {!visible.length && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center">
                    <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl border border-line bg-well text-muted">
                      <Star className="h-4 w-4" />
                    </div>
                    <p className="text-sm font-medium text-ink">
                      {keyword ? "没有找到匹配的项目" : "还没有收藏的项目"}
                    </p>
                    <p className="mt-1 text-xs text-ink-2">
                      {keyword
                        ? "试试换个关键词，或清空搜索查看全部项目。"
                        : "在项目卡片右上角点亮星标即可收藏常复用项目，也可以先从下面挑一个模板开始。"}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground transition hover:opacity-90"
                        onClick={() => (keyword ? setQuery("") : onOpenFocusMode())}
                      >
                        {keyword ? "清空搜索" : "90 秒新建混搭"}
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
                            <div className={`relative h-28 w-full overflow-hidden ${tpl.frameClass}`}>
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
                              <div className="truncate text-[13px] font-medium text-ink">{tpl.title}</div>
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-2">{tpl.desc}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div
                className={
                  list
                    ? ""
                    : "grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-4"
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
                {recent && !list && visible.length < 4 && (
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

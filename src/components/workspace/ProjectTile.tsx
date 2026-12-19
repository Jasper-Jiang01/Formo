import * as Popover from "@radix-ui/react-popover";
import { FolderOpen, Copy, Ellipsis, Pencil, Star, Trash2 } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import type { ProjectMeta } from "@core/projects.ts";

import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import { loadWorkspaceFromIndexedDb } from "@core/persistence.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { SmoothImage } from "@/components/ui/SmoothImage.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.tsx";

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

const TEMPLATE_COVER: Partial<
  Record<ProjectMeta["template"], { src: string; cls: string; bg: string }>
> = {
  "ecommerce-scene": {
    src: "/templates/ecommerce-hero.jpg",
    cls: "h-full w-full object-cover object-center",
    bg: "bg-[#1a1816]",
  },
  "ip-style": {
    src: "/templates/ip-character.jpg",
    cls: "h-full w-full object-cover object-[center_24%]",
    bg: "bg-[#12141a]",
  },
  "icon-color": {
    src: "/templates/app-icon.jpg",
    cls: "h-full w-full object-contain p-3",
    bg: "bg-[#09090c]",
  },
};

interface CachedPreview {
  primary: string;
  siblings: string[];
  fitMode: "cover" | "framed";
}

const projectPreviewCache = new Map<string, CachedPreview>();

function isLandscapeRatio(ratio?: string): boolean {
  if (!ratio) return false;
  const [w, h] = ratio.split(":").map(Number);
  return Boolean(w && h && w / h >= 1.25);
}

function artworkToPreviewUri(art: Parameters<typeof renderArtworkSvg>[0]): string {
  if (art.mode === "visual" && art.image) return art.image;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderArtworkSvg(art));
}

function ProjectCover({ project, compact = false }: { project: ProjectMeta; compact?: boolean }) {
  const tile = useRef<HTMLDivElement>(null);
  const cacheKey = `${project.id}:${project.updatedAt}`;
  const [preview, setPreview] = useState<CachedPreview | undefined>(() =>
    projectPreviewCache.get(cacheKey),
  );
  useEffect(() => {
    const cached = projectPreviewCache.get(cacheKey);
    if (cached) {
      setPreview(cached);
      return;
    }
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        void loadWorkspaceFromIndexedDb(project.id)
          .then((saved) => {
            if (!saved || cancelled) return;
            // Prefer the last edited/mixed/series/generated result, then uploaded asset image.
            const reversed = saved.nodes.slice().reverse();
            const result = reversed.find(
              (n) => n.artwork || n.directions?.length || n.seriesItems?.length,
            );
            const art =
              result?.artwork ??
              result?.directions?.[result.keepIdx ?? 0]?.artwork ??
              result?.seriesItems?.[0]?.artwork;
            if (art) {
              const primary = artworkToPreviewUri(art);
              const rawSiblings =
                result?.directions
                  ?.map((d) => d.artwork)
                  .filter((a) => a && a !== art)
                  .slice(0, 2) ??
                result?.seriesItems
                  ?.map((s) => s.artwork)
                  .filter((a) => a && a !== art)
                  .slice(0, 2) ??
                [];
              const siblings = rawSiblings.map(artworkToPreviewUri);
              const fitMode: CachedPreview["fitMode"] =
                (art.mode === "visual" && Boolean(art.image)) || isLandscapeRatio(art.ratio)
                  ? "cover"
                  : "framed";
              const entryData: CachedPreview = { primary, siblings, fitMode };
              projectPreviewCache.set(cacheKey, entryData);
              setPreview(entryData);
              return;
            }
            const assetNode = reversed.find((n) => n.kind === "asset" && n.image);
            if (assetNode?.image) {
              const entryData: CachedPreview = {
                primary: assetNode.image,
                siblings: [],
                fitMode: "cover",
              };
              projectPreviewCache.set(cacheKey, entryData);
              setPreview(entryData);
            }
          })
          .catch(() => {
            // A missing preview must not prevent opening or recovering the project.
          });
      },
      { rootMargin: "160px" },
    );
    if (tile.current) observer.observe(tile.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [cacheKey, project.id]);
  const templateCover = TEMPLATE_COVER[project.template];
  return (
    <div
      ref={tile}
      className={`relative grid aspect-[374/218] w-full shrink-0 place-items-center overflow-hidden rounded-2xl ring-1 ring-inset ring-white/[0.06] ${
        templateCover ? templateCover.bg : "bg-well"
      }`}
      style={
        templateCover || preview
          ? undefined
          : {
              backgroundImage: `radial-gradient(ellipse at 50% 110%, color-mix(in srgb, ${project.accent} 30%, transparent), transparent 90%), radial-gradient(circle, var(--al-dot) 1px, transparent 1px)`,
              backgroundSize: "100% 100%, 16px 16px",
            }
      }
    >
      {preview ? (
        preview.fitMode === "cover" || compact ? (
          <>
            <img
              src={preview.primary}
              alt={project.name + " 作品预览"}
              className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out motion-safe:group-hover:scale-105"
            />
            {!compact && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/35 to-transparent" />
            )}
          </>
        ) : (
          <>
            {/* Ambient color backdrop derived from the artwork itself — eliminates harsh letterbox bars */}
            <img
              src={preview.primary}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-55 blur-2xl saturate-125"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/15 via-black/25 to-black/45"
            />
            {/* Framed gallery presentation for portrait posters / multi-direction explorations */}
            <div className="relative flex h-full w-full items-center justify-center px-4 py-3">
              {preview.siblings[0] && (
                <img
                  src={preview.siblings[0]}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none h-[72%] w-auto -mr-6 -rotate-6 rounded-lg object-cover opacity-75 shadow-lg ring-1 ring-white/12 transition-transform duration-300 ease-out motion-safe:group-hover:-translate-x-1.5 motion-safe:group-hover:-rotate-8"
                />
              )}
              <img
                src={preview.primary}
                alt={project.name + " 作品预览"}
                className="relative z-10 h-[86%] w-auto rounded-[10px] object-contain shadow-[0_14px_32px_rgba(0,0,0,0.48)] ring-1 ring-white/15 transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.04]"
              />
              {preview.siblings[1] && (
                <img
                  src={preview.siblings[1]}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none h-[72%] w-auto -ml-6 rotate-6 rounded-lg object-cover opacity-75 shadow-lg ring-1 ring-white/12 transition-transform duration-300 ease-out motion-safe:group-hover:translate-x-1.5 motion-safe:group-hover:rotate-8"
                />
              )}
            </div>
          </>
        )
      ) : project.template === "poster-demo" && project.id === "default" ? (
        <div
          className="absolute inset-0 flex flex-col justify-between bg-cover bg-center p-5 text-white"
          style={{ backgroundImage: "linear-gradient(transparent 50%, #080a20c9),url(/moon.png)" }}
        >
          {!compact && (
            <>
              <span className="text-[11px] tracking-[.28em]">LUNAR WALK</span>
              <strong className="text-2xl font-bold truncate">{project.name}</strong>
            </>
          )}
        </div>
      ) : templateCover ? (
        <>
          <SmoothImage
            alt={project.name}
            src={templateCover.src}
            className={`${templateCover.cls} transition-transform duration-500 ease-out motion-safe:group-hover:scale-105`}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent" />
        </>
      ) : (
        <div className="relative flex h-full w-full items-center justify-center px-5">
          {/* Subtle node-flow connector behind artboards */}
          <svg
            aria-hidden="true"
            viewBox="0 0 320 100"
            className="pointer-events-none absolute top-1/2 w-full -translate-y-1/2 fill-none stroke-ink-2/22"
          >
            <path d="M-2 24 C78 24 72 50 132 50 H188 C248 50 242 24 322 24" />
            <path d="M-2 76 C78 76 72 50 132 50 M188 50 C248 50 242 76 322 76" />
          </svg>
          {/* Miniature A / B / D artboard trio reflecting this project */}
          <div className="relative flex items-end gap-2 transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.04]">
            <div className="flex h-[74px] w-[54px] -rotate-3 flex-col justify-between rounded-md border border-white/12 bg-[#16171d] p-1.5 shadow-md">
              <div className="flex gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: project.accent }}
                />
                <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
              </div>
              <div className="space-y-1">
                <div className="h-1.5 w-7 rounded-xs bg-white/45" />
                <div className="h-1 w-5 rounded-xs bg-white/20" />
              </div>
            </div>
            <div
              className="z-10 flex h-[86px] w-[64px] flex-col justify-between rounded-lg border p-2 shadow-xl"
              style={{
                borderColor: `color-mix(in srgb, ${project.accent} 55%, rgba(255,255,255,0.16))`,
                background: `linear-gradient(155deg, color-mix(in srgb, ${project.accent} 28%, #15161b) 0%, #121318 100%)`,
              }}
            >
              <span
                className="inline-block w-fit rounded px-1 py-0.5 text-[7.5px] font-semibold tracking-wider text-white/95"
                style={{ backgroundColor: project.accent }}
              >
                {project.nodeCount > 2 ? "D 稿" : "画布"}
              </span>
              <div className="space-y-1">
                <p className="line-clamp-2 text-[9px] font-semibold leading-tight text-white/92">
                  {project.name}
                </p>
                <div className="h-1 w-8 rounded-full bg-white/25" />
              </div>
            </div>
            <div className="flex h-[74px] w-[54px] rotate-3 flex-col justify-between rounded-md border border-white/12 bg-[#1a1b20] p-1.5 shadow-md">
              <div className="h-6 w-full rounded-xs bg-white/10" />
              <div className="space-y-1">
                <div className="h-1.5 w-8 rounded-xs bg-white/35" />
                <div className="h-2.5 w-full rounded-xs border border-dashed border-white/20" />
              </div>
            </div>
          </div>
        </div>
      )}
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
  const type = {
    blank: "自由画布",
    "icon-color": "图标调色",
    "poster-demo": "海报探索",
    "ecommerce-scene": "电商主图",
    "ip-style": "IP 角色",
  }[project.template];
  const action = "flex w-full items-center gap-3 rounded-xl px-3 py-3 hover:bg-fill-hover";
  const actions = (
    <div onClick={(e) => e.stopPropagation()} className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        aria-label={favorite ? "取消收藏" : "收藏项目"}
        aria-pressed={favorite}
        onClick={(e) => {
          e.stopPropagation();
          onFavorite();
        }}
        className={`grid size-7 2xl:size-8 place-items-center rounded-lg transition hover:bg-fill-hover ${
          favorite
            ? "text-[#ffc478] opacity-100"
            : "text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-ink"
        }`}
      >
        <Star size={14} strokeWidth={1.7} />
      </button>
      <Popover.Root open={menu} onOpenChange={setMenu}>
        <Popover.Trigger
          aria-label="项目操作"
          onClick={(e) => e.stopPropagation()}
          className="grid size-7 2xl:size-8 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <Ellipsis size={15} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={4}
            onClick={(e) => e.stopPropagation()}
            className="altera-glass z-50 w-52 rounded-2xl border border-line p-2 text-sm text-ink"
            onCloseAutoFocus={(e) => {
              if (editing) e.preventDefault();
            }}
          >
            <button
              type="button"
              className={action}
              onClick={() => {
                setMenu(false);
                onOpen();
              }}
            >
              <FolderOpen size={14} />
              打开项目
            </button>
            <button
              type="button"
              className={action}
              onClick={() => {
                setMenu(false);
                onFavorite();
              }}
            >
              <Star size={14} />
              {favorite ? "取消收藏" : "收藏项目"}
            </button>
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
                void confirmAction({
                  title: `删除项目「${project.name}」？`,
                  description: "此操作不可撤销。",
                  confirmLabel: "删除项目",
                  destructive: true,
                }).then((ok) => {
                  if (ok) onDelete();
                });
              }}
            >
              <Trash2 size={14} />
              删除项目
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );

  const metaBlock = (
    <div className="min-w-0 flex-1">
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent size="md" aria-describedby={undefined} onClick={(e) => e.stopPropagation()}>
          <DialogTitle>重命名项目</DialogTitle>
          <form
            className="mt-6"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
              if (!name) return;
              if (name !== project.name) onRename(name);
              setEditing(false);
            }}
          >
            <label className="block text-sm text-ink-2">
              项目名称
              <input
                name="name"
                required
                pattern=".*\S.*"
                defaultValue={project.name}
                onFocus={(e) => e.target.select()}
                className="mt-3 h-12 w-full rounded-xl border border-line-strong bg-well px-4 text-base text-ink focus:border-accent"
              />
            </label>
            <DialogFooter>
              <DialogClose type="button" className="studio-action">
                取消
              </DialogClose>
              <button type="submit" className="studio-action studio-primary">
                保存名称
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <button
        type="button"
        className="block w-full cursor-pointer truncate text-left text-[14.5px] 2xl:text-[15.5px] font-medium leading-[21px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      >
        {project.name}
      </button>
      <div className={`mt-1 truncate text-[12px] 2xl:text-[12.5px] leading-[18px] text-muted ${list ? "lg:hidden" : ""}`}>
        {list && type + "  ·  "}
        {formatRelativeTime(project.updatedAt)}  ·  {project.nodeCount} 个节点
      </div>
    </div>
  );

  if (list) {
    return (
      <article
        onClick={() => {
          if (!editing && !menu) onOpen();
        }}
        className="group project-columns project-entry"
      >
        <div className="min-w-0 flex items-center gap-4">
          <div className="project-mini shrink-0 w-16 md:w-[92px] xl:w-[116px] overflow-hidden rounded-md">
            <ProjectCover key={project.updatedAt} project={project} compact />
          </div>
          {metaBlock}
        </div>
        <span className="hidden lg:block">{project.nodeCount} 个</span>
        <span className="hidden lg:block">{formatRelativeTime(project.updatedAt)}</span>
        <span className="hidden lg:block">本机浏览器</span>
        {actions}
      </article>
    );
  }

  return (
    <article
      onClick={() => {
        if (!editing && !menu) onOpen();
      }}
      className={`group flex min-w-0 flex-col rounded-2xl transition duration-200 hover:-translate-y-0.5 ${
        !editing ? "cursor-pointer" : ""
      }`}
    >
      <ProjectCover key={project.updatedAt} project={project} />
      <div className="mt-2.5 flex items-start justify-between gap-2 px-0.5">
        {metaBlock}
        {actions}
      </div>
    </article>
  );
}

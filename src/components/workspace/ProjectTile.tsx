import * as Popover from "@radix-ui/react-popover";
import { FolderOpen, Copy, Ellipsis, Pencil, Star, Trash2 } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import type { ProjectMeta } from "@core/projects.ts";

import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import { loadWorkspaceFromIndexedDb } from "@core/persistence.ts";
import { editableSvg } from "@core/exportImage.ts";
import { scenePreviewImage, sceneTemplates } from "@core/sceneTemplates.ts";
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

async function artworkToPreviewUri(art: Parameters<typeof renderArtworkSvg>[0]) {
  if (art.mode === "visual" && art.image) return art.image;
  // SVGs loaded through an <img> cannot load the external photo in a template poster.
  const markup =
    art.image && sceneTemplates.some((s) => s.id === "poster-demo" && s.asset === art.image)
      ? await editableSvg({ ...art, image: scenePreviewImage(art) })
      : renderArtworkSvg(art);
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup);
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
          .then(async (saved) => {
            if (!saved || cancelled) return;
            // Prefer the last edited/mixed/generated result, then uploaded asset image.
            const reversed = saved.nodes.slice().reverse();
            const result = reversed.find(
              (n) => n.artwork || n.directions?.length,
            );
            const art =
              result?.artwork ??
              result?.directions?.[result.keepIdx ?? 0]?.artwork;
            if (art) {
              const primary = await artworkToPreviewUri(art);
              const rawSiblings =
                result?.directions
                  ?.map((d) => d.artwork)
                  .filter((a) => a && a !== art)
                  .slice(0, 2) ??
                [];
              const siblings = await Promise.all(rawSiblings.map(artworkToPreviewUri));
              if (cancelled) return;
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
  const templateCover = sceneTemplates.find((scene) => scene.id === project.template)?.directions[0]
    .artwork;
  return (
    <div
      ref={tile}
      className="relative grid aspect-video w-full shrink-0 place-items-center overflow-hidden rounded-lg ring-1 ring-inset ring-line bg-well"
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
          <img
            src={preview.primary}
            alt={project.name + " 作品预览"}
            className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out motion-safe:group-hover:scale-105"
          />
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
            <div className="absolute inset-0 flex items-center justify-center px-3 py-1.5">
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
          className="absolute inset-0 flex flex-col justify-between bg-cover bg-center p-[7%] text-white"
          style={{ backgroundImage: "linear-gradient(transparent 50%, #080a20c9),url(/moon-preview.jpg)" }}
        >
          {!compact && (
            <>
              <span className="text-[9px] tracking-[.22em]">LUNAR WALK</span>
              <strong className="truncate text-lg font-bold xl:text-xl">{project.name}</strong>
            </>
          )}
        </div>
      ) : templateCover ? (
        <SmoothImage
          alt={project.name}
          src={scenePreviewImage(templateCover)}
          className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-105"
        />
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 240 128"
          className="absolute inset-0 size-full transition-transform motion-safe:group-hover:scale-105"
          style={{ color: project.accent }}
        >
          <path
            d="M74 48 C88 48 90 64 104 64 M136 64 C150 64 152 80 166 80"
            fill="none"
            stroke="var(--al-muted)"
          />
          {[36, 166].map((x, i) => (
            <g key={x} transform={`translate(${x} ${i ? 56 : 24})`}>
              <rect
                width="38"
                height="48"
                rx="5"
                fill="var(--al-well)"
                stroke="var(--al-line-strong)"
              />
              <circle cx="7" cy="8" r="2" fill="currentColor" />
              <rect x="5" y="15" width="28" height="17" rx="2" fill="var(--al-surface-2)" />
              <path d="M6 39h17" stroke="var(--al-muted)" strokeWidth="2" strokeLinecap="round" />
            </g>
          ))}
          <rect
            x="97"
            y="34"
            width="46"
            height="60"
            rx="6"
            fill="var(--al-surface)"
            stroke="currentColor"
          />
          <rect x="103" y="40" width="34" height="33" rx="3" fill="currentColor" opacity=".32" />
          <path
            d="M105 80h24m-24 6h14"
            stroke="var(--al-ink-2)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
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
    <div
      onClick={(e) => e.stopPropagation()}
      className={`flex shrink-0 items-center gap-0.5 ${list ? "" : "absolute right-1.5 top-1.5 z-10 rounded-lg bg-well/95 shadow-sm transition-opacity"} ${
        list || favorite || menu
          ? ""
          : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100"
      }`}
    >
      <button
        type="button"
        aria-label={favorite ? "取消收藏" : "收藏项目"}
        aria-pressed={favorite}
        onClick={(e) => {
          e.stopPropagation();
          onFavorite();
        }}
        className="grid size-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink aria-pressed:text-ink pointer-coarse:size-8"
      >
        <Star size={14} strokeWidth={1.7} className={favorite ? "fill-current" : ""} />
      </button>
      <Popover.Root open={menu} onOpenChange={setMenu}>
        <Popover.Trigger
          aria-label="项目操作"
          onClick={(e) => e.stopPropagation()}
          className="grid size-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink pointer-coarse:size-8"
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
    <div className={list ? "min-w-0 flex-1" : "mt-2 flex min-w-0 items-center gap-2"}>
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
        title={project.name}
        className="block w-full min-w-0 flex-1 cursor-pointer truncate text-left text-[13px] font-medium leading-5 text-ink focus-visible:ring-2 focus-visible:ring-accent xl:text-sm"
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      >
        {project.name}
      </button>
      <div
        className={`truncate text-[11px] leading-[18px] text-muted xl:text-xs ${list ? "lg:hidden" : "shrink-0 @max-[340px]:hidden"}`}
      >
        {list && type + "  ·  "}
        {formatRelativeTime(project.updatedAt)}
        {list && `  ·  ${project.nodeCount} 个节点`}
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
        <div className="min-w-0 flex items-center gap-3">
          <div className="project-mini w-14 shrink-0 overflow-hidden rounded-md md:w-[72px]">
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
      className={`group relative flex min-w-0 flex-col rounded-lg ${
        !editing ? "cursor-pointer" : ""
      }`}
    >
      <ProjectCover key={project.updatedAt} project={project} />
      {metaBlock}
      {actions}
    </article>
  );
}

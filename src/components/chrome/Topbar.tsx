import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import { PosterPreview } from "./CanvasPanels.tsx";
import { lazy, Suspense, useState } from "react";
import { isUnlimitedCredits } from "@core/platform.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import * as Popover from "@radix-ui/react-popover";
import {
  PanelLeft,
  CloudOff,
  MessageCircle,
  CircleCheck,
  CircleAlert,
  BookmarkPlus,
  ChevronDown,
  Coins,
  Download,
  FileCode2,
  Image as ImageIcon,
  LayoutPanelTop,
  LogIn,
  LogOut,
  Maximize2,
  Palette,
  Redo2,
  RotateCcw,
  Share2,
  Undo2,
} from "lucide-react";
import type { AuthUser } from "@core/auth.ts";
import { estimateExportDimensions } from "@core/exportImage.ts";
import { chooseNode } from "@/store/graphHelpers.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const PublishDialog = lazy(() => import("./PublishDialog.tsx"));

interface TopbarProps {
  starting?: boolean;
  onFit: () => void;
  onBackToWorkspace?: () => void;
  user?: AuthUser | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
}

export function Topbar({ starting, onFit, onBackToWorkspace, user, onOpenAuth, onSignOut }: TopbarProps) {
  const focusPromptBar = useCanvasStore((s) => s.focusPromptBar);
  const [sharing, setSharing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const exportOpen = useCanvasStore((s) => s.exportOpen);
  const setExportOpen = useCanvasStore((s) => s.setExportOpen);
  const saveError = useCanvasStore((s) => s.saveError);
  const projectName = useCanvasStore((s) => s.projectName);
  const setProjectName = useCanvasStore((s) => s.setProjectName);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);

  const service = useCanvasStore((s) => s.service);
  const usage = service?.maxTask ? service.usage : undefined;
  const unlimited = isUnlimitedCredits(usage?.available);
  const creditLimit = usage?.limit && usage.limit > 0 ? usage.limit : 0;
  const creditAvailable = usage ? Math.max(0, usage.available) : 0;
  const creditUsed = creditLimit > 0 ? Math.max(0, creditLimit - creditAvailable) : 0;
  const creditPercent = unlimited
    ? 100
    : creditLimit > 0
      ? Math.max(0, Math.min(100, Math.round((creditAvailable / creditLimit) * 100)))
      : 0;
  const creditBarColor =
    !unlimited && creditLimit > 0 && creditAvailable === 0
      ? "bg-rose-400"
      : !unlimited && creditPercent <= 20
        ? "bg-amber-400"
        : "bg-primary";
  const creditTooltip = usage
    ? unlimited
      ? "当前账号享有无限积分额度"
      : `今日剩余积分 ${creditAvailable} / ${creditLimit}（已用 ${creditUsed}${usage.held ? ` · 进行中 ${usage.held}` : ""}）`
    : "正在读取积分额度";
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const exportReviewBoard = useCanvasStore((s) => s.exportReviewBoard);
  const exportPalette = useCanvasStore((s) => s.exportPalette);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const resetExample = useCanvasStore((s) => s.resetExample);

  const confirmReset = () => {
    void confirmAction({
      title: "替换为示例画布？",
      description: "未导出的内容仅能在本次会话中通过撤销恢复。",
      confirmLabel: "替换画布",
      destructive: true,
    }).then((ok) => {
      if (ok) resetExample();
    });
  };

  const exportTarget = exportOpen
    ? chooseNode(useCanvasStore.getState(), (n) => !!(n.artwork || n.directions?.length))
    : undefined;
  const exportArtwork =
    exportTarget?.artwork || exportTarget?.directions?.[exportTarget.keepIdx ?? 0]?.artwork;
  const pngDims = exportArtwork ? estimateExportDimensions(exportArtwork, 2) : null;
  const svgDims = exportArtwork ? estimateExportDimensions(exportArtwork, 1) : null;

  const handleExportFormat = (format: "png" | "svg" | "copy") => {
    const target = chooseNode(
      useCanvasStore.getState(),
      (n) => !!(n.artwork || n.directions?.length),
    );
    if (target) void exportNodeImage(target.id, format);
    else useCanvasStore.getState().showToast("请选择一个有画面的编辑或探索节点");
    setExportOpen(false);
  };

  return (
    <>
      <div className={starting ? "start-project" : "pointer-events-auto fixed top-3 left-3 lg:top-6 lg:left-7 z-30 flex h-12 max-w-[50vw] items-center gap-3"}>
        {onBackToWorkspace ? (
          <Tooltip label="返回工作台" side="bottom">
            <button
              onClick={onBackToWorkspace}
              aria-label="返回工作台"
              className="inline-flex h-10 shrink-0 items-center gap-3 rounded-xl px-1 text-ink hover:bg-fill-hover"
            >
              {!starting && <PanelLeft size={20} className="hidden text-ink-2 min-[400px]:block" />}
              <span className={starting ? "flex" : "flex border-line-strong min-[400px]:border-l min-[400px]:pl-3"}>
                <FormoLogo decorative className="hidden h-6 sm:block" />
                <FormoLogo decorative variant="small" className="block h-5 sm:hidden" />
              </span>
            </button>
          </Tooltip>
        ) : (
          <button
            onClick={onFit}
            title="回到画布全景"
            aria-label="Formo 画布全景"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-xl transition hover:bg-fill-hover"
          >
            <FormoLogo decorative variant="small" className="block h-5" />
          </button>
        )}

        {starting ? <span className="start-separator" /> : <span className="text-lg text-muted">/</span>}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 min-w-0 items-center gap-0.5">
            {editingTitle ? (
              <input
                autoFocus
                aria-label="重命名项目"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const clean = titleDraft.trim();
                  if (clean && clean !== projectName) setProjectName(clean);
                  setEditingTitle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const clean = titleDraft.trim();
                    if (clean && clean !== projectName) setProjectName(clean);
                    setEditingTitle(false);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setEditingTitle(false);
                  }
                }}
                className="h-7 w-44 rounded-lg border border-line-strong bg-surface px-2 text-sm font-medium text-ink outline-none"
              />
            ) : (
              <button
                type="button"
                title="点击重命名项目"
                onClick={() => {
                  setTitleDraft(projectName);
                  setEditingTitle(true);
                }}
                className={starting ? "start-title" : "max-w-[min(19vw,240px)] truncate rounded-lg px-1.5 py-0.5 text-sm font-medium text-ink transition hover:bg-fill-hover"}
              >
                <span className="truncate">{projectName}</span>
                {starting && <ChevronDown size={18} className="shrink-0 text-muted" />}
              </button>
            )}
          </div>
          <span
            className={starting ? "start-save" : "hidden xl:flex shrink-0 items-center gap-2 text-xs text-muted"}
            title={saveError || "项目保存在当前浏览器"}
          >
            {starting && !saveError ? (
              <CloudOff size={21} aria-label="项目保存在当前浏览器" />
            ) : saveError ? (
              <>
                <CircleAlert size={15} />
                保存失败
              </>
            ) : (
              <>
                <CircleCheck size={15} />
                本机自动保存
              </>
            )}
          </span>
        </div>
      </div>

      <header className={starting ? "start-tools" : "studio-tools altera-glass fixed top-3 right-3 lg:top-6 lg:right-7 z-30 flex items-center gap-0.5 rounded-[18px] border border-line p-1.5"}>
        <Tooltip label="撤销 ⌘Z">
          <button
            onClick={undo}
            data-action="undo"
            aria-label="撤销"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Undo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <Tooltip label="重做 ⇧⌘Z">
          <button
            onClick={redo}
            data-action="redo"
            aria-label="重做"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Redo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        {!starting && (
          <>
            <Tooltip label="适应视野 F">
              <button
                onClick={onFit}
                aria-label="适应视野"
                className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <Maximize2 className="h-[17px] w-[17px]" />
              </button>
            </Tooltip>

            <Tooltip label="重置示例">
              <button
                onClick={confirmReset}
                aria-label="重置示例"
                className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <RotateCcw className="h-[17px] w-[17px]" />
              </button>
            </Tooltip>

            <span className="mx-1 h-5 w-px bg-line" />
          </>
        )}

        <Tooltip label={`${creditTooltip} · 点击设置画质或充值`}>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={`积分与生成设置 · ${creditTooltip}`}
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-2.5 text-[12.5px] font-normal text-ink transition hover:bg-fill-hover"
          >
            <Coins className="h-4 w-4 shrink-0 text-ink-2" />
            <span className="tabular-nums">
              {usage ? (
                unlimited ? (
                  "无限积分"
                ) : (
                  <>
                    <span className="font-medium text-ink">{creditAvailable}</span>
                    <span className="text-muted"> / {creditLimit}</span>
                  </>
                )
              ) : (
                <span className="text-muted">积分 --</span>
              )}
            </span>
            {usage && (
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-white/[0.12]">
                <span
                  className={`block h-full rounded-full transition-[width] duration-300 ${creditBarColor}`}
                  style={{ width: `${creditPercent}%` }}
                />
              </span>
            )}
          </button>
        </Tooltip>

        {starting && (
          <Tooltip label="打开 AI 创意助手 ⌘/">
            <button
              type="button"
              data-action="chat"
              aria-label="打开项目对话"
              onClick={focusPromptBar}
            >
              <MessageCircle />
            </button>
          </Tooltip>
        )}
        <button
          type="button"
          onClick={() => setSharing(true)}
          data-action="share"
          aria-label="分享只读示例"
          className="inline-flex h-9 items-center gap-1.5 rounded-2xl px-3 text-[13px] text-ink hover:bg-fill-hover"
        >
          <Share2 className="h-3.5 w-3.5" />
          {starting && <span>分享</span>}
        </button>

        {!starting && (user ? (
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label="账号菜单"
                className="inline-flex h-9 items-center gap-1.5 rounded-2xl px-2 text-[12.5px] text-ink-2 hover:bg-fill-hover hover:text-ink"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name || ""}
                    className="h-5 w-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-accent/25 text-[10px] font-semibold text-accent-bright">
                    {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                  </span>
                )}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={8}
                className="altera-glass z-50 w-48 rounded-2xl border border-line p-2 text-xs text-ink"
              >
                <div className="border-b border-line px-2 py-1.5">
                  <div className="truncate font-medium text-ink">{user.name}</div>
                  {(user.phone || user.email) && (
                    <div className="truncate text-[11px] text-muted">
                      {user.phone || user.email}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSignOut?.()}
                  className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-rose-400 hover:bg-rose-500/12"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出登录
                </button>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : onOpenAuth ? (
          <Tooltip label="登录 / 注册 Formo">
            <button
              type="button"
              aria-label="登录 / 注册 Formo"
              onClick={onOpenAuth}
              className="inline-flex h-9 items-center gap-1 rounded-2xl px-2.5 text-[12.5px] text-ink-2 hover:bg-fill-hover hover:text-ink"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">登录</span>
            </button>
          </Tooltip>
        ) : null)}
        {sharing && (
          <Suspense
            fallback={
              <span role="status" className="text-xs">
                加载中…
              </span>
            }
          >
            <PublishDialog onClose={() => setSharing(false)} />
          </Suspense>
        )}

        <Popover.Root open={exportOpen} onOpenChange={setExportOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              data-action="export"
              aria-label="导出"
              className="ml-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出</span>
              {!starting && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="altera-glass z-50 w-[min(92vw,380px)] max-h-[78dvh] overflow-auto rounded-[18px] border border-line-strong p-3 text-sm text-ink shadow-2xl focus:outline-none"
            >
              <div className="mb-2 flex items-center gap-4 border-b border-line px-3 py-4 text-base font-medium text-ink">
                {exportArtwork && (
                  <div className="w-14 shrink-0 overflow-hidden rounded-lg">
                    <PosterPreview art={exportArtwork} />
                  </div>
                )}
                <span className="min-w-0 truncate">
                  {projectName}　/　导出
                  {exportArtwork && (
                    <small className="mt-2 block text-xs text-muted">
                      {exportArtwork.ratio}　·　{exportTarget?.artwork ? "编辑副本" : "探索方向"}
                    </small>
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleExportFormat("png")}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <ImageIcon className="h-3.5 w-3.5 text-ink-2" />
                <div>
                  <div className="font-medium text-ink">
                    高清 PNG (2×)
                    {pngDims && (
                      <span className="ml-1.5 font-mono text-[10px] font-normal text-muted">
                        {pngDims[0]}×{pngDims[1]} px
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted">适合直接演示与发图</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleExportFormat("svg")}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <FileCode2 className="h-3.5 w-3.5 text-accent-bright" />
                <div>
                  <div className="font-medium text-ink">
                    可编辑 SVG
                    {svgDims && (
                      <span className="ml-1.5 font-mono text-[10px] font-normal text-muted">
                        {svgDims[0]}×{svgDims[1]}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted">保留矢量文字与形状，嵌入图片</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleExportFormat("copy")}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <FileCode2 className="h-3.5 w-3.5 text-accent-bright" />
                复制 SVG
              </button>
              <button
                type="button"
                onClick={() => {
                  void exportReviewBoard();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <LayoutPanelTop className="h-3.5 w-3.5 text-jade" />
                <div>
                  <div className="font-medium text-ink">评审对比长图</div>
                  <div className="text-xs text-muted">选择顺序与公开说明</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportPalette();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <Palette className="h-3.5 w-3.5 text-pink-400" />
                <div>
                  <div className="font-medium text-ink">色板 JSON</div>
                  <div className="text-xs text-muted">仅导出选定配色与主色</div>
                </div>
              </button>
              <div className="my-1 h-px bg-line" />
              <button
                type="button"
                onClick={() => {
                  saveCurrentAsTechnique();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-fill-hover"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-amber-400" />
                <div>
                  <div className="font-medium text-ink">存为脱敏技法卡</div>
                  <div className="text-xs text-muted">剥离原图与文案，下次一键重跑</div>
                </div>
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </header>
    </>
  );
}

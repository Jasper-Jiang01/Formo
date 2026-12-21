import { CanvasExport } from "./CanvasActions.tsx";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { m } from "motion/react";
import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import { lazy, Suspense, useState } from "react";
import { isUnlimitedCredits, needsCloudAuth } from "@core/platform.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import * as Popover from "@radix-ui/react-popover";
import {
  Share2,
  PanelLeft,
  CloudOff,
  CircleCheck,
  CircleAlert,
  ChevronDown,
  Coins,
  LogIn,
  LogOut,
  Maximize2,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import type { AuthUser } from "@core/auth.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const PublishDialog = lazy(() => import("./PublishDialog.tsx"));

interface TopbarProps {
  starting?: boolean;
  revealed?: boolean;
  onFit: () => void;
  onBackToWorkspace?: () => void;
  user?: AuthUser | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
}

export function Topbar({ starting, revealed = true, onFit, onBackToWorkspace, user, onOpenAuth, onSignOut }: TopbarProps) {
  const desktop = useDesktopCanvas();
  const [sharing, setSharing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const saving = useCanvasStore((s) => s.saving);
  const saveError = useCanvasStore((s) => s.saveError);
  const projectName = useCanvasStore((s) => s.projectName);
  const setProjectName = useCanvasStore((s) => s.setProjectName);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);

  const service = useCanvasStore((s) => s.service);
  const needsLogin = needsCloudAuth(service);
  const usage = service?.maxTask && !needsLogin ? service.usage : undefined;
  const unlimited = isUnlimitedCredits(usage?.available);
  const creditLimit = usage?.limit && usage.limit > 0 ? usage.limit : 0;
  const creditAvailable = usage ? Math.max(0, usage.available) : 0;
  const creditUsed = creditLimit > 0 ? Math.max(0, creditLimit - creditAvailable - (usage?.held ?? 0)) : 0;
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
    : needsLogin ? "登录后查看积分" : "查看积分额度";
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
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

  return (
    <>
      <m.div
        initial={{ y: -64, opacity: 0 }}
        animate={revealed ? { y: 0, opacity: 1 } : { y: -64, opacity: 0 }}
        transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
        className={starting ? "start-project" : "pointer-events-auto fixed top-3 left-3 lg:top-6 lg:left-7 z-30 flex h-12 max-w-[50vw] items-center gap-3"}
      >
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
              <CloudOff size={21} aria-label={saving ? "正在保存" : "项目保存在当前浏览器"} />
            ) : saveError ? (
              <>
                <CircleAlert size={15} />
                保存失败
              </>
            ) : (
              <>
                <CircleCheck size={15} />
                {saving ? "正在保存…" : "已保存到本机"}
              </>
            )}
          </span>
        </div>
      </m.div>

      <m.header
        initial={{ y: -64, opacity: 0 }}
        animate={revealed ? { y: 0, opacity: 1 } : { y: -64, opacity: 0 }}
        transition={{ duration: 0.52, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
        className={starting ? "start-tools" : "studio-tools altera-glass fixed top-3 right-3 lg:top-6 lg:right-7 z-30 flex items-center gap-0.5 rounded-[20px] border border-node-border/80 p-1.5"}
      >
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

        <Tooltip label="分享只读示例">
          <button type="button" aria-label="分享只读示例" onClick={() => setSharing(true)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-fill-hover hover:text-ink">
            <Share2 size={16} />
          </button>
        </Tooltip>
        {sharing && <Suspense fallback={null}><PublishDialog onClose={() => setSharing(false)} /></Suspense>}
        <Tooltip label={`${creditTooltip} · 查看明细与充值`}>
          <button
            type="button"
            data-action="settings"
            onClick={() => setSettingsOpen(true)}
            aria-label={`我的积分 · ${creditTooltip}`}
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
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-line-strong">
                <span
                  className={`block h-full rounded-full transition-[width] duration-300 ${creditBarColor}`}
                  style={{ width: `${creditPercent}%` }}
                />
              </span>
            )}
          </button>
        </Tooltip>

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
        {desktop && !starting && <CanvasExport />}
      </m.header>
    </>
  );
}

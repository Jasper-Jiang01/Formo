import { lazy, Suspense, useState } from "react";
import { qualityNames, modeNames } from "@core/platform.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronDown,
  Cpu,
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
import { needsApiKey } from "@core/aiConfig.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const PublishDialog = lazy(() => import("./PublishDialog.tsx"));

interface TopbarProps {
  onFit: () => void;
  onBackToWorkspace?: () => void;
  user?: AuthUser | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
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

export function Topbar({ onFit, onBackToWorkspace, user, onOpenAuth, onSignOut }: TopbarProps) {
  const [sharing, setSharing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const exportOpen = useCanvasStore((s) => s.exportOpen);
  const setExportOpen = useCanvasStore((s) => s.setExportOpen);
  const projectName = useCanvasStore((s) => s.projectName);
  const setProjectName = useCanvasStore((s) => s.setProjectName);

  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const mode = useCanvasStore((s) => s.serviceMode);
  const quality = useCanvasStore((s) => s.quality);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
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
    exportTarget?.artwork ||
    exportTarget?.directions?.[exportTarget.keepIdx ?? 0]?.artwork;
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
      {/* FLORA-style Top-Left Floating Project Header */}
      <div className="pointer-events-auto fixed top-2.5 left-2.5 z-30 flex items-start gap-1.5">
        {onBackToWorkspace ? (
          <Tooltip label="返回工作台" side="bottom">
            <button
              onClick={onBackToWorkspace}
              aria-label="返回工作台"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface/85 px-2.5 text-xs font-medium text-ink-2 backdrop-blur-md transition hover:border-line-strong hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <BrandEmblem />
              <span>工作台</span>
            </button>
          </Tooltip>
        ) : (
          <button
            onClick={onFit}
            title="回到画布全景"
            aria-label="Formo 首页"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-xl transition hover:bg-fill-hover"
          >
            <BrandEmblem />
          </button>
        )}

        <div className="flex flex-col">
          <div className="flex h-8 items-center gap-0.5">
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
                className="max-w-[240px] truncate rounded-lg px-1.5 py-0.5 text-sm font-medium text-ink transition hover:bg-fill-hover"
              >
                {projectName}
              </button>
            )}
          </div>
          <span className="-mt-1 px-1.5 text-[11.5px] text-muted">Formo · 灵感探索工作台</span>
        </div>
      </div>

      {/* FLORA-style Top-Right Floating Tools Pill */}
      <header className="altera-glass fixed top-2.5 right-2.5 z-30 flex items-center gap-0.5 rounded-[20px] border border-line p-1">
        <Tooltip label="撤销 ⌘Z">
          <button
            onClick={undo}
            aria-label="撤销"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Undo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

        <Tooltip label="重做 ⇧⌘Z">
          <button
            onClick={redo}
            aria-label="重做"
            className="grid h-9 w-9 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Redo2 className="h-[17px] w-[17px]" />
          </button>
        </Tooltip>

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

        <Tooltip
          label={
            mode === "smart"
              ? "智能选择 · " +
                qualityNames[quality] +
                (aiConfig.enabled ? "" : " · 当前使用本机处理")
              : mode === "local"
                ? "本机处理 · 不调用云端模型"
                : needsApiKey(aiConfig)
                  ? "模型已开启但未填写 API Key，点击配置"
                  : aiConfig.enabled
                    ? `BYOK 已启用 · ${aiConfig.model}`
                    : "配置 BYOK / 本地模型"
          }
        >
          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="模型配置"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl border border-line bg-floating-control px-3 text-[13px] font-normal text-ink transition hover:bg-floating-control-hover"
          >
            <Cpu className="h-3.5 w-3.5 text-ink-2" />
            <span>{mode === "local" ? modeNames.local : qualityNames[quality]}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </button>
        </Tooltip>

        <button
          type="button"
          onClick={() => setSharing(true)}
          aria-label="分享只读示例"
          className="inline-flex h-9 items-center gap-1.5 rounded-2xl px-3 text-[13px] text-ink hover:bg-fill-hover"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">分享</span>
        </button>

        {user ? (
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label="账号菜单"
                className="inline-flex h-9 items-center gap-1.5 rounded-2xl px-2 text-[12.5px] text-ink-2 hover:bg-fill-hover hover:text-ink"
              >
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.name || ""} className="h-5 w-5 rounded-full object-cover" />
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
          <Tooltip label="登录 Supabase 账号">
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-9 items-center gap-1 rounded-2xl px-2.5 text-[12.5px] text-ink-2 hover:bg-fill-hover hover:text-ink"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">登录</span>
            </button>
          </Tooltip>
        ) : null}
        {sharing && (
          <Suspense fallback={<span role="status" className="text-xs">加载中…</span>}>
            <PublishDialog onClose={() => setSharing(false)} />
          </Suspense>
        )}

        <Popover.Root open={exportOpen} onOpenChange={setExportOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="ml-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              导出
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="altera-glass z-50 w-[238px] rounded-2xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl focus:outline-none"
            >
              <div className="px-2.5 py-1.5 text-[10.5px] font-medium text-muted">
                交付与评审导出
              </div>
              <button
                type="button"
                onClick={() => handleExportFormat("png")}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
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
                  <div className="text-[10.5px] text-muted">适合直接演示与发图</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleExportFormat("svg")}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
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
                  <div className="text-[10.5px] text-muted">保留矢量文字与形状，嵌入图片</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleExportFormat("copy")}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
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
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
              >
                <LayoutPanelTop className="h-3.5 w-3.5 text-jade" />
                <div>
                  <div className="font-medium text-ink">评审对比长图</div>
                  <div className="text-[10.5px] text-muted">选择顺序与公开说明</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportPalette();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
              >
                <Palette className="h-3.5 w-3.5 text-pink-400" />
                <div>
                  <div className="font-medium text-ink">色板 JSON</div>
                  <div className="text-[10.5px] text-muted">仅导出选定配色与主色</div>
                </div>
              </button>
              <div className="my-1 h-px bg-line" />
              <button
                type="button"
                onClick={() => {
                  saveCurrentAsTechnique();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-amber-400" />
                <div>
                  <div className="font-medium text-ink">存为脱敏技法卡</div>
                  <div className="text-[10.5px] text-muted">剥离原图与文案，下次一键重跑</div>
                </div>
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </header>
    </>
  );
}

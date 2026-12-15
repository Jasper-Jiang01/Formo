import { AnimatePresence, m } from "motion/react";
import {
  extractFirstQuotedText,
  getScopePresentation,
  requestedColor,
  type CommandChip,
} from "@core/commandBar.ts";
import { qualityNames, type Quality } from "@core/platform.ts";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  FileText,
  GitBranch,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  LayoutGrid,
  Link2Off,
  Lock,
  MessageSquare,
  MousePointerClick,
  Palette,
  Pencil,
  Pipette,
  Sparkles,
  Ungroup,
  X,
} from "lucide-react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { CanvasControls } from "./CanvasControls.tsx";
import { ChatHistoryDrawer } from "./ChatHistoryDrawer.tsx";
import { useCommandDock } from "./useCommandDock.ts";

interface BottomDockProps {
  onFit: () => void;
}

function ScopeIcon({ kind }: { kind: NonNullable<ReturnType<typeof getScopePresentation>["pillIcon"]> }) {
  const cls =
    kind === "layer"
      ? "h-3.5 w-3.5 shrink-0 text-[#31d1e9]"
      : "h-3.5 w-3.5 shrink-0 text-[#60dcd6]";
  switch (kind) {
    case "brief":
      return <FileText className={cls} />;
    case "image":
      return <ImageIcon className={cls} />;
    case "multi":
    case "style":
      return <LayoutGrid className={cls} />;
    case "palette":
      return <Palette className={cls} />;
    case "explore":
      return <Sparkles className={cls} />;
    case "direction":
      return <Layers className={cls} />;
    case "layer":
      return <Lock className={cls} />;
    case "stale":
      return <Link2Off className={cls} />;
  }
}

function ChipIcon({ kind }: { kind: CommandChip["icon"] }) {
  const cls = "h-3 w-3 shrink-0 text-ink-2";
  switch (kind) {
    case "sparkles":
      return <Sparkles className={cls} />;
    case "lock":
      return <Lock className={cls} />;
    case "pipette":
      return <Pipette className={cls} />;
    case "grid":
      return <LayoutGrid className={cls} />;
    case "x":
      return <X className={cls} />;
    case "pencil":
      return <Pencil className={cls} />;
    case "ungroup":
      return <Ungroup className={cls} />;
    case "palette":
      return <Palette className={cls} />;
    case "image":
      return <ImageIcon className={cls} />;
    case "gitBranch":
      return <GitBranch className={cls} />;
    case "layers":
      return <Layers className={cls} />;
  }
}

export function BottomDock({ onFit }: BottomDockProps) {
  const {
    phrase, setPhrase, focused,
    setFocused, costConfirm, setCostConfirm, ambiguousPrompt, setAmbiguousPrompt,
    inputRef, aiConfig, mode, running,
    selectNode, selectLayerTarget, clearCommandScope, applyLayerCommand, applyDirectionColorCommand, scope,
    presentation, isStaleLayer, taskLabels, predicted, clearSubmitted,
    handleSubmit, handleChipClick, showQuickChips, formBorderClass,
    chatOpen, setChatOpen, chatMessages, clearChat,
    attachedImages, attachImageFiles, removeAttachedImage,
  } = useCommandDock();
  const quality = useCanvasStore((s) => s.quality);
  const setService = useCanvasStore((s) => s.setService);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [hovered, setHovered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pinnedOpen =
    focused ||
    chatOpen ||
    Boolean(phrase.trim()) ||
    attachedImages.length > 0 ||
    Boolean(costConfirm) ||
    Boolean(ambiguousPrompt) ||
    isStaleLayer;
  const isExpanded = expanded || pinnedOpen;

  const cancelCollapseTimer = () => {
    if (collapseTimerRef.current !== null) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  };

  const scheduleCollapse = () => {
    cancelCollapseTimer();
    collapseTimerRef.current = setTimeout(() => {
      collapseTimerRef.current = null;
      setExpanded(false);
    }, 2600);
  };

  useEffect(() => {
    if (hovered || pinnedOpen) {
      cancelCollapseTimer();
      setExpanded(true);
    } else if (expanded) {
      scheduleCollapse();
    }
    return cancelCollapseTimer;
  }, [hovered, pinnedOpen, expanded]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [phrase, inputRef, isExpanded]);
  return (
    <>
      <CanvasControls onFit={onFit} />
      <div
        onMouseEnter={() => {
          cancelCollapseTimer();
          setHovered(true);
          setExpanded(true);
        }}
        onMouseLeave={() => {
          setHovered(false);
          if (!pinnedOpen) scheduleCollapse();
        }}
        className={`fixed bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2 transition-[width] duration-300 ease-out ${
          isExpanded
            ? "w-[min(640px,calc(100vw-380px))] min-w-[340px]"
            : "w-[min(360px,calc(100vw-380px))] min-w-[260px]"
        }`}
      >
        {/* Confirmation 3: 选区变化 / 选区已失效 (阻止过期指令写入) */}
        {isStaleLayer && scope.kind === "layer" && (
          <div
            role="alertdialog"
            aria-label="选区已失效"
            className="altera-glass w-[min(340px,92vw)] rounded-2xl border border-line-strong p-4 text-left shadow-2xl"
          >
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <MousePointerClick className="h-4 w-4 shrink-0 text-[#c4adff]" />
              <span>选区已失效</span>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-ink-2">
              目标图层已变化，未写入任何修改。重新选中{scope.shortName}后才能继续。
            </p>
            <button
              type="button"
              onClick={() => selectLayerTarget(scope.nodeId, scope.directionId, scope.layer)}
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] bg-primary text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              重新选择{scope.shortName}
            </button>
          </div>
        )}

        {/* Confirmation 2: 范围不明确 (先选择改局部还是改整稿) */}
        {!isStaleLayer && ambiguousPrompt && (
          <div
            role="dialog"
            aria-label="选择修改范围"
            className="altera-glass w-[min(340px,92vw)] rounded-2xl border border-line-strong p-4 text-left shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                <MousePointerClick className="h-4 w-4 shrink-0 text-[#c4adff]" />
                <span>{ambiguousPrompt.title}</span>
              </div>
              <button
                type="button"
                aria-label="关闭范围选择"
                onClick={() => setAmbiguousPrompt(null)}
                className="rounded-lg p-1 text-muted transition hover:bg-fill-hover hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-2.5 text-[13.5px] text-ink-2">{ambiguousPrompt.question}</p>
            <div className="mt-3.5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = ambiguousPrompt;
                  setAmbiguousPrompt(null);
                  selectLayerTarget(p.nodeId, p.directionId, p.targetLayer);
                  const hasConcreteEdit =
                    Boolean(requestedColor(p.phrase)) || Boolean(extractFirstQuotedText(p.phrase));
                  const nextLayer = useCanvasStore.getState().selectedLayer;
                  if (hasConcreteEdit && nextLayer) {
                    const res = applyLayerCommand(
                      nextLayer.nodeId,
                      nextLayer.directionId,
                      nextLayer.layer,
                      nextLayer.fingerprint,
                      p.phrase,
                    );
                    if (res.ok) clearSubmitted();
                  } else {
                    inputRef.current?.focus();
                  }
                }}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#00a2c7]/20 text-[13px] font-medium text-[#23afd0] transition hover:bg-[#00a2c7]/30"
              >
                <MousePointerClick className="h-3.5 w-3.5" />
                {ambiguousPrompt.layerButtonLabel}
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = ambiguousPrompt;
                  setAmbiguousPrompt(null);
                  applyDirectionColorCommand(p.nodeId, p.directionId, p.phrase);
                  clearSubmitted();
                }}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-line bg-surface-2 text-[13px] font-medium text-ink transition hover:border-line-strong"
              >
                <Palette className="h-3.5 w-3.5 text-ink-2" />
                {ambiguousPrompt.wholeButtonLabel}
              </button>
            </div>
          </div>
        )}

        {/* 确认操作范围 */}
        {!isStaleLayer && !ambiguousPrompt && costConfirm && (
          <div
            role="dialog"
            aria-label="确认操作范围"
            className="altera-glass flex w-full items-center justify-between gap-4 rounded-[18px] border border-line-strong px-4 py-3.5 text-left shadow-2xl"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Sparkles className="h-4 w-4 shrink-0 text-[#c4adff]" />
                <span className="truncate">{costConfirm.title}</span>
              </div>
              <p className="mt-1 pl-6 text-[12.5px] text-ink-2">{costConfirm.description}</p>
            </div>
            <button
              type="button"
              onClick={() => setCostConfirm(null)}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-[9px] border border-line bg-surface-2 px-4 text-[13px] font-medium text-ink transition hover:border-line-strong"
            >
              取消
            </button>
          </div>
        )}

        {/* Task Prediction Pill when typing in global/asset mode */}
        {!costConfirm &&
          !ambiguousPrompt &&
          !isStaleLayer &&
          focused &&
          phrase.trim() &&
          (scope.kind === "none" || scope.kind === "asset") && (
            <span className="altera-floating-panel rounded-full border border-line px-3 py-1 text-xs text-ink-2">
              {taskLabels[predicted]}
              {predicted === "edit"
                ? " · 预览后另存"
                : predicted !== "poster"
                  ? " · 不叠加文字"
                  : ""}
            </span>
          )}

        {/* Contextual Quick-Action Chips */}
        <AnimatePresence>
          {showQuickChips && (
            <m.div
              key="quick-chips"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ type: "spring", stiffness: 480, damping: 32, mass: 0.65 }}
              className="flex flex-wrap items-center justify-center gap-1.5"
            >
              {presentation.chips.map((chip, idx) => (
                <m.button
                  key={chip.id}
                  type="button"
                  initial={{ opacity: 0, y: 6, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    type: "spring",
                    stiffness: 500,
                    damping: 30,
                    delay: idx * 0.03,
                  }}
                  whileHover={{ y: -2, scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleChipClick(chip.id)}
                  className="altera-floating-panel inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                >
                  <ChipIcon kind={chip.icon} />
                  <span>{chip.label}</span>
                </m.button>
              ))}
            </m.div>
          )}
        </AnimatePresence>

        {/* Lightweight Collapsible Chat History Drawer */}
        <AnimatePresence>
          {chatOpen && !costConfirm && !ambiguousPrompt && !isStaleLayer && (
            <m.div
              key="chat-drawer"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 460, damping: 32 }}
              className="w-full"
            >
              <ChatHistoryDrawer
                messages={chatMessages}
                running={running}
                onClose={() => setChatOpen(false)}
                onClear={clearChat}
                onFocusNode={(nodeId) => {
                  selectNode(nodeId);
                  setChatOpen(false);
                }}
              />
            </m.div>
          )}
        </AnimatePresence>

        {/* Main Prompt-Kit Style Composer (Hover Expand + Delayed Collapse) */}
        <form
          onSubmit={handleSubmit}
          className={`altera-glass flex w-full flex-col border shadow-2xl transition-[padding,border-radius,border-color,gap] duration-300 ease-out ${
            isExpanded
              ? "gap-2 rounded-[22px] px-3.5 py-2.5"
              : "gap-0 rounded-full px-3.5 py-2"
          } ${formBorderClass}`}
        >
          {/* Context Row: Scope Pill + Attached Image Thumbnails */}
          {((presentation.pillLabel && presentation.pillIcon) || attachedImages.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <AnimatePresence>
                {presentation.pillLabel && presentation.pillIcon && (
                  <m.span
                    key={presentation.pillLabel}
                    initial={{ opacity: 0, scale: 0.88, x: -4 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.88, x: -4 }}
                    transition={{ type: "spring", stiffness: 520, damping: 30, mass: 0.6 }}
                    className={`inline-flex h-7 max-w-[200px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ${
                      presentation.variant === "layer"
                        ? "border border-[#29525a] bg-[#172e30] text-[#b2f2ed]"
                        : "bg-[#242c2b] text-[#eeeeec]"
                    }`}
                  >
                    <ScopeIcon kind={presentation.pillIcon} />
                    <span className="truncate">{presentation.pillLabel}</span>
                    <button
                      type="button"
                      aria-label={`取消范围 · ${presentation.pillLabel}`}
                      onClick={() => {
                        clearSubmitted();
                        clearCommandScope();
                      }}
                      className="ml-0.5 rounded-full p-0.5 text-[#b5b3ad] transition hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </m.span>
                )}

                {attachedImages.map((img) => (
                  <m.span
                    key={img.id}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.88 }}
                    transition={{ type: "spring", stiffness: 520, damping: 30 }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-well/80 py-0.5 pl-1 pr-2 text-[11.5px] text-ink-2"
                  >
                    <img
                      src={img.previewUrl}
                      alt={img.file.name}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                    <span className="max-w-[110px] truncate">{img.file.name}</span>
                    <button
                      type="button"
                      aria-label={`移除图片 ${img.file.name}`}
                      onClick={() => removeAttachedImage(img.id)}
                      className="rounded-full p-0.5 text-muted transition hover:bg-fill-hover hover:text-ink"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </m.span>
                ))}
              </AnimatePresence>
            </div>
          )}

          {/* Auto-expanding Multi-line Textarea */}
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4.5 w-4.5 shrink-0 text-[#c4adff]" />
            <textarea
              ref={inputRef}
              rows={1}
              value={phrase}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
                  f.type.startsWith("image/"),
                );
                if (files.length > 0) {
                  e.preventDefault();
                  attachImageFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (costConfirm || ambiguousPrompt) {
                    e.preventDefault();
                    setCostConfirm(null);
                    setAmbiguousPrompt(null);
                  } else if (chatOpen) {
                    e.preventDefault();
                    setChatOpen(false);
                  }
                } else if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              onChange={(e) => {
                setPhrase(e.target.value);
                if (costConfirm) setCostConfirm(null);
                if (ambiguousPrompt) setAmbiguousPrompt(null);
              }}
              placeholder={presentation.placeholder}
              className="max-h-32 min-h-[24px] min-w-0 flex-1 resize-none bg-transparent py-0.5 text-[14px] leading-relaxed text-ink placeholder:text-[#969590] focus:outline-none"
            />
            {!isExpanded && !phrase && (
              <kbd className="altera-kbd shrink-0">⌘/</kbd>
            )}
          </div>

          {/* Composer Action Row (Smooth Grid Collapse/Expand) */}
          <div
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
              isExpanded
                ? "grid-rows-[1fr] opacity-100"
                : "pointer-events-none grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) attachImageFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="添加参考图片"
                title="添加或粘贴参考图片"
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">传图</span>
              </button>

              <button
                type="button"
                onClick={() => setChatOpen((v) => !v)}
                aria-label="展开或收起对话记录"
                title="对话记录"
                className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] transition ${
                  chatOpen
                    ? "bg-[#8b74ff]/20 text-[#c4b5fd]"
                    : "text-ink-2 hover:bg-fill-hover hover:text-ink"
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">对话</span>
                {chatMessages.length > 0 && (
                  <span className="rounded-full bg-white/10 px-1.5 text-[10px] tabular-nums">
                    {chatMessages.length}
                  </span>
                )}
              </button>

              {mode === "smart" && aiConfig.enabled && !costConfirm && (
                <select
                  aria-label="生成偏好"
                  disabled={running}
                  className="ml-0.5 h-7 max-w-20 rounded-full border border-line bg-well px-2 text-[11.5px] text-ink-2 transition hover:border-line-strong"
                  value={quality}
                  onChange={(e) => setService("smart", e.target.value as Quality)}
                >
                  {(Object.keys(qualityNames) as Quality[]).map((q) => (
                    <option key={q} value={q}>
                      {qualityNames[q]}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!phrase && attachedImages.length === 0 && !costConfirm && (
                <kbd className="altera-kbd hidden xl:inline-flex">⌘/</kbd>
              )}

              {costConfirm ? (
                <m.button
                  type="submit"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  aria-label="确认探索"
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                >
                  {costConfirm.confirmLabel}
                </m.button>
              ) : (
                <m.button
                  type="submit"
                  disabled={isStaleLayer || (!phrase.trim() && attachedImages.length === 0)}
                  whileHover={
                    isStaleLayer || (!phrase.trim() && attachedImages.length === 0)
                      ? undefined
                      : { scale: 1.06 }
                  }
                  whileTap={
                    isStaleLayer || (!phrase.trim() && attachedImages.length === 0)
                      ? undefined
                      : { scale: 0.92 }
                  }
                  aria-label="发送指令"
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors ${
                    isStaleLayer || (!phrase.trim() && attachedImages.length === 0)
                      ? "cursor-not-allowed bg-[#30302f] text-[#969590]"
                      : "bg-primary text-primary-foreground hover:opacity-90"
                  }`}
                >
                  <ArrowUp className="h-4 w-4" />
                </m.button>
              )}
            </div>
          </div>
          </div>
          </div>
        </form>
      </div>
    </>
  );
}

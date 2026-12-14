import {
  extractFirstQuotedText,
  getScopePresentation,
  requestedColor,
  type CommandChip,
} from "@core/commandBar.ts";
import { type TaskChoice } from "@core/imageTask.ts";
import { qualityNames, type Quality } from "@core/platform.ts";
import {
  ArrowUp,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2Off,
  Lock,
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
    choice, setChoice, phrase, setPhrase, focused,
    setFocused, costConfirm, setCostConfirm, ambiguousPrompt, setAmbiguousPrompt,
    inputRef, aiConfig, mode, running,
    selectLayerTarget, clearCommandScope, applyLayerCommand, applyDirectionColorCommand, scope,
    presentation, isStaleLayer, taskLabels, predicted, clearSubmitted,
    handleSubmit, handleChipClick, showModeSelect, showQuickChips, formBorderClass,
  } = useCommandDock();
  const quality = useCanvasStore((s) => s.quality);
  const setService = useCanvasStore((s) => s.setService);
  return (
    <>
      <CanvasControls onFit={onFit} />
      <div className="fixed bottom-2.5 left-1/2 z-20 flex w-[min(640px,calc(100vw-380px))] min-w-[340px] -translate-x-1/2 flex-col items-center gap-2">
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
        {showQuickChips && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {presentation.chips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleChipClick(chip.id)}
                className="altera-floating-panel inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                <ChipIcon kind={chip.icon} />
                <span>{chip.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Main Capsule Input Bar */}
        <form
          onSubmit={handleSubmit}
          className={`altera-glass flex w-full items-center gap-2 rounded-full border p-1.5 pl-3.5 transition ${formBorderClass}`}
        >
          <Sparkles className="h-5 w-5 shrink-0 text-[#c4adff]" />

          {presentation.pillLabel && presentation.pillIcon && (
            <span
              className={`inline-flex h-8 max-w-[190px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium ${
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
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          )}

          {mode === "smart" && aiConfig.enabled && !costConfirm && (
            <select
              aria-label="生成偏好"
              disabled={running}
              className="max-w-20 rounded-xl border border-line bg-well px-1.5 py-1 text-xs text-ink-2"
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

          {showModeSelect && (
            <select
              aria-label="任务模式"
              className="max-w-20 rounded-xl border border-line bg-well px-1.5 py-1 text-[11.5px] text-ink-2"
              value={choice}
              onChange={(e) => setChoice(e.target.value as TaskChoice)}
            >
              {Object.entries(taskLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}

          <input
            ref={inputRef}
            value={phrase}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (costConfirm || ambiguousPrompt) {
                  e.preventDefault();
                  setCostConfirm(null);
                  setAmbiguousPrompt(null);
                }
              }
            }}
            onChange={(e) => {
              setPhrase(e.target.value);
              if (costConfirm) setCostConfirm(null);
              if (ambiguousPrompt) setAmbiguousPrompt(null);
            }}
            placeholder={presentation.placeholder}
            className="min-w-0 flex-1 truncate bg-transparent pr-1 text-[14px] text-ink placeholder:text-[#969590] focus:outline-none"
          />

          {!phrase && !costConfirm && (
            <kbd className="altera-kbd hidden xl:inline-flex">⌘/</kbd>
          )}

          {costConfirm ? (
            <button
              type="submit"
              aria-label="确认探索"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-primary px-5 text-[13.5px] font-semibold text-primary-foreground transition hover:opacity-90"
            >
              {costConfirm.confirmLabel}
            </button>
          ) : (
            <button
              type="submit"
              disabled={isStaleLayer}
              aria-label="发送指令"
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${
                isStaleLayer
                  ? "cursor-not-allowed bg-[#30302f] text-[#969590]"
                  : "bg-primary text-primary-foreground hover:opacity-90"
              }`}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>
    </>
  );
}

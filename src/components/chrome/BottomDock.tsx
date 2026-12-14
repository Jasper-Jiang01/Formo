import { qualityNames, type Quality } from "@core/platform.ts";
import { useReactFlow } from "@xyflow/react";
import { ArrowUp, Minus, Moon, Plus, Sparkles, Sun } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { resolveTask, type TaskChoice } from "@core/imageTask.ts";
import { NODE_META } from "@core/graph.ts";
import type { CanvasNode } from "@core/types.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

interface BottomDockProps {
  onFit: () => void;
}

function JadeFlowerIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-3.5 w-3.5 text-jade">
      <circle cx="8" cy="4.2" r="2.2" fill="currentColor" />
      <circle cx="11.8" cy="8" r="2.2" fill="currentColor" opacity="0.82" />
      <circle cx="8" cy="11.8" r="2.2" fill="currentColor" />
      <circle cx="4.2" cy="8" r="2.2" fill="currentColor" opacity="0.82" />
    </svg>
  );
}

function CanvasMinimap({
  nodes,
  selectedIds,
  pan,
  scale,
  onFit,
}: {
  nodes: CanvasNode[];
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  onFit: () => void;
}) {
  const mapW = 164;
  const mapH = 92;
  const pad = 120;

  let minX = 0;
  let minY = 0;
  let maxX = 1200;
  let maxY = 800;

  if (nodes.length > 0) {
    minX = Math.min(...nodes.map((n) => n.x)) - pad;
    minY = Math.min(...nodes.map((n) => n.y)) - pad;
    maxX = Math.max(...nodes.map((n) => n.x + n.width)) + pad;
    maxY = Math.max(...nodes.map((n) => n.y + 240)) + pad;
  }

  const worldW = Math.max(400, maxX - minX);
  const worldH = Math.max(300, maxY - minY);
  const ratio = Math.min((mapW - 12) / worldW, (mapH - 12) / worldH);
  const offsetX = (mapW - worldW * ratio) / 2;
  const offsetY = (mapH - worldH * ratio) / 2;

  const toMapX = (wx: number) => offsetX + (wx - minX) * ratio;
  const toMapY = (wy: number) => offsetY + (wy - minY) * ratio;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
  const vh = typeof window !== "undefined" ? window.innerHeight : 900;
  const viewX = toMapX(-pan[0] / scale);
  const viewY = toMapY(-pan[1] / scale);
  const viewW = (vw / scale) * ratio;
  const viewH = (vh / scale) * ratio;

  const selectedSet = new Set(selectedIds);

  return (
    <Tooltip label="点击适应画布全景 (F)" side="top">
      <button
        type="button"
        onClick={onFit}
        aria-label="画布小地图，点击适应视野"
        className="altera-glass hidden h-[94px] w-[166px] overflow-hidden rounded-2xl border border-line p-0 transition hover:border-line-strong lg:block"
      >
        <svg viewBox={`0 0 ${mapW} ${mapH}`} className="h-full w-full">
          {nodes.map((n) => {
            const x = toMapX(n.x);
            const y = toMapY(n.y);
            const w = Math.max(8, n.width * ratio);
            const h = Math.max(6, (n.kind === "generate" || n.kind === "edit" ? 240 : 160) * ratio);
            const isSel = selectedSet.has(n.id);
            return (
              <rect
                key={n.id}
                x={x}
                y={y}
                width={w}
                height={h}
                rx={2.5}
                fill={isSel ? "rgba(35, 175, 208, 0.25)" : "rgba(250, 250, 242, 0.08)"}
                stroke={isSel ? "#23afd0" : "rgba(250, 250, 242, 0.22)"}
                strokeWidth={isSel ? 1.2 : 0.75}
              />
            );
          })}
          <rect
            x={viewX}
            y={viewY}
            width={Math.max(12, viewW)}
            height={Math.max(10, viewH)}
            rx={3}
            fill="rgba(250, 250, 242, 0.03)"
            stroke="rgba(250, 250, 242, 0.35)"
            strokeWidth={0.9}
          />
        </svg>
      </button>
    </Tooltip>
  );
}

export function BottomDock({ onFit }: BottomDockProps) {
  const { zoomIn, zoomOut } = useReactFlow();
  const [choice, setChoice] = useState<TaskChoice>("auto");
  const [phrase, setPhrase] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scale = useCanvasStore((s) => s.scale);
  const pan = useCanvasStore((s) => s.pan);
  const theme = useCanvasStore((s) => s.theme);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const mode = useCanvasStore((s) => s.serviceMode);
  const quality = useCanvasStore((s) => s.quality);
  const setService = useCanvasStore((s) => s.setService);
  const available = useCanvasStore((s) => s.service?.usage.available);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const nodes = useCanvasStore((s) => s.nodes);
  const running = nodes.some((n) => n.status === "running");
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const promptFocusTick = useCanvasStore((s) => s.promptFocusTick);
  const quickExploreFromPrompt = useCanvasStore((s) => s.quickExploreFromPrompt);
  const exportReviewBoard = useCanvasStore((s) => s.exportReviewBoard);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);

  useEffect(() => {
    if (promptFocusTick > 0) {
      inputRef.current?.focus();
    }
  }, [promptFocusTick]);

  const selectedNode =
    selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

  const singleImage = Boolean(selectedNode?.image || selectedNode?.artwork?.image);
  const taskLabels = {
    auto: "自动",
    edit: "精准修图",
    visual: "视觉生成",
    poster: "海报设计",
    style: "风格探索",
  };
  const predicted = phrase.trim() ? resolveTask(phrase, choice, singleImage) : choice;
  const placeholder =
    choice === "edit" || selectedNode?.kind === "asset" || selectedNode?.artwork?.mode === "visual"
      ? "如：把杯子改成红色，背景不变"
      : selectedNode?.kind === "edit"
        ? "局部微调，如：把按钮改成橙色 / 标题改成「夏日夜航」…"
        : selectedNode?.kind === "generate"
          ? "针对「探索」节点补充要求，重新发散 3 个方向…"
          : "输入你的想法，开启灵感探索…";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!phrase.trim()) return;
    const clearSubmitted = () => {
      setPhrase("");
      setChoice("auto");
    };
    quickExploreFromPrompt(phrase, choice, clearSubmitted);
    if (useCanvasStore.getState().imageEdit || useCanvasStore.getState().nodes !== nodes)
      clearSubmitted();
  };

  return (
    <>
      {/* FLORA-style Bottom-Left: Live Minimap + Theme Toggle + Status Pill */}
      <div className="fixed bottom-2.5 left-2.5 z-20 flex items-end gap-1.5">
        <CanvasMinimap
          nodes={nodes}
          selectedIds={selectedIds}
          pan={pan}
          scale={scale}
          onFit={onFit}
        />

        <Tooltip label={theme === "dark" ? "切换浅色模式" : "切换暗色模式"} side="top">
          <button
            onClick={toggleTheme}
            aria-label="切换主题"
            className="altera-glass grid h-9 w-9 place-items-center rounded-2xl border border-line text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </Tooltip>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="altera-floating-panel hidden h-9 items-center gap-2 rounded-2xl border border-line px-3 text-xs transition hover:border-line-strong sm:inline-flex"
        >
          <JadeFlowerIcon />
          <span className="font-medium text-ink-2 tabular-nums">{nodes.length} 节点</span>
          <span className="h-3 w-px bg-line" />
          <span className="font-medium text-jade">
            {aiConfig.enabled
              ? mode === "smart"
                ? "余 " + (available ?? 0) + " 点"
                : "开发者"
              : "本机处理"}
          </span>
        </button>
      </div>

      {/* Bottom Center: FLORA-styled Floating Prompt Pill + Quick Action Chips */}
      <div className="fixed bottom-2.5 left-1/2 z-20 flex w-[min(460px,42vw)] -translate-x-1/2 flex-col items-center gap-1.5">
        {focused && phrase.trim() && (
          <span className="altera-floating-panel rounded-full px-3 py-1.5 text-xs text-ink-2">
            {taskLabels[predicted]}
            {predicted === "edit" ? " · 预览后另存" : predicted !== "poster" ? " · 不叠加文字" : ""}
          </span>
        )}
        {focused && !phrase && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => quickExploreFromPrompt("换个比喻，拉开构图与阅读顺序差距")}
              className="altera-floating-panel rounded-full border border-line px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-accent-bright hover:text-ink"
            >
              ✦ 换个比喻再探索
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void exportReviewBoard()}
              className="altera-floating-panel rounded-full border border-line px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-accent-bright hover:text-ink"
            >
              ↗ 导出评审对比长图
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => saveCurrentAsTechnique()}
              className="altera-floating-panel rounded-full border border-line px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-accent-bright hover:text-ink"
            >
              ★ 存为技法卡
            </button>
          </div>
        )}
        <form
          onSubmit={handleSubmit}
          className="altera-glass flex w-full items-center gap-2 rounded-[20px] border border-line p-1.5 transition focus-within:border-accent-bright"
        >
          {mode === "smart" && aiConfig.enabled && (
            <select
              aria-label="生成偏好"
              disabled={running}
              className="max-w-20 rounded-xl border border-line bg-well px-1 py-1.5 text-xs text-ink-2"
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
          {mode === "smart" && aiConfig.enabled ? null : selectedNode ? (
            <span
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11.5px] font-medium"
              style={{
                background: `color-mix(in srgb, ${NODE_META[selectedNode.kind].color} 15%, transparent)`,
                color: NODE_META[selectedNode.kind].color,
              }}
            >
              <Sparkles className="h-3 w-3" />
              {NODE_META[selectedNode.kind].label}
            </span>
          ) : (
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl text-ink-2">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
          )}
          <select
            aria-label="任务模式"
            className="max-w-24 rounded-xl border border-line bg-well px-1 py-1.5 text-xs text-ink-2"
            value={choice}
            onChange={(e) => setChoice(e.target.value as TaskChoice)}
          >
            {Object.entries(taskLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <input
            ref={inputRef}
            value={phrase}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-muted focus:outline-none"
          />
          {!phrase && <kbd className="altera-kbd hidden xl:inline-flex">⌘/</kbd>}
          <button
            type="submit"
            aria-label="发送指令"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground transition hover:opacity-90"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Bottom Right: FLORA-style Compact Zoom Pill */}
      <div className="altera-glass fixed right-2.5 bottom-2.5 z-20 flex h-9 items-center gap-0.5 rounded-2xl border border-line px-1">
        <button
          onClick={() => void zoomOut({ duration: 180 })}
          aria-label="缩小"
          className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onFit}
          title="适应视野"
          className="h-7 rounded-xl px-2 text-xs font-medium tabular-nums text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={() => void zoomIn({ duration: 180 })}
          aria-label="放大"
          className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );
}

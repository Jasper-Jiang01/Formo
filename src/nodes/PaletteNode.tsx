import * as Popover from "@radix-ui/react-popover";
import {
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Lock,
  Minus,
  MoreHorizontal,
  Palette,
  Plus,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { lazy, memo, useState } from "react";
import {
  BUILTIN_PALETTES,
  generatePaletteBranches,
  isLightHex,
  suggestAddedColor,
  type PalettePreset,
} from "@core/paletteTools.ts";
import { dnaSources } from "@core/designDeconstruct.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { DeferredPanel } from "@/components/ui/DeferredPanel.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { loadModelClient } from "@/store/loadModelClient.ts";

const PaletteColorEditorPanel = lazy(() => import("./PalettePanels.tsx").then((m) => ({ default: m.PaletteColorEditorPanel })));
const PaletteLibraryPanel = lazy(() => import("./PalettePanels.tsx").then((m) => ({ default: m.PaletteLibraryPanel })));
const PaletteSwatchMenuPanel = lazy(() => import("./PalettePanels.tsx").then((m) => ({ default: m.PaletteSwatchMenuPanel })));

type PaletteSidePanel = "editor" | "menu" | "library" | null;

const SAVED_PALETTES_KEY = "altera.savedPalettes.v1";

function loadSavedPalettes(): PalettePreset[] {
  try {
    const raw = localStorage.getItem(SAVED_PALETTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PalettePreset[]) : [];
  } catch {
    return [];
  }
}

export const PaletteNode = memo(function PaletteNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updatePaletteColors = useCanvasStore((s) => s.updatePaletteColors);
  const shufflePaletteNode = useCanvasStore((s) => s.shufflePaletteNode);
  const branchPaletteDirections = useCanvasStore((s) => s.branchPaletteDirections);
  const applyPaletteToExplore = useCanvasStore((s) => s.applyPaletteToExplore);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const showToast = useCanvasStore((s) => s.showToast);

  const sample = useCanvasStore((s) => {
    const edge = s.edges.find((e) => e.to === node.id);
    const source = edge && s.nodes.find((n) => n.id === edge.from);
    if (!source || source.kind !== "style") return source;
    return dnaSources(node.id, s.nodes, s.edges).get("palette") ?? source;
  });
  const settings = sample?.imageSettings?.[0];
  const sampleColors = settings?.analyzedColors ?? sample?.colors ?? sample?.analyzedColors ??
    sample?.decomposition?.palette.colors ?? sample?.artwork?.colors;
  const colors = node.colors || [];
  const lockedColors = (node.lockedColors || []).map((c) => c.toUpperCase());
  const primaryHex = (node.lockColor || "").toUpperCase();

  const [activeIdx, setActiveIdx] = useState(0);
  const [sidePanel, setSidePanel] = useState<PaletteSidePanel>(null);
  const [aiMode, setAiMode] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSeed, setAiSeed] = useState(0);
  const [branchCount, setBranchCount] = useState(3);
  const [moreOpen, setMoreOpen] = useState(false);
  const [savedPresets, setSavedPresets] = useState<PalettePreset[]>(() => loadSavedPalettes());

  const safeIdx = colors.length > 0 ? Math.min(activeIdx, colors.length - 1) : 0;
  const activeHex = (colors[safeIdx] || "").toUpperCase();
  const isActivePrimary = Boolean(activeHex && primaryHex === activeHex);
  const isActiveLocked = Boolean(activeHex && lockedColors.includes(activeHex));

  const toggleLockForHex = (hex: string) => {
    const upper = hex.toUpperCase();
    const exists = lockedColors.includes(upper);
    const next = exists ? lockedColors.filter((c) => c !== upper) : [...lockedColors, upper];
    updatePaletteColors(
      node.id,
      { lockedColors: next },
      exists ? `已解锁 ${upper}` : `已锁定 ${upper}（换一组时保持不变）`,
    );
  };

  const setPrimaryForHex = (hex: string) => {
    const upper = hex.toUpperCase();
    updatePaletteColors(node.id, { lockColor: upper }, `已将 ${upper} 设为主色`);
  };

  const handleApplyAiRecolor = async () => {
    if (aiBusy) return;
    const nextSeed = aiSeed + 1;
    setAiSeed(nextSeed);
    const initial = useCanvasStore.getState();
    const ctrl = new AbortController();
    setAiBusy(true);
    try {
      if (!initial.service) await initial.refreshPlatform();
      if (initial.projectId !== useCanvasStore.getState().projectId) return;
      if (useCanvasStore.getState().aiConfig.platform) {
        const aiConfig = await initial.requestAi("plan", "AI 配色", ctrl.signal);
        if (!aiConfig) return;
        const client = await loadModelClient();
        const res = await client.generatePaletteWithAi(aiConfig, {
          prompt: aiPrompt, colors, lockedColors, lockColor: primaryHex || undefined,
        }, ctrl.signal);
        const state = useCanvasStore.getState();
        if (state.projectId !== initial.projectId) return;
        if (!res.data) return showToast(res.error || "平台配色失败，已保留原色板");
        updatePaletteColors(
          node.id,
          { colors: res.data.colors, lockColor: res.data.lockColor, lockedColors, name: res.data.name },
          "AI 已完成配色",
        );
        setAiMode(false);
        return;
      }
    } catch (error) {
      return showToast((error as Error).message);
    } finally {
      setAiBusy(false);
    }
    const [picked] = generatePaletteBranches(
      colors,
      lockedColors,
      primaryHex || undefined,
      aiPrompt,
      1,
      nextSeed,
    );
    if (picked) {
      updatePaletteColors(
        node.id,
        {
          colors: picked.colors,
          lockColor: picked.lockColor,
          lockedColors: picked.lockedColors,
          name: picked.name,
        },
        "平台暂不可用，已使用本机算法配色",
      );
    }
    setAiMode(false);
  };

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(hex);
    }
    showToast(`已复制色值 ${hex}`);
  };

  const handleAddColor = (insertAt?: number) => {
    if (colors.length >= 8) {
      showToast("最多支持 8 个色块");
      return;
    }
    const nextHex = suggestAddedColor(colors);
    const nextColors = [...colors];
    const targetIdx = insertAt !== undefined ? insertAt : nextColors.length;
    nextColors.splice(targetIdx, 0, nextHex);
    updatePaletteColors(
      node.id,
      {
        colors: nextColors,
        lockColor: primaryHex || nextHex,
        name: node.name || "自定义色板",
      },
      `已添加颜色 ${nextHex}`,
    );
    setActiveIdx(targetIdx);
    setSidePanel("editor");
  };

  const handleDeleteAt = (idx: number) => {
    if (colors.length <= 1) {
      showToast("至少保留一个颜色");
      return;
    }
    const removed = colors[idx]!.toUpperCase();
    const nextColors = colors.filter((_, i) => i !== idx);
    const nextLocked = lockedColors.filter((c) => c !== removed);
    const nextPrimary = primaryHex === removed ? nextColors[0] || "" : primaryHex;
    updatePaletteColors(
      node.id,
      { colors: nextColors, lockedColors: nextLocked, lockColor: nextPrimary },
      `已删除 ${removed}`,
    );
    setActiveIdx(Math.max(0, idx - 1));
    setSidePanel(null);
  };

  const handleApplyColorEdit = (nextHex: string, lockAfterEdit: boolean) => {
    const oldHex = colors[safeIdx]?.toUpperCase();
    const nextColors = colors.map((c, i) => (i === safeIdx ? nextHex : c));
    let nextLocked = lockedColors.map((c) => (c === oldHex ? nextHex : c));
    if (lockAfterEdit && !nextLocked.includes(nextHex)) {
      nextLocked = [...nextLocked, nextHex];
    }
    const nextPrimary = primaryHex === oldHex ? nextHex : primaryHex;
    updatePaletteColors(
      node.id,
      { colors: nextColors, lockedColors: nextLocked, lockColor: nextPrimary },
      `已更新色块为 ${nextHex}`,
    );
    setSidePanel(null);
  };

  const handleSaveToFavorites = () => {
    if (!colors.length) return;
    const nextPreset: PalettePreset = {
      id: `saved-${Date.now()}`,
      name: node.name || "收藏色板",
      colors: [...colors],
      lockColor: primaryHex || colors[0]!,
    };
    const next = [nextPreset, ...savedPresets].slice(0, 12);
    setSavedPresets(next);
    try {
      localStorage.setItem(SAVED_PALETTES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    showToast(`已收藏色板「${nextPreset.name}」`);
  };

  const handleSelectPreset = (preset: PalettePreset) => {
    updatePaletteColors(
      node.id,
      {
        name: preset.name,
        colors: [...preset.colors],
        lockColor: preset.lockColor,
        lockedColors: [],
      },
      `已应用色板「${preset.name}」`,
    );
    setActiveIdx(Math.max(0, preset.colors.indexOf(preset.lockColor)));
    setSidePanel(null);
    setAiMode(false);
  };

  const customToolbar = (
    <div className="nodrag nopan flex h-[40px] items-center gap-0.5 whitespace-nowrap rounded-full border border-node-border bg-node-bg/95 px-2 text-[12px] font-normal text-node-ink shadow-[0_12px_28px_-6px_rgba(0,0,0,0.55)] backdrop-blur-xl">
      <button
        type="button"
        onClick={() => setSidePanel((p) => (p === "library" ? null : "library"))}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
          sidePanel === "library"
            ? "bg-white/12 font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <Palette className="h-3.5 w-3.5" />
        色板库
      </button>

      <button
        type="button"
        disabled={colors.length === 0}
        onClick={() => shufflePaletteNode(node.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink disabled:opacity-40"
      >
        <Shuffle className="h-3.5 w-3.5" />
        换一组
      </button>

      <button
        type="button"
        disabled={colors.length === 0}
        onClick={() => {
          setSidePanel(null);
          setAiMode((v) => !v);
        }}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition disabled:opacity-40 ${
          aiMode
            ? "bg-white/12 font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
        AI 配色
      </button>

      <span className="mx-1 h-3.5 w-px bg-white/15" />

      <button
        type="button"
        onClick={() => handleAddColor()}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Plus className="h-3.5 w-3.5" />
        加色
      </button>

      <button
        type="button"
        disabled={colors.length <= 1}
        onClick={() => handleDeleteAt(safeIdx)}
        title="移除当前选中的色块"
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-2 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
      >
        <Minus className="h-3.5 w-3.5" />
        删色
      </button>

      <span className="mx-1 h-3.5 w-px bg-white/15" />

      <button
        type="button"
        title="收藏色板"
        aria-label="收藏色板"
        onClick={handleSaveToFavorites}
        className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Bookmark className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={8}
            align="end"
            className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
          >
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                duplicateNode(node.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <Copy className="h-3.5 w-3.5 text-muted" />
              复制节点
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                if (!selected) useCanvasStore.getState().selectNode(node.id);
                deleteSelected();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 transition hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除节点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );

  return (
    <div className="relative">
      <NodeFrame
        node={node}
        selected={Boolean(selected)}
        customToolbar={customToolbar}
        disableEditDialog
        onQuickExtend={() => applyPaletteToExplore(node.id)}
        quickExtendTitle="将此配色应用到探索"
      >
        {sample && (
          <div className="nodrag nopan flex items-center justify-between gap-2 px-4 pt-2 text-xs text-muted">
            <span className="truncate">取色来源 · {settings?.name || sample.name || "#" + sample.id}</span>
            <button type="button" className="shrink-0 text-accent-bright disabled:text-muted"
              disabled={sample.disabled || sample.stale || !sampleColors?.length}
              onClick={() => {
                if (!sampleColors?.length) return;
                const lock = settings?.analyzedLock ?? sample.lockColor ?? sample.analyzedLock ?? sample.artwork?.accent;
                updatePaletteColors(node.id, { colors: [...sampleColors], lockedColors: [],
                  lockColor: lock && sampleColors.includes(lock) ? lock : sampleColors[0] }, "已从连线取色");
                setActiveIdx(0);
              }}>
              {sample.disabled || sample.stale || !sampleColors?.length ? "等待来源就绪" : "从连线取色"}
            </button>
          </div>
        )}
        {/* STATE 04.04.00: Empty Palette */}
        {colors.length === 0 ? (
          <div className="px-3 pb-3">
            <div className="flex h-[176px] flex-col items-center justify-center rounded-[18px] border border-dashed border-node-border bg-node-dock/80 px-4 text-center">
              <Palette className="mb-2.5 h-6 w-6 text-node-accent" />
              <div className="text-[14px] font-medium text-node-ink">从一个颜色开始</div>
              <div className="mt-1 text-[11.5px] text-node-ink-2">
                手动添加颜色，或使用现成的色板
              </div>
              <div className="nodrag nopan mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddColor()}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[12px] bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground transition hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加颜色
                </button>
                <button
                  type="button"
                  onClick={() => setSidePanel("library")}
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[12px] bg-node-btn px-3 text-[12px] text-node-ink transition hover:bg-node-btn-hover"
                >
                  <Palette className="h-3.5 w-3.5" />
                  选择内置色板
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="px-3 pb-3.5 pt-1">
            {/* Connected Swatch Strip: 墨岩 pill-rounded color bar inset inside card */}
            <div
              className={`nodrag nopan flex overflow-hidden rounded-[18px] ${
                selected || aiMode || sidePanel
                  ? `border border-node-border/70 ${aiMode ? "h-[68px]" : "h-[82px]"}`
                  : "h-[48px]"
              }`}
            >
              {colors.map((rawHex, idx) => {
                const hex = rawHex.toUpperCase();
                const isPrimary = primaryHex === hex;
                const isLocked = lockedColors.includes(hex);
                const isActive = Boolean(selected || sidePanel) && idx === safeIdx && !aiMode;
                const light = isLightHex(hex);
                const fgClass = light ? "text-[#191918]" : "text-white";
                return (
                  <button
                    key={`${hex}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      if (sidePanel === "menu") setSidePanel("menu");
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveIdx(idx);
                      setSidePanel("menu");
                    }}
                    style={{ background: hex }}
                    className={`group/swatch relative flex flex-1 flex-col items-center justify-center px-1 py-2 transition-[flex-grow,box-shadow,filter] duration-300 ease-[var(--ease-ui)] hover:flex-[1.32] active:!scale-100 ${fgClass} ${
                      isActive ? "ring-2 ring-inset ring-white/90" : ""
                    }`}
                  >
                    {isLocked && <Lock className="h-4 w-4 opacity-90" />}
                    {!isLocked && isPrimary && (
                      <Star className="h-3.5 w-3.5 opacity-85" />
                    )}

                    {!aiMode && (
                      <span
                        className={`absolute bottom-1.5 font-mono text-[10px] font-medium transition-opacity ${
                          selected || sidePanel
                            ? "opacity-90"
                            : "opacity-0 group-hover/swatch:opacity-95"
                        }`}
                      >
                        {hex}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* STATE 04.04.10: Inline AI Palette Branching Composer */}
            {aiMode ? (
              <div className="nodrag nopan mt-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                  <Sparkles className="h-3.5 w-3.5 text-accent-bright" />
                  AI 配色
                </div>
                <textarea
                  rows={3}
                  value={aiPrompt}
                  disabled={aiBusy}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleApplyAiRecolor();
                    }
                  }}
                  placeholder="保留品牌紫，其他尝试别的颜色。（⌘Enter 查看报价）"
                  className="w-full resize-none rounded-xl border border-line bg-well p-2.5 text-[12.5px] leading-relaxed text-ink placeholder:text-muted/75 focus:border-accent-bright focus:outline-none disabled:opacity-55"
                />
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5 text-accent-bright">
                    <Lock className="h-3 w-3" />
                    保留 {lockedColors[0] || primaryHex || colors[0]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBranchCount((c) => (c >= 3 ? 1 : c + 1))}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                  >
                    <span>{branchCount} 个方向</span>
                    <ChevronDown className="h-3 w-3 text-muted" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => setAiMode(false)}
                    className="rounded-lg px-2 py-1.5 text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                  >
                    取消
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => {
                        branchPaletteDirections(node.id, aiPrompt, branchCount);
                        setAiMode(false);
                      }}
                      className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-xl border border-line bg-surface-2 px-3 text-[12px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-45"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      本机分支
                    </button>
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void handleApplyAiRecolor()}
                      className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-xl bg-primary px-3.5 text-[12px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
                    >
                      {aiBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      {aiBusy ? "配色中…" : "确认换色"}
                    </button>
                  </div>
                </div>
              </div>
            ) : selected || sidePanel ? (
              /* STATE 04.04.02: Active Swatch Action Bar (Selected state only) */
              <>
                <div className="nodrag nopan mt-3 flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSidePanel((p) => (p === "editor" ? null : "editor"))}
                      title="点击编辑当前颜色"
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-node-chip px-2.5 font-mono text-[11.5px] text-node-ink transition hover:bg-node-chip-hover"
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/25"
                        style={{ background: activeHex }}
                      />
                      {activeHex}
                    </button>

                    <button
                      type="button"
                      onClick={() => setPrimaryForHex(activeHex)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] font-medium transition ${
                        isActivePrimary
                          ? "border-node-selected/60 bg-node-chip text-node-accent"
                          : "border-transparent text-node-ink-2 hover:bg-node-chip hover:text-node-ink"
                      }`}
                    >
                      <Star className="h-3 w-3 shrink-0" />
                      {isActivePrimary ? "主色" : "设主色"}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleLockForHex(activeHex)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] transition ${
                        isActiveLocked
                          ? "border-node-selected/60 bg-node-chip text-node-accent"
                          : "border-transparent text-node-ink-2 hover:bg-node-chip hover:text-node-ink"
                      }`}
                    >
                      <Lock className="h-3 w-3 shrink-0" />
                      锁定
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyHex(activeHex)}
                      title="复制色值"
                      aria-label="复制色值"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-node-ink-2 transition hover:bg-node-chip hover:text-node-ink"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}
      </NodeFrame>

      {/* Right-Hand Floating Side Panels */}
      {sidePanel && (
        <DeferredPanel key={sidePanel} onClose={() => setSidePanel(null)}>
          {sidePanel === "editor" && activeHex && (
            <PaletteColorEditorPanel
              initialHex={activeHex}
              onApply={handleApplyColorEdit}
              onClose={() => setSidePanel(null)}
            />
          )}

          {sidePanel === "menu" && activeHex && (
            <PaletteSwatchMenuPanel
              hex={activeHex}
              isPrimary={isActivePrimary}
              isLocked={isActiveLocked}
              canAdd={colors.length < 8}
              canDelete={colors.length > 1}
              onSetPrimary={() => {
                setPrimaryForHex(activeHex);
                setSidePanel(null);
              }}
              onEdit={() => setSidePanel("editor")}
              onToggleLock={() => {
                toggleLockForHex(activeHex);
                setSidePanel(null);
              }}
              onCopy={() => {
                handleCopyHex(activeHex);
                setSidePanel(null);
              }}
              onInsertRight={() => handleAddColor(safeIdx + 1)}
              onDelete={() => handleDeleteAt(safeIdx)}
              onClose={() => setSidePanel(null)}
            />
          )}

          {sidePanel === "library" && (
            <PaletteLibraryPanel
              savedPresets={savedPresets}
              onSelectPreset={handleSelectPreset}
              onClose={() => setSidePanel(null)}
            />
          )}
        </DeferredPanel>
      )}
    </div>
  );
});

export { BUILTIN_PALETTES };

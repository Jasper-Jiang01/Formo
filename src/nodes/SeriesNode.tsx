import { Check, Download, Layers, Lock, RefreshCw, Unlock } from "lucide-react";
import { memo, useMemo, useState } from "react";
import {
  SERIES_LAYOUT_PRIORITIES,
  SERIES_PALETTE_THEMES,
  syncSeriesFromUpstream,
  syncSeriesItems,
  toggleSeriesItemLock,
  toggleSeriesItemPaletteLock,
  type SeriesFormatId,
  type SeriesItem,
  type SeriesLayoutPriority,
} from "@core/seriesEngine.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { trackEvent } from "@core/telemetry.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

function SeriesArtCard({
  item,
  svg,
  heightClass,
  onToggleLock,
  onExport,
}: {
  item: SeriesItem;
  svg: string;
  heightClass: string;
  onToggleLock: (id: SeriesFormatId) => void;
  onExport: (item: SeriesItem, fmt: "png" | "svg") => void;
}) {
  return (
    <div
      className={`group/tile relative flex flex-col overflow-hidden rounded-xl border transition ${
        item.locked
          ? "border-amber-500/55 bg-amber-500/[0.06]"
          : item.lockedPalette
            ? "border-sky-400/45 bg-well/75"
            : "border-line bg-well/70 hover:border-line-strong"
      }`}
    >
      {/* Artwork Stage */}
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden bg-canvas/70 p-2 ${heightClass}`}
      >
        <div
          className="flex h-full w-full items-center justify-center [&_svg]:max-h-full [&_svg]:max-w-full [&_svg]:rounded-[4px] [&_svg]:shadow-[0_4px_16px_rgba(0,0,0,0.35)]"
          dangerouslySetInnerHTML={{ __html: svg }}
        />

        {/* Top-left format pill */}
        <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md">
          {item.label} · {item.ratio}
        </span>

        {/* Top-right lock / status controls */}
        <div className="nodrag nopan absolute top-2 right-2 flex items-center gap-1">
          {item.lockedPalette && !item.locked && (
            <span className="rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-sky-200 backdrop-blur-md">
              锁配色
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLock(item.id);
            }}
            title={item.locked ? "整张已锁定（点击解锁）" : "锁定整张物料"}
            className={`inline-flex h-5 items-center gap-0.5 rounded-md px-1.5 text-[9.5px] font-medium backdrop-blur-md transition ${
              item.locked
                ? "bg-amber-500/25 text-amber-200"
                : "bg-black/60 text-white/75 opacity-0 group-hover/tile:opacity-100 hover:text-white"
            }`}
          >
            {item.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
            {item.locked ? "已锁" : "锁定"}
          </button>
        </div>

        {/* Bottom-right quick export on hover */}
        <div className="nodrag nopan absolute right-2 bottom-2 flex items-center gap-1 opacity-0 transition group-hover/tile:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExport(item, "png");
            }}
            className="rounded-md border border-white/15 bg-black/70 px-1.5 py-0.5 text-[9.5px] font-medium text-white/90 backdrop-blur-md hover:bg-black/85"
          >
            PNG
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExport(item, "svg");
            }}
            className="rounded-md border border-white/15 bg-black/70 px-1.5 py-0.5 text-[9.5px] font-medium text-white/90 backdrop-blur-md hover:bg-black/85"
          >
            SVG
          </button>
        </div>
      </div>
    </div>
  );
}

export const SeriesNode = memo(function SeriesNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);

  // Strict WYSIWYG: only read directly connected upstream mix/edit/generate node
  const upstreamArtwork = useMemo(() => {
    const incoming = edges.filter((e) => e.to === node.id).map((e) => e.from);
    for (const fromId of incoming.slice().reverse()) {
      const src = nodes.find((n) => n.id === fromId && !n.disabled);
      if (!src) continue;
      if (src.artwork) return src.artwork;
      const dirArt = src.directions?.[src.keepIdx ?? 0]?.artwork;
      if (dirArt) return dirArt;
    }
    return undefined;
  }, [edges, node.id, nodes]);

  const items: SeriesItem[] = useMemo(() => {
    if (node.seriesItems?.length) return node.seriesItems;
    if (upstreamArtwork) return syncSeriesFromUpstream(undefined, upstreamArtwork);
    return [];
  }, [node.seriesItems, upstreamArtwork]);

  const [exporting, setExporting] = useState(false);
  const [showStory, setShowStory] = useState(true);
  const [layoutPriority, setLayoutPriority] = useState<SeriesLayoutPriority>("title");

  const svgs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      map[item.id] = renderArtworkSvg(item.artwork, null, `node-${node.id}-${item.id}`);
    }
    return map;
  }, [items, node.id]);

  const posterItem = items.find((i) => i.id === "poster");
  const squareItem = items.find((i) => i.id === "square");
  const bannerItem = items.find((i) => i.id === "banner");
  const storyItem = items.find((i) => i.id === "story");

  const lead = items.find((i) => !i.locked) ?? items[0];
  const lockedCount = items.filter((i) => i.locked || i.lockedPalette).length;
  const visibleCount = showStory ? items.length : Math.min(3, items.length);

  // Determine active palette theme pill
  const activeThemeId = useMemo(() => {
    const bg = (lead?.artwork.bg || "").toLowerCase();
    const matched = SERIES_PALETTE_THEMES.find((t) => t.bg.toLowerCase() === bg);
    if (matched) return matched.id;
    if (upstreamArtwork && upstreamArtwork.bg.toLowerCase() === bg) return "origin";
    return null;
  }, [lead?.artwork.bg, upstreamArtwork]);

  const commitItems = (next: SeriesItem[], toastMsg?: string) => {
    updateNode(node.id, { seriesItems: next, status: "ready" }, toastMsg);
  };

  const handleSyncFromUpstream = () => {
    if (!upstreamArtwork) {
      showToast("请先从左侧「混搭 / 编辑 / 探索」节点拖线连入");
      return;
    }
    const next = syncSeriesFromUpstream(items, upstreamArtwork);
    commitItems(
      next,
      lockedCount > 0
        ? `已同步上游改动至未锁定物料（保留 ${lockedCount} 项锁定）`
        : "已按上游最新稿同步全部联动物料",
    );
  };

  const handleApplyTheme = (theme: {
    id: string;
    label: string;
    bg: string;
    fg: string;
    accent: string;
    colors: string[];
  }) => {
    const next = syncSeriesItems(items, {
      palette: {
        bg: theme.bg,
        fg: theme.fg,
        accent: theme.accent,
        colors: theme.colors,
      },
    });
    const paletteLockedCount = items.filter((i) => i.locked || i.lockedPalette).length;
    commitItems(
      next,
      paletteLockedCount > 0
        ? `已切换「${theme.label}」配色（已保留 ${paletteLockedCount} 份锁定物料原色）`
        : undefined,
    );
  };

  const handleApplyLayoutPriority = (priority: SeriesLayoutPriority) => {
    setLayoutPriority(priority);
    commitItems(syncSeriesItems(items, { layoutPriority: priority }));
  };

  const handleToggleLock = (id: SeriesFormatId) => {
    commitItems(toggleSeriesItemLock(items, id));
  };

  const handleToggleBannerPaletteLock = () => {
    const next = toggleSeriesItemPaletteLock(items, "banner");
    const locked = next.find((i) => i.id === "banner")?.lockedPalette;
    commitItems(
      next,
      locked ? "已锁定横幅配色（切换整体配色时横幅保持原色）" : "已解锁横幅配色",
    );
  };

  const handleBatchExport = async () => {
    const targets = showStory ? items : items.filter((i) => i.id !== "story");
    if (!targets.length || exporting) return;
    setExporting(true);
    trackEvent("export_click", { meta: { format: "png_batch", mode: "canvas_series", count: targets.length } });
    try {
      for (const item of targets) {
        const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
        await exportArtworkAsPng(item.artwork, baseName, 2);
      }
      showToast(`已导出整套 ${targets.length} 份系列物料（PNG 2x）`);
    } catch {
      showToast("批量导出未完成，请重试");
    } finally {
      setExporting(false);
    }
  };

  const handleExportOne = async (item: SeriesItem, format: "png" | "svg") => {
    trackEvent("export_click", { meta: { format, mode: "canvas_series", ratio: item.ratio } });
    const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
    try {
      if (format === "png") {
        await exportArtworkAsPng(item.artwork, baseName, 2);
      } else {
        exportArtworkAsSvg(item.artwork, baseName);
      }
      showToast(`已导出「${item.label}（${item.ratio}）」`);
    } catch {
      showToast("导出失败，请重试");
    }
  };

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={handleSyncFromUpstream}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        同步上游
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        disabled={exporting || !items.length}
        onClick={() => void handleBatchExport()}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08] disabled:opacity-45"
      >
        <Download className="h-3.5 w-3.5" />
        {exporting ? "导出中…" : `批量导出 (${visibleCount})`}
      </button>
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={
        items.length
          ? `${visibleCount} 份联动物料${lockedCount ? ` · 已锁 ${lockedCount} 项` : ""}`
          : "等待连入定稿"
      }
      toolbarActions={toolbarActions}
      disableEditDialog
    >
      <div className="space-y-3 p-3.5">
        {!items.length ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-well/60 px-4 py-10 text-center">
            <Layers className="h-5 w-5 text-muted" />
            <p className="text-xs text-ink-2">
              从左侧「混搭 / 编辑 / 探索」拖线连入，一键延展主海报、方形封面与活动横幅
            </p>
            <p className="text-[11px] text-muted">
              换一套配色或切版式优先级，全套物料同步更新，支持单独锁定某张配色
            </p>
          </div>
        ) : (
          <>
            {/* Top Shared Control Bar: Palette Themes + Layout Priority */}
            <div className="nodrag nopan flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-well/70 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {upstreamArtwork && (
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyTheme({
                        id: "origin",
                        label: "原稿",
                        bg: upstreamArtwork.bg,
                        fg: upstreamArtwork.fg,
                        accent: upstreamArtwork.accent,
                        colors: upstreamArtwork.colors,
                      })
                    }
                    className={`inline-flex h-6 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition ${
                      activeThemeId === "origin"
                        ? "border-ink/60 bg-surface text-ink"
                        : "border-line bg-surface/60 text-ink-2 hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full border border-white/20"
                      style={{ backgroundColor: upstreamArtwork.accent || upstreamArtwork.bg }}
                    />
                    原稿
                  </button>
                )}
                {SERIES_PALETTE_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => handleApplyTheme(theme)}
                    className={`inline-flex h-6 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition ${
                      activeThemeId === theme.id
                        ? "border-ink/60 bg-surface text-ink"
                        : "border-line bg-surface/60 text-ink-2 hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: theme.dot }}
                    />
                    {theme.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] text-muted">版式</span>
                <select
                  value={layoutPriority}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    handleApplyLayoutPriority(e.target.value as SeriesLayoutPriority)
                  }
                  className="h-6 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink focus:border-line-strong focus:outline-none"
                >
                  {SERIES_LAYOUT_PRIORITIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Bento Multi-Format Showcase: Left Poster (3:4) + Right Square (1:1) & Banner (16:9) */}
            <div className="grid grid-cols-12 gap-2.5">
              {posterItem && (
                <div className="col-span-6">
                  <SeriesArtCard
                    item={posterItem}
                    svg={svgs[posterItem.id] || ""}
                    heightClass="h-[348px]"
                    onToggleLock={handleToggleLock}
                    onExport={(it, fmt) => void handleExportOne(it, fmt)}
                  />
                </div>
              )}

              <div className="col-span-6 flex flex-col gap-2.5">
                {squareItem && (
                  <SeriesArtCard
                    item={squareItem}
                    svg={svgs[squareItem.id] || ""}
                    heightClass="h-[196px]"
                    onToggleLock={handleToggleLock}
                    onExport={(it, fmt) => void handleExportOne(it, fmt)}
                  />
                )}
                {bannerItem && (
                  <SeriesArtCard
                    item={bannerItem}
                    svg={svgs[bannerItem.id] || ""}
                    heightClass="h-[142px]"
                    onToggleLock={handleToggleLock}
                    onExport={(it, fmt) => void handleExportOne(it, fmt)}
                  />
                )}
              </div>
            </div>

            {/* Optional 4th format: 9:16 Story */}
            {showStory && storyItem && (
              <SeriesArtCard
                item={storyItem}
                svg={svgs[storyItem.id] || ""}
                heightClass="h-[220px]"
                onToggleLock={handleToggleLock}
                onExport={(it, fmt) => void handleExportOne(it, fmt)}
              />
            )}

            {/* Footer Bar: Format Legend + Banner Palette Lock */}
            <div className="nodrag nopan flex items-center justify-between border-t border-line/70 pt-2 text-[11px] text-muted">
              <div className="flex items-center gap-2">
                <span>主海报 / 方形封面 / 活动横幅{showStory && storyItem ? " / 竖版快拍" : ""}</span>
                {storyItem && (
                  <button
                    type="button"
                    onClick={() => setShowStory((v) => !v)}
                    className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    {showStory ? "收起快拍" : "+ 展开快拍 9:16"}
                  </button>
                )}
              </div>

              {bannerItem && (
                <button
                  type="button"
                  onClick={handleToggleBannerPaletteLock}
                  className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] transition ${
                    bannerItem.lockedPalette
                      ? "text-sky-300"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  <span
                    className={`grid h-3.5 w-3.5 place-items-center rounded-[4px] border transition ${
                      bannerItem.lockedPalette
                        ? "border-sky-400 bg-sky-500/25 text-sky-200"
                        : "border-line-strong bg-surface"
                    }`}
                  >
                    {bannerItem.lockedPalette && <Check className="h-2.5 w-2.5" />}
                  </span>
                  锁定横幅配色
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

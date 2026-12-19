import { Download, Layers, Lock, RefreshCw, Unlock } from "lucide-react";
import { memo, useMemo, useState } from "react";
import {
  SERIES_LAYOUT_PRIORITIES,
  SERIES_PALETTE_THEMES,
  syncSeriesFromUpstream,
  seriesSource,
  syncSeriesItems,
  toggleSeriesItemLock,
  toggleSeriesItemPaletteLock,
  type SeriesFormatId,
  type SeriesItem,
  type SeriesLayoutPriority,
} from "@core/seriesEngine.ts";
import { checkExportLockedFacts } from "@core/briefFacts.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";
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
                : "bg-black/60 text-white/90 hover:text-white"
            }`}
          >
            {item.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
            {item.locked ? "已锁" : "锁定"}
          </button>
        </div>

        {/* Bottom-right quick export on hover */}
        <div className="nodrag nopan absolute right-2 bottom-2 flex items-center gap-1 transition">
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

  const origin = seriesSource(node, nodes, edges);
  const upstreamArtwork = origin?.artwork;
  const items = node.seriesItems ?? [];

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
  const visibleItems = showStory ? items : items.filter((i) => i.id !== "story");
  const lockedCount = visibleItems.filter((i) => i.locked || i.lockedPalette).length;
  const visibleCount = visibleItems.length;

  // Determine active palette theme pill
  const activeThemeId = useMemo(() => {
    const bg = (lead?.artwork.bg || "").toLowerCase();
    const matched = SERIES_PALETTE_THEMES.find((t) => t.bg.toLowerCase() === bg);
    if (matched) return matched.id;
    if (upstreamArtwork && upstreamArtwork.bg.toLowerCase() === bg) return "origin";
    return null;
  }, [lead?.artwork.bg, upstreamArtwork]);

  const commitItems = (next: SeriesItem[], toastMsg?: string) => {
    updateNode(node.id, { seriesItems: next, status: node.stale ? "stale" : "ready" }, toastMsg);
  };

  const handleSyncFromUpstream = () => {
    if (!upstreamArtwork) {
      showToast("请先从左侧「混搭 / 编辑 / 探索」节点拖线连入");
      return;
    }
    const next = syncSeriesFromUpstream(items, upstreamArtwork, {
      mode: upstreamArtwork.mode === "visual" ? "visual" : "poster",
    });
    setLayoutPriority("title");
    updateNode(
      node.id, { seriesItems: next, stale: false, status: "ready" },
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
    commitItems(next, locked ? "已锁定横幅配色（切换整体配色时横幅保持原色）" : "已解锁横幅配色");
  };

  const confirmDelivery = async (targets: SeriesItem[]) => {
    if (!origin) return true;
    const source = origin.src;
    const inputs = collectUpstreamNodes(nodes, edges, source.id);
    const missing = targets.flatMap((item) =>
      checkExportLockedFacts({ ...source, artwork: item.artwork }, inputs).missing.map(
        (fact) => item.label + " · " + fact.label + " 应保留「" + fact.expected + "」",
      ),
    );
    if (missing.length) {
      const { confirmAction } = await import("@/components/ui/ConfirmDialog.tsx");
      const confirmed = await confirmAction({
        title: "导出前核对延展文案", description: missing.join("\n"),
        confirmLabel: "仍要导出", cancelLabel: "去修改",
      });
      if (!confirmed) return false;
    }
    const latest = useCanvasStore.getState().nodes.find((n) => n.id === node.id);
    return !!latest && !latest.stale && latest.seriesItems === node.seriesItems;
  };

  const handleBatchExport = async () => {
    if (node.stale) return showToast("延展稿待更新，请先同步上游");
    const targets = visibleItems;
    if (!targets.length || exporting || !(await confirmDelivery(targets))) return;
    setExporting(true);
    trackEvent("export_click", {
      meta: { format: "png_batch", mode: "canvas_series", count: targets.length },
    });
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
    if (node.stale) return showToast("延展稿待更新，请先同步上游");
    if (!(await confirmDelivery([item]))) return;
    trackEvent("export_click", { meta: { format, mode: "canvas_series", ratio: item.ratio } });
    const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
    try {
      if (format === "png") {
        await exportArtworkAsPng(item.artwork, baseName, 2);
      } else {
        await exportArtworkAsSvg(item.artwork, baseName);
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
      subtitle={items.length ? `${visibleCount} 种尺寸` : "等待连入"}
      toolbarActions={toolbarActions}
      widthOverride={Math.max(node.width || 450, 450)}
      details={
        items.length
          ? () => (
              <>
                <div className="mb-5 flex flex-wrap items-center gap-3">
                  <span className="mr-auto">
                    {visibleCount} 种尺寸　·　已锁定 {lockedCount} 张
                  </span>
                  {storyItem && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={showStory}
                        onChange={(event) => setShowStory(event.target.checked)}
                      />
                      包含竖版快拍
                    </label>
                  )}
                  {bannerItem && (
                    <button
                      type="button"
                      className="rounded-lg border border-line px-3 py-2"
                      onClick={handleToggleBannerPaletteLock}
                    >
                      {bannerItem.lockedPalette ? "解锁横幅配色" : "锁定横幅配色"}
                    </button>
                  )}
                  {toolbarActions}
                </div>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {visibleItems.map((item) => (
                    <SeriesArtCard
                      key={item.id}
                      item={item}
                      svg={renderArtworkSvg(item.artwork, null, `expanded-${node.id}-${item.id}`)}
                      heightClass="h-72"
                      onToggleLock={handleToggleLock}
                      onExport={handleExportOne}
                    />
                  ))}
                </div>
              </>
            )
          : undefined
      }
      disableEditDialog
    >
      <div className="space-y-3 p-3.5">
        {!items.length ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-well/60 px-4 py-10 text-center">
            <Layers className="h-5 w-5 text-muted" />
            <p className="text-xs text-ink-2">
              从左侧「混搭 / 编辑 / 探索」拖线连入，一键延展 4 种尺寸物料
            </p>
          </div>
        ) : (
          <>
            {/* Top Shared Control Bar: Palette Themes + Layout Priority (Selected state only) */}
            {selected && (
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
            )}

            {/* Figma Bottom-Aligned 4-Format Row (209:13427): 3:4 | 1:1 | 16:9 | 9:16 */}
            <div className="nodrag nopan flex items-end justify-between gap-3 pt-1">
              {[
                { item: posterItem, boxClass: "w-[94px] h-[125px]" },
                { item: squareItem, boxClass: "w-[94px] h-[94px]" },
                { item: bannerItem, boxClass: "w-[115px] h-[65px]" },
                ...(showStory ? [{ item: storyItem, boxClass: "w-[79px] h-[140px]" }] : []),
              ]
                .filter((entry): entry is { item: SeriesItem; boxClass: string } =>
                  Boolean(entry.item),
                )
                .map(({ item, boxClass }) => (
                  <div key={item.id} className="group/st flex shrink-0 flex-col">
                    <div
                      onClick={() => void handleExportOne(item, "png")}
                      title={`${item.label} (${item.ratio}) · 点击导出 PNG`}
                      className={`relative cursor-pointer overflow-hidden rounded-[6px] bg-well transition ${boxClass} ${
                        item.locked
                          ? "ring-1 ring-amber-400/60"
                          : "hover:ring-1 hover:ring-white/30"
                      }`}
                    >
                      <div
                        className="flex h-full w-full items-center justify-center [&_svg]:h-full [&_svg]:w-full [&_svg]:object-cover"
                        dangerouslySetInnerHTML={{ __html: svgs[item.id] || "" }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="font-mono text-[12px] font-medium leading-[16px] text-ink-2">
                        {item.ratio}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleLock(item.id)}
                        title={item.locked ? "已锁定（点击解锁）" : "锁定此尺寸"}
                        className={`grid h-4 w-4 place-items-center rounded transition ${
                          item.locked
                            ? "text-ink opacity-100"
                            : "text-muted opacity-0 group-hover/st:opacity-100 hover:text-ink"
                        }`}
                      >
                        {item.locked ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
            </div>

            {/* Figma Delivery Footer Row (209:13452): [3 张联动 · 1 张锁定] ... [全部导出] */}
            <div className="nodrag nopan flex h-[40px] items-center justify-between gap-2 pt-1">
              <span className="text-[13px] text-ink-2">
                {Math.max(0, visibleCount - lockedCount)} 张联动 · {lockedCount} 张锁定
              </span>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleBatchExport()}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-[14px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {exporting ? "导出中…" : "全部导出"}
              </button>
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

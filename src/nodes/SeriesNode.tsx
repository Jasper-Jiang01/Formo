import { Download, Layers, Lock, RefreshCw, Unlock } from "lucide-react";
import { memo, useMemo, useState } from "react";
import {
  syncSeriesFromUpstream,
  syncSeriesItems,
  toggleSeriesItemLock,
  type SeriesFormatId,
  type SeriesItem,
} from "@core/seriesEngine.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { trackEvent } from "@core/telemetry.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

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

  const svgs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      map[item.id] = renderArtworkSvg(item.artwork, null, `node-${node.id}-${item.id}`);
    }
    return map;
  }, [items, node.id]);

  const lockedCount = items.filter((i) => i.locked).length;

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
        ? `已同步上游改动至未锁定尺寸（保留 ${lockedCount} 张已锁定物料）`
        : "已按上游最新稿同步全部 4 种尺寸",
    );
  };

  const handleToggleLock = (id: SeriesFormatId) => {
    const next = toggleSeriesItemLock(items, id);
    commitItems(next);
  };

  const handleBatchExport = async () => {
    if (!items.length || exporting) return;
    setExporting(true);
    trackEvent("export_click", { meta: { format: "png_batch", mode: "canvas_series", count: items.length } });
    try {
      for (const item of items) {
        const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
        await exportArtworkAsPng(item.artwork, baseName, 2);
      }
      showToast(`已导出整套 ${items.length} 张系列物料（PNG 2x）`);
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

  const lead = items.find((i) => !i.locked) ?? items[0];

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={handleSyncFromUpstream}
        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2 transition hover:border-line-strong hover:text-ink"
      >
        <RefreshCw className="h-3 w-3" />
        同步上游
      </button>
      <button
        type="button"
        disabled={exporting || !items.length}
        onClick={() => void handleBatchExport()}
        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-45"
      >
        <Download className="h-3 w-3" />
        {exporting ? "导出中…" : "批量导出"}
      </button>
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={
        items.length
          ? `${items.length} 种联动尺寸${lockedCount ? ` · 已锁 ${lockedCount}` : ""}`
          : "等待连入定稿"
      }
      toolbarActions={toolbarActions}
      disableEditDialog
    >
      <div className="space-y-2.5 p-3">
        {!items.length ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-well/60 px-4 py-8 text-center">
            <Layers className="h-5 w-5 text-muted" />
            <p className="text-xs text-ink-2">
              从左侧「混搭 / 编辑 / 探索」拖线连入，自动延展为 4 种联动尺寸物料
            </p>
          </div>
        ) : (
          <>
            {/* Quick synced copy bar */}
            <div className="nodrag nopan grid grid-cols-2 gap-2 rounded-xl border border-line bg-well/70 p-2">
              <input
                type="text"
                value={lead?.artwork.title ?? ""}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => commitItems(syncSeriesItems(items, { title: e.target.value }))}
                placeholder="联动改主标题…"
                className="h-7 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink focus:border-accent focus:outline-none"
              />
              <input
                type="text"
                value={lead?.artwork.sub ?? ""}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => commitItems(syncSeriesItems(items, { sub: e.target.value }))}
                placeholder="联动改日期/副标题…"
                className="h-7 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink focus:border-accent focus:outline-none"
              />
            </div>

            {/* 2x2 grid of 4 formats */}
            <div className="grid grid-cols-2 gap-2.5">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-col rounded-xl border p-2 transition ${
                    item.locked
                      ? "border-amber-500/45 bg-amber-500/5"
                      : "border-line bg-well/60"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-medium text-ink">
                      {item.label}{" "}
                      <span className="font-mono text-[9.5px] text-muted">{item.ratio}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleLock(item.id);
                      }}
                      title={item.locked ? "已锁定，点击解锁" : "锁定此尺寸"}
                      className={`nodrag nopan inline-flex h-5 items-center gap-0.5 rounded px-1.5 text-[9.5px] transition ${
                        item.locked
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {item.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                      {item.locked ? "已锁" : "锁"}
                    </button>
                  </div>

                  <div className="flex h-28 w-full items-center justify-center overflow-hidden rounded-lg border border-line/60 bg-canvas/60 p-1.5">
                    <div
                      className="flex h-full w-full items-center justify-center [&_svg]:max-h-full [&_svg]:max-w-full [&_svg]:rounded-xs"
                      dangerouslySetInnerHTML={{ __html: svgs[item.id] || "" }}
                    />
                  </div>

                  <div className="nodrag nopan mt-1.5 flex items-center justify-between text-[10px] text-muted">
                    <span className="truncate">{item.usage}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleExportOne(item, "png")}
                        className="rounded border border-line bg-surface px-1.5 py-0.5 text-[9.5px] text-ink-2 hover:text-ink"
                      >
                        PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportOne(item, "svg")}
                        className="rounded border border-line bg-surface px-1.5 py-0.5 text-[9.5px] text-ink-2 hover:text-ink"
                      >
                        SVG
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </NodeFrame>
  );
});

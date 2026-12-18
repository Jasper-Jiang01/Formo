import { useMemo, useState } from "react";
import { Download, Layers, Lock, Palette, Unlock } from "lucide-react";
import {
  syncSeriesItems,
  toggleSeriesItemLock,
  type SeriesFormatId,
  type SeriesItem,
} from "@core/seriesEngine.ts";
import { FOCUS_STYLE_PRESETS } from "@core/focusMode.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { trackEvent } from "@core/telemetry.ts";

interface SeriesExtensionPanelProps {
  items: SeriesItem[];
  onChange: (next: SeriesItem[]) => void;
}

export function SeriesExtensionPanel({ items, onChange }: SeriesExtensionPanelProps) {
  const lead = items.find((i) => !i.locked) ?? items[0];
  const [titleDraft, setTitleDraft] = useState(lead?.artwork.title ?? "");
  const [subDraft, setSubDraft] = useState(lead?.artwork.sub ?? "");
  const [ctaDraft, setCtaDraft] = useState(lead?.artwork.cta || lead?.artwork.badge || "");
  const [exportStatus, setExportStatus] = useState("");
  const [exportingAll, setExportingAll] = useState(false);

  const lockedCount = items.filter((i) => i.locked).length;

  const svgs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      map[item.id] = renderArtworkSvg(item.artwork, null, `series-${item.id}`);
    }
    return map;
  }, [items]);

  const applyTitle = (val: string) => {
    setTitleDraft(val);
    onChange(syncSeriesItems(items, { title: val }));
  };

  const applySub = (val: string) => {
    setSubDraft(val);
    onChange(syncSeriesItems(items, { sub: val }));
  };

  const applyCta = (val: string) => {
    setCtaDraft(val);
    onChange(syncSeriesItems(items, { cta: val, badge: val }));
  };

  const applyPalettePreset = (presetId: string) => {
    const preset = FOCUS_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChange(
      syncSeriesItems(items, {
        palette: {
          bg: preset.bg,
          fg: preset.fg,
          accent: preset.accent,
          colors: [...preset.colors],
        },
      }),
    );
  };

  const handleToggleLock = (id: SeriesFormatId) => {
    onChange(toggleSeriesItemLock(items, id));
  };

  const handleExportOne = async (item: SeriesItem, format: "png" | "svg") => {
    trackEvent("export_click", { meta: { format, mode: "series", ratio: item.ratio } });
    const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
    try {
      if (format === "png") {
        await exportArtworkAsPng(item.artwork, baseName, 2);
      } else {
        exportArtworkAsSvg(item.artwork, baseName);
      }
      setExportStatus(`已导出「${item.label}（${item.ratio}）」${format.toUpperCase()}`);
    } catch {
      setExportStatus("导出未成功，请重试。");
    }
  };

  const handleExportAll = async () => {
    if (exportingAll) return;
    setExportingAll(true);
    setExportStatus("正在依次导出整套 4 张高清 PNG…");
    trackEvent("export_click", { meta: { format: "png_batch", mode: "series", count: items.length } });
    try {
      for (const item of items) {
        const baseName = `${(item.artwork.title || "formo").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${item.label}`;
        await exportArtworkAsPng(item.artwork, baseName, 2);
      }
      setExportStatus(`已导出整套 ${items.length} 张系列物料（PNG 2x）。`);
    } catch {
      setExportStatus("批量导出中途失败，请单独点击导出或重试。");
    } finally {
      setExportingAll(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-accent/35 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent-bright" />
            <h2 className="text-sm font-semibold text-ink">系列延展 · 一键生成 4 种联动尺寸</h2>
            <span className="rounded-full border border-jade/35 bg-jade/12 px-2 py-0.5 text-[10.5px] font-medium text-jade">
              实时联动 · 0 积分
            </span>
          </div>
          <p className="text-xs text-ink-2">
            改一次标题、日期或配色，所有未锁定物料同步更新；点击单张右上角锁图标可单独定格。
            {lockedCount > 0 && `（当前已锁定 ${lockedCount} 张）`}
          </p>
        </div>

        <button
          type="button"
          disabled={exportingAll}
          onClick={() => void handleExportAll()}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          {exportingAll ? "导出中…" : "一键导出全套 PNG"}
        </button>
      </div>

      {/* Live-linked global controls */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-well/80 p-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] text-muted">联动修改主标题</label>
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => applyTitle(e.target.value)}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted">联动修改日期 / 副标题</label>
          <input
            type="text"
            value={subDraft}
            onChange={(e) => applySub(e.target.value)}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted">联动修改按钮 / 角标</label>
          <input
            type="text"
            value={ctaDraft}
            onChange={(e) => applyCta(e.target.value)}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {/* Quick palette sync strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
          <Palette className="h-3.5 w-3.5" />
          全套一键换色：
        </span>
        {FOCUS_STYLE_PRESETS.filter((p) => p.id !== "auto").map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => applyPalettePreset(preset.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-well px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: preset.accent }} />
            {preset.label}
          </button>
        ))}
      </div>

      {/* 4 Multi-format cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.id}
            className={`flex flex-col rounded-xl border p-2.5 transition ${
              item.locked
                ? "border-amber-500/45 bg-amber-500/5"
                : "border-line bg-well/60"
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <span>{item.label}</span>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-normal text-ink-2">
                    {item.ratio}
                  </span>
                </div>
                <div className="truncate text-[10.5px] text-muted">{item.usage}</div>
              </div>
              <button
                type="button"
                onClick={() => handleToggleLock(item.id)}
                title={item.locked ? "已锁定（不受联动修改影响），点击解锁" : "点击锁定此尺寸"}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-medium transition ${
                  item.locked
                    ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                    : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink"
                }`}
              >
                {item.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                {item.locked ? "已锁" : "锁定"}
              </button>
            </div>

            <div className="flex h-44 w-full items-center justify-center overflow-hidden rounded-lg border border-line/70 bg-canvas/60 p-2">
              <div
                className="flex h-full w-full items-center justify-center [&_svg]:max-h-full [&_svg]:max-w-full [&_svg]:rounded-md"
                dangerouslySetInnerHTML={{ __html: svgs[item.id] || "" }}
              />
            </div>

            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => void handleExportOne(item, "png")}
                className="rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                PNG
              </button>
              <button
                type="button"
                onClick={() => void handleExportOne(item, "svg")}
                className="rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] text-ink-2 transition hover:border-line-strong hover:text-ink"
              >
                SVG
              </button>
            </div>
          </div>
        ))}
      </div>

      {exportStatus && (
        <div className="rounded-xl border border-jade/30 bg-jade/10 px-3 py-2 text-xs text-jade">
          {exportStatus}
        </div>
      )}
    </section>
  );
}

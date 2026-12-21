import { sameDirection } from "@core/directions.ts";
import { NODE_META } from "@core/graph.ts";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUpRight,
  Blend,
  Frame,
  Check,
  ChevronDown,
  Download,
  LayoutTemplate,
  Palette,
  SquarePen,
} from "lucide-react";
import { useMemo, useState } from "react";
import { CompareButton } from "./CanvasPanels.tsx";
import { ArtworkStage } from "@/nodes/DirectionTile.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { contentNodes } from "@/store/positions.ts";
import "./desktop-canvas.css";

function useCanvasChoice() {
  const nodes = useCanvasStore((s) => contentNodes(s.nodes));
  const ids = useCanvasStore((s) => s.selectedIds);
  const picks = useCanvasStore((s) => s.selectedDirections);
  const node = ids.length === 1 ? nodes.find((n) => n.id === ids[0]) : undefined;
  const index =
    node?.kind === "generate" && picks.length === 1 && picks[0]?.nodeId === node.id
      ? (node.directions?.findIndex((d) => d.id === picks[0]?.directionId) ?? -1)
      : -1;
  return { nodes, node, index, direction: node?.directions?.[index] };
}

function choices(nodes: CanvasNode[]) {
  return nodes.flatMap((source) => {
    if (source.disabled || source.status === "running") return [];
    const drafts = source.kind === "generate" ? source.directions : undefined;
    const item = (artwork: DirectionItem["artwork"], dir?: DirectionItem, index?: number) => ({
      source,
      index,
      artwork,
      key: source.id + "/" + (dir?.id ?? "art"),
      label: dir ? "方向 " + dir.label : NODE_META[source.kind].label,
      detail: dir?.concept || artwork.title || source.name || source.reason || "画布作品",
    });
    if (drafts?.length) return drafts.flatMap((d, i) => (d.error ? [] : [item(d.artwork, d, i)]));
    return source.artwork ? [item(source.artwork)] : [];
  });
}

export function CanvasExport() {
  const { nodes, node, direction, index } = useCanvasChoice();
  const items = useMemo(() => choices(nodes), [nodes]);
  const [chosen, setChosen] = useState<string>();
  const open = useCanvasStore((s) => s.exportOpen);
  const setOpen = useCanvasStore((s) => s.setExportOpen);
  const exportImage = useCanvasStore((s) => s.exportNodeImage);
  const review = useCanvasStore((s) => s.exportReviewBoard);
  const current = items.find(
    (it) => it.source.id === node?.id && it.index === (index < 0 ? undefined : index),
  );
  const target = chosen ? items.find((it) => it.key === chosen) : current;
  const close = () => {
    setOpen(false);
    setChosen(undefined);
  };
  return (
    <Popover.Root open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="canvas-export-open ml-1 inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[13px] bg-primary px-3 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
          aria-label="导出作品"
        >
          <Download size={15} />
          <span className="hidden sm:inline">
            {current && direction ? "导出 " + direction.label : "导出"}
          </span>
          <ChevronDown size={13} className="hidden sm:inline" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={14}
          aria-label="导出作品"
          className="canvas-export-menu altera-glass z-50 w-[min(332px,calc(100vw-24px))] rounded-[24px] border-[1.5px] border-node-border p-[18px] text-[13px] text-ink shadow-2xl"
        >
          <h3>选择要导出的作品</h3>
          {items.length === 0 ? (
            <p className="text-ink-2">生成方向或保存编辑稿后，就能在这里导出。</p>
          ) : (
            <>
              <div className="canvas-export-list">
                {items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    aria-pressed={it.key === target?.key}
                    onClick={() => setChosen(it.key)}
                  >
                    <span className="canvas-export-preview">
                      <ArtworkStage
                        artwork={it.artwork}
                        alt={it.label}
                        scope={"export-" + it.source.id + "-" + (it.index ?? "art")}
                      />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <b>{it.label}</b>
                      <small>
                        　#{it.source.id}
                        {it.source.stale ? " · 旧稿" : ""}
                      </small>
                      <span className="mt-1 block truncate text-xs text-ink-2">{it.detail}</span>
                    </span>
                    {it.key === target?.key && <Check size={16} />}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {(["svg", "png"] as const).map((format) => (
                  <button
                    type="button"
                    className="canvas-file"
                    key={format}
                    disabled={!target}
                    onClick={() => {
                      if (target) {
                        close();
                        void exportImage(target.source.id, format, target.index);
                      }
                    }}
                  >
                    {format === "png" ? "高清 PNG" : "导出 SVG"}
                  </button>
                ))}
              </div>
              {target?.source.kind === "generate" &&
                (target.source.directions?.length ?? 0) > 1 && (
                  <button
                    type="button"
                    className="canvas-review"
                    onClick={() => {
                      close();
                      void review(target.source.id);
                    }}
                  >
                    制作本组评审长图 <ArrowUpRight size={14} />
                  </button>
                )}
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function CanvasActions() {
  const { node, index, direction: d } = useCanvasChoice();
  const mix = useCanvasStore((s) => s.crossMix);
  const choose = useCanvasStore((s) => s.setMixSelection);
  const edit = useCanvasStore((s) => s.adoptToEdit);
  const exportImage = useCanvasStore((s) => s.exportNodeImage);
  const picks = useCanvasStore((s) => s.selectedDirections);
  const create = useCanvasStore((s) => s.createFromSources);
  if (node && !node.stale && !node.disabled && node.status !== "running" && picks.length > 1) {
    const items = picks.filter((p) => p.nodeId === node.id)
      .map((p) => node.directions?.find((dir) => dir.id === p.directionId))
      .filter((dir): dir is DirectionItem => !!dir && !dir.error);
    if (items.length !== picks.length) return null;
    return (
      <div className="canvas-action-bar altera-glass" role="group" aria-label="多方向操作">
        <span className="px-3 text-xs text-muted">已选 {items.length} 个方向</span>
        <CompareButton items={items}/>
        {items.length === 2 && <button type="button" title={"用 " + items[0]!.label + " 的画面和版式，搭配 " + items[1]!.label + " 的配色"}
          onClick={() => create("mix", [node.id])}><Blend/>混搭</button>}
      </div>
    );
  }
  if (!node || !d || node.status === "running" || node.stale || d.error) return null;
  const editable =
    d.artwork.mode !== "visual" && !d.artwork.nativeSize && !d.artwork.isAiGeneratedImage;
  return (
    <div
      className="canvas-action-bar altera-glass"
      role="group"
      aria-label={"方向 " + d.label + " 操作"}
    >
      <b className="canvas-pick">{d.label}</b>
      <button type="button" onClick={() => edit(node.id, index)}>
        <SquarePen />
        编辑 {d.label}
      </button>
      {editable && (
        <>
          <button
            type="button"
            aria-pressed={sameDirection(mix.color, node.id, d)}
            onClick={() => choose(node.id, "borrow", index)}
          >
            <Palette />
            用此配色
          </button>
          <button
            type="button"
            aria-pressed={sameDirection(mix.layout, node.id, d)}
            onClick={() => choose(node.id, "keep", index)}
          >
            <LayoutTemplate />
            用此版式
          </button>
        </>
      )}
      <button type="button" onClick={() => create("mockup", [node.id])}>
        <Frame/>样机 {d.label}
      </button>
      <button
        className="canvas-download"
        type="button"
        onClick={() => void exportImage(node.id, "png", index)}
      >
        <Download />
        导出 {d.label}
      </button>
    </div>
  );
}

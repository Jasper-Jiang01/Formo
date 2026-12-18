import { selectNodes } from "@/store/graphIndex.ts";
import { Download, FolderHeart, Pencil } from "lucide-react";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";
import { sourceLabel, sameDirection } from "@core/directions.ts";
import { memo } from "react";
import { renderArtworkSvg, type LayerKey } from "@core/posterSvg.ts";
import { VersionList, QualityNote } from "@/components/nodes/VersionList.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const EditNode = memo(function EditNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const openEditor = useCanvasStore((s) => s.openEditor);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const saveEditToLibrary = useCanvasStore((s) => s.saveEditToLibrary);
  const selectedLayer = useCanvasStore((s) => s.selectedLayer);
  const selectLayerTarget = useCanvasStore((s) => s.selectLayerTarget);
  const activeLayer =
    selectedLayer?.nodeId === node.id && !selectedLayer.directionId ? selectedLayer.layer : null;

  const selectDirection = useCanvasStore((s) => s.selectEditDirection);
  const link = node.editLink;
  const origins = node.origins;
  const single =
    origins &&
    origins.layout.nodeId === origins.color.nodeId &&
    origins.layout.directionId === origins.color.directionId &&
    origins.layout.version === origins.color.version
      ? origins.layout
      : undefined;
  const sourceId = link?.sourceId ?? (single && !single.detached ? single.nodeId : undefined);
  const source = useCanvasStore((s) =>
    sourceId === undefined ? undefined : selectNodes(s.nodes).byId.get(sourceId),
  );
  const options = link && source?.kind === "generate" ? source.directions : undefined;
  const sourceChanged =
    single && source && !source.directions?.some((d) => sameDirection(single, source.id, d));
  let subtitle = node.artwork ? "独立稿" : "等待连接";
  if (origins) subtitle = "独立组合稿";
  if (single)
    subtitle =
      "独立稿 · " +
      sourceLabel(single) +
      (single.detached ? " · 来源已删除" : sourceChanged ? " · 来源有变化" : "");
  if (link) {
    subtitle = link.sourceId === undefined ? "未连接" : "来自 #" + link.sourceId;
    if (link.label) subtitle = "跟随 " + link.label + (link.version ? " · v" + link.version : "");
  }
  const toolbarActions = node.artwork && (
    <>
      <button
        type="button"
        onClick={() => openEditor(node.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Pencil className="h-3.5 w-3.5" />
        局部编辑
      </button>
      <button
        type="button"
        onClick={() => void saveEditToLibrary(node.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <FolderHeart className="h-3.5 w-3.5" />
        存资产库
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
      >
        <Download className="h-3.5 w-3.5" />
        导出 PNG
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "svg")}
        className="inline-flex h-7 items-center rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        SVG
      </button>
    </>
  );

  const footer =
    !link && node.reason ? (
      <div className="mt-1.5 px-1 text-[11px] text-emerald-400">✓ {node.reason}</div>
    ) : null;

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={subtitle}
      toolbarActions={toolbarActions}
      footer={footer}
      onQuickExtend={() => addNodeConnected(node.id, "generate", node.x + node.width + 72, node.y)}
      quickExtendTitle="基于此稿继续探索"
    >
      {options?.length ? (
        <div
          className="nodrag nopan flex items-center justify-between gap-2 px-2 pb-2 text-[11px] text-ink-2"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <span className="truncate" title="切换预览不会重新生成。保存图层修改后保留为独立稿。">
            跟随探索 #{sourceId}
          </span>
          <div
            role="group"
            aria-label="编辑卡跟随方向"
            className="flex flex-wrap justify-end gap-0.5 rounded-lg bg-well p-0.5"
          >
            {options.map((d, idx) => (
              <button
                type="button"
                key={d.id || `${d.label}-${idx}`}
                disabled={!!source?.disabled}
                aria-label={"跟随方向 " + d.label}
                aria-pressed={link?.label === d.label}
                title={d.label + " · v" + (d.version ?? 1) + " · " + d.concept}
                onClick={(e) => {
                  e.stopPropagation();
                  selectDirection(node.id, d.label);
                }}
                className="h-6 min-w-6 rounded-md border border-transparent px-1.5 font-medium text-muted transition hover:text-ink aria-pressed:border-accent-bright aria-pressed:bg-fill-selected aria-pressed:text-ink"
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {link && node.stale && node.artwork && (
        <p className="mb-2 px-2 text-[11px] text-amber-500">{node.reason}</p>
      )}
      <VersionList node={node} />
      <QualityNote report={node.artwork?.quality} />
      {single ? (
        <details className="nodrag nopan p-2 text-[11px] text-ink-2">
          <summary className="cursor-pointer text-accent-bright">
            回看采用的方向 {single.label} · v{single.version}
          </summary>
          <div className="mx-auto mt-2 w-1/2">
            <PosterPreview art={single.artwork} />
          </div>
        </details>
      ) : (
        node.origins && (
          <details className="nodrag nopan p-2 text-[11px] text-ink-2">
            <summary className="cursor-pointer text-accent-bright">回看来源版本</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <PosterPreview art={node.origins.layout.artwork} />
                版式 · {sourceLabel(node.origins.layout)}{" "}
                {node.origins.layout.detached ? "（来源已删除）" : ""}
              </div>
              <div>
                <PosterPreview art={node.origins.color.artwork} />
                配色 · {sourceLabel(node.origins.color)}{" "}
                {node.origins.color.detached ? "（来源已删除）" : ""}
              </div>
            </div>
          </details>
        )
      )}
      {node.artwork ? (
        <div
          onClick={(e) => {
            if (selected && node.artwork?.mode !== "visual") {
              const el = (e.target as HTMLElement).closest("[data-layer]") as HTMLElement | null;
              const key = el?.dataset.layer as LayerKey | undefined;
              if (key) {
                e.stopPropagation();
                selectLayerTarget(node.id, undefined, key);
                return;
              }
            }
            e.stopPropagation();
            openEditor(node.id);
          }}
          title={selected && node.artwork.mode !== "visual" ? "点击图层锁定局部修改，或点工具栏「局部编辑」" : "点击打开局部编辑"}
          className="nodrag nopan cursor-pointer"
          dangerouslySetInnerHTML={{
            __html: renderArtworkSvg(node.artwork, activeLayer, `edit-${node.id}`).replace(
              "<svg ",
              '<svg style="width:100%;height:auto;display:block" ',
            ),
          }}
        />
      ) : (
        <div className="grid h-44 place-items-center bg-well text-xs text-muted">
          {link ? node.reason : "请连接探索卡或参考图"}
        </div>
      )}
    </NodeFrame>
  );
});

import { selectNodes } from "@/store/graphIndex.ts";
import { AlignLeft, Check, ChevronDown, Download, FolderHeart, Pencil, Type } from "lucide-react";
import { memo } from "react";
import { renderArtworkSvg, type LayerKey } from "@core/posterSvg.ts";
import { VersionList } from "@/components/nodes/VersionList.tsx";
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
  let subtitle = node.artwork ? "独立副本" : "等待连接";
  if (origins) subtitle = "混搭  /  独立副本";
  if (single) subtitle = `${single.label}  /  独立副本`;
  if (link) {
    subtitle = link.sourceId === undefined ? "未连接" : link.label ? `${link.label}  /  同步` : "同步中";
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
      {/* Figma Artwork-First Edit Card (209:13381): Preview + Compact Typography Bar */}
      {node.artwork ? (
        <div className="p-[7px]">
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
            title={selected && node.artwork.mode !== "visual" ? "点击图层锁定局部修改，或点下方工具栏精修" : "点击打开局部编辑"}
            className="nodrag nopan group/edit relative cursor-pointer overflow-hidden rounded-[9px]"
          >
            <div
              dangerouslySetInnerHTML={{
                __html: renderArtworkSvg(node.artwork, activeLayer, `edit-${node.id}`).replace(
                  "<svg ",
                  '<svg style="width:100%;height:auto;display:block" ',
                ),
              }}
            />
          </div>

          {/* Figma Compact Bottom Text/Edit Bar (209:13394) */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              openEditor(node.id);
            }}
            className="nodrag nopan mt-1.5 flex h-[40px] cursor-pointer items-center gap-2.5 px-1.5 text-[13px] text-ink transition hover:opacity-85"
          >
            <Type className="h-4 w-4 shrink-0 text-ink-2" />
            <span className="truncate">
              {node.artwork.fontPersonality === "editorial" ? "思源宋体" : "思源黑体"}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="h-4 w-px shrink-0 bg-white/20" />
            <span className="font-mono text-[13px] font-medium">48</span>
            <AlignLeft className="h-4 w-4 shrink-0 text-ink-2" />
            <span
              className="h-5 w-5 shrink-0 rounded-[5px] border border-white/25"
              style={{ backgroundColor: node.artwork.fg || "#121328" }}
            />
            <div className="flex-1" />
            <Check className="h-[18px] w-[18px] shrink-0 text-ink-2" />
          </div>
        </div>
      ) : (
        <div className="grid h-44 place-items-center bg-well text-xs text-muted">
          {link ? node.reason : "连入探索或参考图开始精修"}
        </div>
      )}

      {/* Selected-Only Compact Direction Switcher & Version Strip */}
      {selected && (options?.length || (link && node.stale && node.artwork)) && (
        <div
          className="nodrag nopan space-y-1.5 border-t border-line bg-well/50 px-2.5 py-2 text-[11px] text-ink-2"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {options?.length ? (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-muted">切换跟随方向</span>
              <div
                role="group"
                aria-label="编辑卡跟随方向"
                className="flex flex-wrap justify-end gap-0.5 rounded-lg bg-surface p-0.5"
              >
                {options.map((d, idx) => (
                  <button
                    type="button"
                    key={d.id || `${d.label}-${idx}`}
                    disabled={!!source?.disabled}
                    aria-label={"跟随方向 " + d.label}
                    aria-pressed={link?.label === d.label}
                    title={d.label + " · " + d.concept}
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
            <p className="text-[10.5px] text-amber-400">{node.reason}</p>
          )}
        </div>
      )}
      {selected && <VersionList node={node} />}
    </NodeFrame>
  );
});

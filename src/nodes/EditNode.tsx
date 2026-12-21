import { ArtworkTools } from "./ArtworkTools.tsx";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import { Download, FolderHeart, SquarePen } from "lucide-react";
import { memo, useState } from "react";
import { ImageToolButtons, useImageTools } from "./ImageTools.tsx";
import { VersionList } from "@/components/nodes/VersionList.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { selectNodes } from "@/store/graphIndex.ts";

async function rasterizeArtworkSvg(art: ArtworkSpec, prefix: string): Promise<string> {
  const svg = renderArtworkSvg(art, null, prefix);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片加载失败"));
      el.src = url;
    });
    const w = Math.max(1, img.naturalWidth || 900);
    const h = Math.max(1, img.naturalHeight || 1200);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画布上下文不可用");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const EditNode = memo(function EditNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const selectNode = useCanvasStore((s) => s.selectNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const saveEditToLibrary = useCanvasStore((s) => s.saveEditToLibrary);
  const selectDirection = useCanvasStore((s) => s.selectEditDirection);

  const [size, setSize] = useState<[number, number]>();
  const tools = useImageTools(node, size ?? node.artwork?.nativeSize,
    node.artwork ? () => rasterizeArtworkSvg(node.artwork!, "edit-raster-" + node.id) : undefined);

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

  const hasContent = Boolean(node.artwork || node.image);
  const poster = node.artwork && node.artwork.mode !== "visual";
  const image = node.artwork?.image || node.image;
  const toolbarActions = hasContent && (
    <>
      {(!poster || image) && (
        <ImageToolButtons panel={tools.panel} toggle={(next) => {
          selectNode(node.id);
          tools.toggle(next);
        }} repaint={image && !poster ? () => useCanvasStore.getState().openImageEdit(node.id) : undefined} />
      )}
      {poster && <button type="button" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 hover:bg-fill-hover"
        onClick={() => useCanvasStore.getState().openEditor(node.id)}>
        <SquarePen size={14} />编辑文字与版式
      </button>}
      <ArtworkTools node={node} image={!!image} />
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        onClick={() => void saveEditToLibrary(node.id)}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <FolderHeart className="h-3.5 w-3.5" />
        存库
      </button>
      <button
        type="button"
        onClick={() => void exportNodeImage(node.id, "png")}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
      >
        <Download className="h-3.5 w-3.5" />
        导出 PNG
      </button>
    </>
  );

  const footer =
    !link && node.reason ? (
      <div className="mt-1.5 px-1 text-[11px] text-emerald-400">✓ {node.reason}</div>
    ) : null;

  return (
    <div className="relative">
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      toolbarActions={toolbarActions}
      footer={footer}
      disableEditDialog
      onQuickExtend={() => addNodeConnected(node.id, "generate", node.x + node.width + 72, node.y)}
      quickExtendTitle="基于此稿继续探索"
    >
      {hasContent ? (
        <div className="px-2.5 pb-2.5" onDoubleClick={(e) => e.stopPropagation()}>
          {node.artwork && node.artwork.mode !== "visual" && (
            <p className="px-1.5 pb-2 text-xs text-node-ink-2">
              {node.artwork.image ? "图像操作只修改底图，保留文字层和画幅" : "纯排版稿没有可调色或裁剪的底图"}
            </p>
          )}
          {/* Image preview with concentric 18px corners & checkerboard for transparent cutouts */}
          <div className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(45deg,rgba(255,255,255,0.05)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.05)_75%),linear-gradient(45deg,rgba(255,255,255,0.05)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.05)_75%)] bg-[length:14px_14px] bg-[position:0_0,7px_7px]">
            {(tools.panel && image) || node.image ||
            (node.artwork?.mode === "visual" &&
              node.artwork.image &&
              (node.artwork.isAiGeneratedImage || node.artwork.originalImage)) ? (
              <img
                src={image}
                onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
                alt={node.reason || "图像编辑预览"}
                draggable={false}
                style={tools.style}
                className="block h-auto w-full select-none transition-[filter,transform] duration-150"
              />
            ) : (
              node.artwork && (
                <div
                  style={tools.style}
                  className="transition-[filter,transform] duration-150"
                  dangerouslySetInnerHTML={{
                    __html: renderArtworkSvg(node.artwork, null, `edit-${node.id}`).replace(
                      "<svg ",
                      '<svg style="width:100%;height:auto;display:block" ',
                    ),
                  }}
                />
              )
            )}

            {tools.overlay}
          </div>
        </div>
      ) : (
        <div className="px-3 pb-3">
          <div className="grid h-44 place-items-center rounded-[18px] border border-dashed border-node-border bg-node-dock/80 px-4 text-center text-xs text-node-ink-2">
            {link ? node.reason : "连入探索或参考图开始调色、裁剪与抠图"}
          </div>
        </div>
      )}

      {/* Always-visible Compact Direction Switcher when connected to a Generate node */}
      {options?.length ? (
        <div
          className="nodrag nopan space-y-1.5 border-t border-node-border/60 bg-node-dock/60 px-3 py-2.5 text-[11px] text-node-ink-2"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-node-ink-2">切换跟随方向</span>
            <div
              role="group"
              aria-label="编辑卡跟随方向"
              className="flex flex-wrap justify-end gap-1 rounded-full bg-node-chip p-0.5"
            >
              {options.map((d, idx) => (
                <button
                  type="button"
                  key={d.id || `${d.label}-${idx}`}
                  disabled={!!source?.disabled}
                  aria-label={"跟随方向 " + d.label}
                  aria-pressed={link?.label === d.label}
                  title={d.concept ? `${d.label} · ${d.concept}` : `方向 ${d.label}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    tools.close();
                    selectDirection(node.id, d.label);
                  }}
                  className="h-6 min-w-6 cursor-pointer rounded-full border border-transparent px-2 font-medium text-node-ink-2 transition hover:text-node-ink aria-pressed:border-node-selected aria-pressed:bg-node-bg aria-pressed:text-node-accent"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      <SmoothCollapse open={Boolean(selected)}>
        <VersionList node={node} />
      </SmoothCollapse>
    </NodeFrame>
    {tools.controls}
    </div>
  );
});

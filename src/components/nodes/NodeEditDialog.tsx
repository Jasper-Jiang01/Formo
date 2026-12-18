import { editInputChanged } from "@core/editInputs.ts";
import { BriefFields } from "./BriefFields.tsx";
import { AssetFields, BoardFields } from "./ReferenceFields.tsx";
import { PaletteFields } from "./PaletteFields.tsx";
import { LayoutFields, GenerateFields } from "./LayoutFields.tsx";
import { readImages, appendToBoard, asReference } from "@core/references.ts";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import { useEffect, useState, type ChangeEvent } from "react";
import { NODE_META } from "@core/graph.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { LAYER_LABELS, type LayerKey } from "@core/posterSvg.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { ArtworkInspector } from "./ArtworkInspector.tsx";

export function NodeEditDialog() {
  const editingNodeId = useCanvasStore((s) => s.editingNodeId);
  const node = useCanvasStore(
    (s) => s.pendingEdit || s.nodes.find((n) => n.id === s.editingNodeId),
  );
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const closeEditor = useCanvasStore((s) => s.closeEditor);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);

  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<CanvasNode | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<LayerKey>("cta");

  useEffect(() => {
    setDraft(node ? structuredClone(node.editLink ? { ...node, reason: "" } : node) : null);
    setSelectedLayer(node?.artwork?.mode === "visual" ? "bg" : "cta");
  }, [editingNodeId]);

  if (!node || !draft) return null;

  const meta = NODE_META[draft.kind];

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>, target: "asset" | "style") => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || reading) return;
    setReading(true);
    try {
      if (target === "asset") {
        const item = asReference(await analyzeImageSource(files[0]!));
        setDraft((d) => (d ? { ...d, ...item, dimensions: d.dimensions } : d));
      } else {
        const { images, failed } = await readImages(files);
        const { patch, added, overflow } = appendToBoard(draft, images);
        if (overflow.length)
          return showToast("本次未添加，请先腾出位置或分批选择，情绪板最多 4 张");
        if (failed.length || added !== images.length)
          showToast(failed.length ? "读取失败：" + failed.join("、") : "已跳过重复图片");
        setDraft((d) => (d ? { ...d, ...patch } : d));
      }
    } catch {
      showToast("图片读取失败");
    } finally {
      setReading(false);
    }
  };

  const sourceChanged = editInputChanged(draft, node);
  const handleSave = () => {
    if (sourceChanged) return;
    const { note, ratio, layouts, directionCount, frameMode } = draft;
    const patch =
      draft.kind === "generate" ? { note, ratio, layouts, directionCount, frameMode } : draft;
    updateNode(draft.id, patch, `已保存「${meta.label}」节点修改`);
    closeEditor();
  };

  const isSplitEdit = draft.kind === "edit" && Boolean(draft.artwork);

  return (
    <Dialog.Root open={Boolean(draft)} onOpenChange={(open) => !open && closeEditor()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className={`altera-glass fixed top-1/2 left-1/2 z-50 max-h-[88vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[24px] border border-line-strong p-6 sm:p-8 text-ink shadow-[0_24px_64px_rgba(0,0,0,0.65)] focus:outline-none ${
            isSplitEdit ? "w-[min(860px,94vw)]" : "w-[min(600px,92vw)]"
          }`}
        >
          {/* Header */}
          <div className="mb-5 flex items-center justify-between border-b border-line pb-4">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
              <Dialog.Title className="text-lg font-medium text-ink">
                {isSplitEdit
                  ? `局部编辑 · 当前选中「${LAYER_LABELS[selectedLayer]}」`
                  : `编辑「${meta.label}」节点`}
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="关闭"
                className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface-2 text-ink-2 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body by Node Kind */}
          <div className="space-y-4 text-sm">
            {draft.kind === "brief" && (
              <BriefFields key={draft.id} draft={draft} setDraft={setDraft} />
            )}
            {draft.kind === "asset" && (
              <AssetFields
                draft={draft}
                setDraft={setDraft}
                reading={reading}
                handleImageUpload={handleImageUpload}
              />
            )}
            {draft.kind === "palette" && <PaletteFields draft={draft} setDraft={setDraft} />}
            {draft.kind === "layout" && <LayoutFields draft={draft} setDraft={setDraft} />}
            {draft.kind === "style" && (
              <BoardFields
                key={draft.id}
                draft={draft}
                setDraft={setDraft}
                reading={reading}
                handleImageUpload={handleImageUpload}
              />
            )}
            {draft.kind === "generate" && <GenerateFields draft={draft} setDraft={setDraft} />}

            {draft.kind === "edit" && draft.artwork && (
              <ArtworkInspector
                key={draft.id}
                draft={draft}
                setDraft={setDraft}
                sourceChanged={sourceChanged}
                selectedLayer={selectedLayer}
                setSelectedLayer={setSelectedLayer}
              />
            )}
          </div>

          {/* Footer */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <div className="flex gap-2">
              {isSplitEdit && draft.artwork && (
                <>
                  <button
                    type="button"
                    onClick={() => void exportNodeImage(draft.id, "png", undefined, draft)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出高清 PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportNodeImage(draft.id, "svg", undefined, draft)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-xs font-medium text-ink-2 transition hover:text-white"
                  >
                    导出 SVG
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-xl border border-line-strong bg-surface-2 px-5 py-3 text-sm font-medium text-ink-2 transition hover:text-white"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={reading || sourceChanged}
                onClick={handleSave}
                className="rounded-xl bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition hover:opacity-90"
              >
                保存修改
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

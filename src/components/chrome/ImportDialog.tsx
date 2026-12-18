import { useEffect, useState } from "react";
import { FileJson, ImagePlus, X } from "lucide-react";
import { parseRecipeJson } from "@core/recipe.ts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
  Button,
} from "@/components/ui/index.ts";

export type ImportSelection = { type: "images"; files: File[] } | { type: "recipe"; file: File };

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url ? (
    <img loading="lazy" alt={file.name} src={url} className="aspect-[4/3] w-full object-cover" />
  ) : null;
}

export function ImportDialog({
  selection,
  onClose,
  onImport,
}: {
  selection: ImportSelection;
  onClose: () => void;
  onImport: (value: ImportSelection) => void;
}) {
  const [files, setFiles] = useState(selection.type === "images" ? selection.files : []);
  const [recipe, setRecipe] = useState<ReturnType<typeof parseRecipeJson>>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (selection.type !== "recipe") return;
    let active = true;
    void selection.file
      .text()
      .then((text) => {
        if (active) setRecipe(parseRecipeJson(text));
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof SyntaxError
              ? "文件内容不是有效的 JSON。"
              : err.message || "无法读取配方",
          );
      });
    return () => {
      active = false;
    };
  }, [selection]);
  const images = selection.type === "images";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size={images ? "lg" : "md"}>
        <DialogHeader>
          {images ? <ImagePlus size={20} /> : <FileJson size={20} />}
          <DialogTitle>{images ? "批量导入参考图" : "导入配方"}</DialogTitle>
        </DialogHeader>
        <DialogDescription className="mb-5">
          {images
            ? "每张图片会成为一个独立的参考节点。"
            : "确认后将追加节点和连线，原画布内容保留。"}
        </DialogDescription>
        {selection.type === "images" ? (
          <div className="grid min-h-0 grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
            {files.map((file, i) => (
              <figure
                key={i}
                className="relative overflow-hidden rounded-xl border border-line bg-well"
              >
                <Thumbnail file={file} />
                <figcaption className="truncate p-3 text-xs">{file.name}</figcaption>
                <button
                  type="button"
                  className="absolute top-2 right-2 rounded-full bg-black/75 p-1.5 text-white"
                  aria-label={"移除 " + file.name}
                  onClick={() => setFiles(files.filter((f) => f !== file))}
                >
                  <X size={14} />
                </button>
              </figure>
            ))}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-xl border border-line bg-well p-4 text-sm">
              <FileJson size={17} />
              <span className="min-w-0 flex-1 truncate">{selection.file.name}</span>
              {recipe && <span className="text-jade">已校验</span>}
            </div>
            {error && (
              <p role="alert" className="mt-4 text-sm text-rose-400">
                {error}
              </p>
            )}
            {recipe && (
              <dl className="mt-5 grid grid-cols-3 gap-3">
                {[
                  ["节点", recipe.nodes.length],
                  ["连线", recipe.edges.length],
                  ["探索", recipe.nodes.filter((n) => n.kind === "generate").length],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-fill-hover p-4">
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="mt-1 text-xl">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">取消</Button>
          </DialogClose>
          <Button
            variant="primary"
            disabled={images ? !files.length : !recipe}
            onClick={() => {
              onImport(selection.type === "images" ? { type: "images", files } : selection);
              onClose();
            }}
          >
            {images ? "导入 " + files.length + " 张图片" : "导入到画布"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

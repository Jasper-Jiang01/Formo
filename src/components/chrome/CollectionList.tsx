import { useState, type DragEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogFooter,
  Button,
} from "@/components/ui/index.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import {
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasStore } from "@/store/canvasStore.ts";
import type { AssetSourceType, Collection } from "@core/assetStorage.ts";
import { extractImageUrlFromHtml, normalizeExternalUrl } from "@core/webAssetImport.ts";

type FilterTab = "all" | "generated" | "web" | "reference";

const FILTER_TABS: ReadonlyArray<{ id: FilterTab; label: string }> = [
  { id: "all", label: "全部" },
  { id: "generated", label: "AI 生成" },
  { id: "web", label: "网页采集" },
  { id: "reference", label: "参考" },
];

function sourceBadge(item: Collection): { label: string; tone: string } {
  const type: AssetSourceType = item.sourceType ?? (item.board ? "moodboard" : "upload");
  const neutralTone = "bg-black/70 text-white border-white/15";
  if (type === "generated") {
    return { label: "AI生成", tone: neutralTone };
  }
  if (type === "web") {
    return { label: "网页", tone: neutralTone };
  }
  if (type === "moodboard" || item.board) {
    return {
      label: `情绪板·${item.items.length}`,
      tone: neutralTone,
    };
  }
  return { label: "参考", tone: neutralTone };
}

function hostnameOf(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function AssetFields({ item, close }: { item: Collection; close: () => void }) {
  const repository = useCanvasStore((s) => s.assets);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="w-[min(94vw,860px)] overflow-y-auto">
        <DialogTitle className="flex items-center gap-3 border-b border-line pb-5">
          <Pencil size={18} />
          编辑资产标注
        </DialogTitle>
        <DialogDescription className="sr-only">修改名称、标签和借用备注</DialogDescription>
        <form
          className="mt-6 grid gap-5 text-sm sm:grid-cols-[2fr_3fr]"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const name = String(data.get("name")).trim();
            if (!name) return;
            repository.updateAssetMeta(item.id, {
              name,
              tags: String(data.get("tags")).split(/[,，、]/),
              borrowNote: String(data.get("note")),
            });
            close();
          }}
        >
          <img
            src={repository.resolveImageUrl(item.id, 0, true)}
            alt={item.name}
            className="h-40 w-full rounded-xl bg-well object-contain sm:h-80"
          />
          <div className="space-y-5 text-ink-2">
            <label className="block">
              资产名称
              <input
                className="w-full rounded-lg border border-line bg-well mt-2 px-3 py-3 text-ink outline-none focus:border-accent-bright"
                aria-label="资产名称"
                name="name"
                required
                pattern=".*\S.*"
                maxLength={80}
                defaultValue={item.name}
              />
            </label>
            <label className="block">
              标签
              <input
                className="w-full rounded-lg border border-line bg-well mt-2 px-3 py-3 text-ink outline-none focus:border-accent-bright"
                aria-label="标签"
                name="tags"
                maxLength={160}
                placeholder="标签，用逗号分隔"
                defaultValue={item.tags?.join("，")}
              />
            </label>
            <label className="block">
              借用备注
              <input
                className="w-full rounded-lg border border-line bg-well mt-2 px-3 py-3 text-ink outline-none focus:border-accent-bright"
                aria-label="借用备注"
                name="note"
                maxLength={256}
                placeholder="借用备注（如：只借光影/配色），仅自己可见"
                defaultValue={item.borrowNote}
              />
            </label>
          </div>
          <div className="col-span-full flex items-center justify-end gap-3 border-t border-line pt-5">
            <button
              className="rounded-xl border border-line px-5 py-3 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
              type="button"
              onClick={close}
            >
              取消
            </button>
            <button
              className="rounded-xl bg-primary px-6 py-3 font-medium text-primary-foreground transition hover:opacity-90"
              type="submit"
            >
              保存标注
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CollectionList({ center }: { center: () => { x: number; y: number } }) {
  const [keyword, setKeyword] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [editing, setEditing] = useState("");
  const [confirmWeb, setConfirmWeb] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const repository = useCanvasStore((s) => s.assets);
  const restore = useCanvasStore((s) => s.restoreCollection);
  const importAssetFromUrl = useCanvasStore((s) => s.importAssetFromUrl);
  const importFilesToLibrary = useCanvasStore((s) => s.importFilesToLibrary);
  const count = useCanvasStore((s) => s.collections.length);
  const matched = useCanvasStore(useShallow((s) => s.assets.listAssets({ keyword })));

  const items = matched.filter((item) => {
    const type: AssetSourceType = item.sourceType ?? (item.board ? "moodboard" : "upload");
    if (filterTab === "all") return true;
    if (filterTab === "generated") return type === "generated";
    if (filterTab === "web") return type === "web";
    return type === "upload" || type === "moodboard";
  });

  const handleImportUrl = async (raw?: string) => {
    const target = (raw ?? urlInput).trim();
    if (!target || fetchingUrl) return;
    setFetchingUrl(true);
    try {
      const ok = await importAssetFromUrl(target);
      if (ok && !raw) setUrlInput("");
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      void importFilesToLibrary(files);
      return;
    }
    const html = e.dataTransfer.getData("text/html");
    const htmlImg = html ? extractImageUrlFromHtml(html) : null;
    if (htmlImg) {
      void handleImportUrl(htmlImg);
      return;
    }
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    const normalized = uri ? normalizeExternalUrl(uri.split("\n")[0] || "") : null;
    if (normalized) {
      void handleImportUrl(normalized);
    }
  };

  return (
    <section
      className="mt-5 space-y-4 text-sm"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {confirmWeb && (
        <Dialog open onOpenChange={setConfirmWeb}>
          <DialogContent>
            <DialogTitle className="flex items-center gap-3 border-b border-line pb-5">
              <Globe size={18} />
              从网页采集
            </DialogTitle>
            <label className="mt-6 text-sm text-ink-2">
              图片链接或网页地址
              <input
                className="mt-3 block w-full rounded-xl border border-line bg-well p-3 text-ink"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
              />
            </label>
            <DialogDescription className="my-5 break-words rounded-xl bg-well p-4 leading-6">
              {normalizeExternalUrl(urlInput)
                ? `确认后将读取${hostnameOf(normalizeExternalUrl(urlInput) ?? "") || "图片内容"}，提取图片或网页封面并存入资产库。`
                : "请输入有效的图片或网页链接。"}
            </DialogDescription>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">取消</Button>
              </DialogClose>
              <Button
                variant="primary"
                disabled={fetchingUrl || !normalizeExternalUrl(urlInput)}
                onClick={() => {
                  setConfirmWeb(false);
                  void handleImportUrl();
                }}
              >
                存入资产库
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* External Website URL Capture + Local Upload */}
      <form
        className={`rounded-2xl border p-3 transition ${
          dragActive ? "border-accent-bright bg-accent/15" : "border-line bg-well/80"
        }`}
        onSubmit={(e) => {
          e.preventDefault();
          setConfirmWeb(true);
        }}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-sm font-medium text-ink-2">
            <Globe className="h-3 w-3 text-ink-2" />
            从外部网站存入
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted transition hover:bg-fill-hover hover:text-ink">
            <Upload className="h-3 w-3" />
            本地上传
            <input
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void importFilesToLibrary(Array.from(e.target.files || []));
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="粘贴图片链接或网页地址…"
            aria-label="外部图片或网页链接"
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-3 text-sm text-ink placeholder:text-muted outline-none focus:border-accent-bright"
          />
          <button
            type="submit"
            disabled={fetchingUrl || !urlInput.trim()}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-45"
          >
            {fetchingUrl ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Plus className="h-3 w-3" />
            )}
            存入
          </button>
        </div>
        <p className="mt-1.5 text-[10.5px] text-muted">
          {dragActive
            ? "松手即可存入资产库（支持从外部网页直接拖图）"
            : "支持直链图片、网页封面自动提取，或直接从其他网页拖图进来"}
        </p>
      </form>

      {/* Filter Pills + Search */}
      {count > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1 rounded-xl bg-well p-0.5 text-[11px]">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`flex-1 rounded-lg py-2 text-xs font-medium transition ${
                  filterTab === tab.id
                    ? "bg-surface-2 text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索名称、标签、网站或备注"
              className="w-full rounded-xl border border-line bg-well py-3 pr-3 pl-9 text-sm text-ink placeholder:text-muted outline-none focus:border-accent-bright"
            />
          </div>
        </div>
      )}

      {/* Asset Grid or Empty State */}
      {!count ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-well/50 px-4 py-9 text-center">
          <div className="mx-auto mb-2 grid h-9 w-9 place-items-center rounded-xl bg-surface-2 text-accent-bright">
            <Sparkles className="h-4 w-4" />
          </div>
          <p className="text-[12px] font-medium text-ink">沉淀你的灵感与作品</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            粘贴外部网站链接、从网页直接拖图进来，或在生成的好看图片上点击「收藏」一键保存，跨项目随时复用。
          </p>
        </div>
      ) : !items.length ? (
        <p className="py-6 text-center text-[11.5px] text-muted">没有匹配的资产</p>
      ) : (
        <div className="grid max-h-[46vh] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
          {items.map((item) => {
            if (editing === item.id) {
              return <AssetFields key={item.id} item={item} close={() => setEditing("")} />;
            }
            const badge = sourceBadge(item);
            const host = hostnameOf(item.sourceUrl);
            const swatches = item.items[0]?.analyzedColors?.slice(0, 4) ?? [];
            return (
              <div
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-line bg-well/80 transition hover:border-line-strong"
              >
                <button
                  type="button"
                  title={item.borrowNote || "点击加入当前画布"}
                  onClick={() => {
                    const { x, y } = center();
                    restore(item.id, x, y);
                  }}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-surface text-left"
                >
                  <img
                    loading="lazy"
                    src={repository.resolveImageUrl(item.id, 0, true)}
                    alt={item.name}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                  />
                  <span
                    className={`absolute top-1.5 left-1.5 rounded-md border px-1.5 py-0.5 text-[9.5px] font-medium backdrop-blur-sm ${badge.tone}`}
                  >
                    {badge.label}
                  </span>
                  <span className="absolute inset-0 grid place-items-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-[10.5px] font-medium text-primary-foreground shadow-sm">
                      <ImagePlus className="h-3 w-3" />
                      加入画布
                    </span>
                  </span>
                </button>

                <div className="flex flex-1 flex-col justify-between p-2">
                  <div>
                    <div className="truncate text-[11.5px] font-medium text-ink" title={item.name}>
                      {item.name}
                    </div>
                    {host && <div className="mt-0.5 truncate text-[10px] text-muted">{host}</div>}
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      {swatches.map((hex) => (
                        <span
                          key={hex}
                          className="h-2.5 w-2.5 rounded-full border border-white/15"
                          style={{ background: hex }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-0.5">
                      {item.sourceUrl && (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="打开来源网页"
                          aria-label="打开来源网页"
                          className="grid h-5 w-5 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        title="标注名称与标签"
                        aria-label="标注"
                        onClick={() => setEditing(item.id)}
                        className="grid h-5 w-5 place-items-center rounded-md text-muted transition hover:bg-fill-hover hover:text-ink"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="从资产库移除"
                        aria-label="移除"
                        onClick={() => {
                          void confirmAction({
                            title: "从资产库移除此项？",
                            description: "画布上已使用的副本仍会保留。",
                            confirmLabel: "移除",
                            destructive: true,
                          }).then((ok) => {
                            if (ok) repository.deleteAsset(item.id);
                          });
                        }}
                        className="grid h-5 w-5 place-items-center rounded-md text-muted transition hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

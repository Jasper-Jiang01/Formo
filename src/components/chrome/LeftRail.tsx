import {
  Bookmark,
  Box,
  Download,
  FileText,
  Hand,
  Image,
  LayoutGrid,
  Layers,
  MousePointer2,
  Palette,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useReactFlow } from "@xyflow/react";
import { useState } from "react";
import { AUX_KINDS, CORE_KINDS, NODE_META } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const KIND_ICON: Record<Kind, typeof Image> = {
  asset: Image,
  brief: FileText,
  palette: Palette,
  layout: LayoutGrid,
  style: Box,
  generate: Sparkles,
  edit: Pencil,
  export: Layers,
};

export function LeftRail() {
  const collections = useCanvasStore((s) => s.collections);
  const restore = useCanvasStore((s) => s.restoreCollection);
  const remove = useCanvasStore((s) => s.removeCollection);
  const importImages = useCanvasStore((s) => s.importImages);
  const { screenToFlowPosition } = useReactFlow();
  const center = () =>
    screenToFlowPosition({ x: window.innerWidth * 0.35, y: window.innerHeight * 0.28 });
  const [keyword, setKeyword] = useState("");
  const drawerOpen = useCanvasStore((s) => s.drawerOpen);
  const drawerTab = useCanvasStore((s) => s.drawerTab);
  const techniques = useCanvasStore((s) => s.techniques);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const setDrawerTab = useCanvasStore((s) => s.setDrawerTab);
  const addNode = useCanvasStore((s) => s.addNode);
  const applyTechnique = useCanvasStore((s) => s.applyTechnique);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const importRecipeFile = useCanvasStore((s) => s.importRecipeFile);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setToolMode = useCanvasStore((s) => s.setToolMode);

  const renderGroup = (title: string, kinds: Kind[]) => (
    <div className="mt-3.5">
      <div className="mb-1.5 px-1.5 text-[11px] font-medium tracking-wider text-muted uppercase">
        {title}
      </div>
      <div className="flex flex-col gap-0.5">
        {kinds.map((k) => {
          const meta = NODE_META[k];
          const Icon = KIND_ICON[k];
          return (
            <button
              key={k}
              onClick={() => addNode(k)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-fill-hover"
            >
              <span
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
                style={{
                  background: `color-mix(in srgb, ${meta.color} 15%, transparent)`,
                  color: meta.color,
                }}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink">{meta.label}</span>
                <span className="block truncate text-[11px] text-muted">{meta.tip}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* FLORA-style Vertical Floating Tool Rail */}
      <nav className="altera-glass fixed top-1/2 left-2.5 z-20 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-[20px] border border-line p-1">
        <Tooltip label="添加节点" side="right">
          <button
            onClick={() =>
              drawerOpen && drawerTab === "nodes"
                ? toggleDrawer(false)
                : toggleDrawer(true, "nodes")
            }
            aria-label="添加节点"
            className={`mb-0.5 grid h-10 w-10 place-items-center rounded-2xl transition ${
              drawerOpen && drawerTab === "nodes"
                ? "bg-primary text-primary-foreground ring-2 ring-primary/30"
                : "bg-primary text-primary-foreground hover:opacity-90"
            }`}
          >
            <Plus className="h-5 w-5 stroke-[2.2]" />
          </button>
        </Tooltip>

        <Tooltip label="新增参考图片" side="right">
          <button
            onClick={() => addNode("asset")}
            aria-label="新增参考图片"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Image className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <Tooltip label="新增容器情绪板" side="right">
          <button
            onClick={() => addNode("style")}
            aria-label="新增情绪板"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Sparkles className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <Tooltip label="我的技法卡 (Techniques)" side="right">
          <button
            onClick={() =>
              drawerOpen && drawerTab === "techniques"
                ? toggleDrawer(false)
                : toggleDrawer(true, "techniques")
            }
            aria-label="技法卡"
            className={`grid h-10 w-10 place-items-center rounded-2xl transition ${
              drawerOpen && drawerTab === "techniques"
                ? "bg-fill-selected text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Wand2 className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <span className="my-0.5 h-px w-5 bg-line" />

        <Tooltip label="选择模式" side="right">
          <button
            onClick={() => setToolMode("select")}
            aria-label="选择模式"
            className={`grid h-10 w-10 place-items-center rounded-2xl transition ${
              toolMode === "select"
                ? "bg-fill-selected text-ink"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <MousePointer2 className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <Tooltip label="平移画布" side="right">
          <button
            onClick={() => setToolMode("pan")}
            aria-label="平移画布"
            className={`grid h-10 w-10 place-items-center rounded-2xl transition ${
              toolMode === "pan"
                ? "bg-fill-selected text-ink"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Hand className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <span className="my-0.5 h-px w-5 bg-line" />

        <Tooltip label="导出 .altera.json 配方收藏" side="right">
          <button
            onClick={exportRecipe}
            aria-label="收藏配方"
            className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Bookmark className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>
      </nav>

      {/* Floating Node & Techniques Picker Popover */}
      {drawerOpen && (
        <aside className="altera-glass fixed top-1/2 left-[66px] z-30 max-h-[76vh] w-[292px] -translate-y-1/2 overflow-y-auto rounded-2xl border border-line p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-well p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDrawerTab("nodes")}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  drawerTab === "nodes"
                    ? "bg-surface-2 text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                添加节点
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab("techniques")}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  drawerTab === "techniques"
                    ? "bg-surface-2 text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                技法卡 ({techniques.length})
              </button>
            </div>
            <button
              onClick={() => toggleDrawer(false)}
              aria-label="关闭面板"
              className="grid h-7 w-7 place-items-center rounded-xl text-muted transition hover:bg-fill-hover hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {drawerTab === "nodes" ? (
            <>
              <label className="mt-3 block cursor-pointer rounded-lg border border-dashed border-line-strong p-2 text-center text-xs text-ink-2 hover:border-accent-bright">
                ＋ 批量导入参考图
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void importImages(Array.from(e.target.files || []), center());
                    e.target.value = "";
                  }}
                />
              </label>
              {collections.length > 0 && (
                <div className="mt-3 rounded-lg bg-well p-2 text-xs">
                  <p className="mb-2 font-medium text-ink-2">本机收藏 · {collections.length}</p>
                  <input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="搜索名称或标签"
                    className="mb-2 w-full rounded-md bg-surface p-2 text-ink"
                  />
                  <div className="max-h-44 overflow-auto">
                    {collections
                      .filter((c) =>
                        [c.name, ...(c.tags || [])]
                          .join(" ")
                          .toLowerCase()
                          .includes(keyword.toLowerCase()),
                      )
                      .map((c) => (
                        <div key={c.id} className="flex items-center gap-2 py-1">
                          <button
                            type="button"
                            title="添加副本到画布"
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            onClick={() => {
                              const { x, y } = center();
                              restore(c.id, x, y);
                            }}
                          >
                            <img
                              loading="lazy"
                              className="h-10 w-10 rounded-md object-cover"
                              src={c.items[0]?.image}
                              alt=""
                            />
                            <span className="truncate">
                              {c.name}
                              <br />
                              <span className="text-muted">
                                {c.board ? "情绪板 · " + c.items.length + " 张" : "参考图"} ·
                                加入画布
                              </span>
                            </span>
                          </button>
                          <button
                            className="text-muted hover:text-ink"
                            onClick={() => {
                              if (window.confirm("移除本机收藏？画布上的副本仍保留。"))
                                remove(c.id);
                            }}
                          >
                            移除
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
              {renderGroup("核心节点", CORE_KINDS)}
              {renderGroup("辅助节点", AUX_KINDS)}
              <div className="mt-3 rounded-xl border border-line bg-well/70 px-2.5 py-2 text-[11px] leading-relaxed text-muted">
                提示：画幅与排版骨架已内置在「探索」节点内；从任意节点右侧拖线松手可快捷创建兼容下游。
              </div>
            </>
          ) : (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => saveCurrentAsTechnique()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-accent-bright/40 bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent-bright transition hover:bg-accent/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  收藏当前探索
                </button>
                <Tooltip label="导入 .altera.json 配方" side="top">
                  <label className="grid h-8 w-8 cursor-pointer place-items-center rounded-xl border border-line bg-well text-ink-2 transition hover:border-line-strong hover:text-ink">
                    <Upload className="h-3.5 w-3.5" />
                    <input
                      type="file"
                      accept=".json,.altera.json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void importRecipeFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </Tooltip>
                <Tooltip label="导出脱敏 .altera.json" side="top">
                  <button
                    type="button"
                    onClick={exportRecipe}
                    aria-label="导出配方文件"
                    className="grid h-8 w-8 place-items-center rounded-xl border border-line bg-well text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              </div>

              {techniques.map((tech) => (
                <div
                  key={tech.id}
                  className="rounded-xl border border-line bg-well/80 p-2.5 transition hover:border-line-strong"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-ink">{tech.name}</span>
                    <span className="shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                      {tech.badge}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-[11px] leading-relaxed text-muted">
                    {tech.description}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {tech.colors.slice(0, 5).map((c) => (
                        <span
                          key={c}
                          className="h-3 w-3 rounded-full border border-white/15"
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => applyTechnique(tech.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" />
                      一键套用
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      )}
    </>
  );
}

import { AnimatePresence, m } from "motion/react";
import { useState } from "react";
import { ImportDialog, type ImportSelection } from "./ImportDialog.tsx";
import { CollectionList } from "./CollectionList.tsx";
import { NodePreviewCard } from "./NodePreviewCard.tsx";
import {
  Bookmark,
  Box,
  Orbit,
  Dices,
  Combine,
  Dna,
  Download,
  Frame,
  Images,
  Type,
  SquarePen,
  SlidersHorizontal,
  Search,
  Hand,
  Image,
  LayoutGrid,
  Layers,
  MousePointer2,
  Palette,
  Play,
  Plus,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useReactFlow } from "@xyflow/react";
import { AUX_KINDS, CORE_KINDS, NODE_META } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const KIND_ICON: Record<Kind, typeof Image> = {
  asset: Image,
  model3d: Box,
  mutation: Dices,
  material: Orbit,
  brief: Type,
  palette: Palette,
  dna: Dna,
  layout: LayoutGrid,
  style: Images,
  generate: Sparkles,
  mix: Combine,
  edit: SquarePen,
  series: Layers,
  mockup: Frame,
  export: Layers,
};

export function LeftRail({ starting = false, revealed = true }: { starting?: boolean; revealed?: boolean }) {
  const [selection, setSelection] = useState<ImportSelection | null>(null);
  const importImages = useCanvasStore((s) => s.importImages);
  const { screenToFlowPosition } = useReactFlow();
  const center = () =>
    screenToFlowPosition({ x: window.innerWidth * 0.35, y: window.innerHeight * 0.28 });
  const drawerOpen = useCanvasStore((s) => s.drawerOpen);
  const drawerTab = useCanvasStore((s) => s.drawerTab);
  const techniques = useCanvasStore((s) => s.techniques);
  const collectionCount = useCanvasStore((s) => s.collections.length);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const setDrawerTab = useCanvasStore((s) => s.setDrawerTab);
  const addNode = useCanvasStore((s) => s.addNode);
  const applyTechnique = useCanvasStore((s) => s.applyTechnique);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const importRecipeFile = useCanvasStore((s) => s.importRecipeFile);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const [hoveredKind, setHoveredKind] = useState<Kind | null>(null);

  const [query, setQuery] = useState("");
  const matches = (kind: Kind) =>
    [kind, NODE_META[kind].label, NODE_META[kind].tip]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  const renderGroup = (title: string, kinds: Kind[]) =>
    kinds.some(matches) && (
      <div className="mt-3.5">
        <div className="mb-1.5 px-1.5 text-[11px] font-medium tracking-wider text-muted uppercase">
          {title}
        </div>
        <div className="flex flex-col gap-0.5">
          {kinds.filter(matches).map((k, idx) => {
            const meta = NODE_META[k];

            const Icon = KIND_ICON[k];
            return (
              <m.div
                key={k}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: 0.2,
                  delay: Math.min(idx * 0.025, 0.16),
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="flex items-center gap-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    setHoveredKind(null);
                    setQuery("");
                    addNode(k);
                  }}
                  onMouseEnter={() => setHoveredKind(k)}
                  onFocus={() => setHoveredKind(k)}
                  className={`group/item flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 text-left transition ${
                    hoveredKind === k ? "bg-fill-hover" : "hover:bg-fill-hover"
                  }`}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-2 group-hover/item:text-ink">
                    <Icon size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{meta.label}</span>
                    <span className="block truncate text-xs text-muted">{meta.tip}</span>
                  </span>
                </button>
                {["asset", "brief", "style", "generate", "palette", "layout"].includes(k) && (
                  <button
                    type="button"
                    aria-label={"添加并设置" + meta.label}
                    title={"添加并设置" + meta.label}
                    className="grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-fill-hover hover:text-ink"
                    onClick={() => {
                      setHoveredKind(null);
                      setQuery("");
                      const id = addNode(k);
                      useCanvasStore.getState().openEditor(id);
                    }}
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                )}
              </m.div>
            );
          })}
        </div>
      </div>
    );

  return (
    <>
      {selection && (
        <ImportDialog
          selection={selection}
          onClose={() => setSelection(null)}
          onImport={(item) => {
            toggleDrawer(false);
            if (item.type === "images") void importImages(item.files, center());
            else void importRecipeFile(item.file);
          }}
        />
      )}
      {!starting && (
        <div className="pointer-events-none fixed top-1/2 left-2.5 lg:left-[26px] z-20 -translate-y-1/2">
          <m.nav
            initial={{ x: -84, opacity: 0 }}
            animate={revealed ? { x: 0, opacity: 1 } : { x: -84, opacity: 0 }}
            transition={{ duration: 0.52, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="studio-rail altera-glass pointer-events-auto flex flex-col items-center gap-1 rounded-[20px] border border-line p-1.5"
          >
          <Tooltip label="添加节点" side="right">
            <m.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() =>
                drawerOpen && drawerTab === "nodes"
                  ? toggleDrawer(false)
                  : toggleDrawer(true, "nodes")
              }
              aria-label="添加节点"
              aria-expanded={drawerOpen && drawerTab === "nodes"}
              className={`mb-0.5 grid h-10 w-10 place-items-center rounded-2xl transition-colors ${
                drawerOpen && drawerTab === "nodes"
                  ? "bg-primary text-primary-foreground ring-2 ring-primary/30"
                  : "bg-primary text-primary-foreground hover:opacity-90"
              }`}
            >
              <m.span
                animate={{ rotate: drawerOpen && drawerTab === "nodes" ? 45 : 0 }}
                transition={{ type: "spring", stiffness: 460, damping: 28 }}
                className="grid place-items-center"
              >
                <Plus className="h-5 w-5 stroke-[2.2]" />
              </m.span>
            </m.button>
          </Tooltip>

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

          {(["edit", "asset", "style", "brief", "generate"] as const).map((kind) => {
            const Icon = KIND_ICON[kind];
            const label = {
              edit: "新增编辑副本",
              asset: "新增参考图片",
              style: "新增情绪板",
              brief: "新增需求",
              generate: "新增探索",
            }[kind];
            return (
              <Tooltip key={kind} label={label} side="right">
                <button
                  type="button"
                  aria-label={label}
                  onClick={() => addNode(kind)}
                  className="grid size-10 place-items-center rounded-xl text-ink-2 hover:bg-fill-hover hover:text-ink"
                >
                  <Icon size={18} />
                </button>
              </Tooltip>
            );
          })}
          <span className="my-1 h-px w-7 bg-line" />
          <Tooltip label="资产库 (跨项目沉淀)" side="right">
            <button
              onClick={() =>
                drawerOpen && drawerTab === "assets"
                  ? toggleDrawer(false)
                  : toggleDrawer(true, "assets")
              }
              aria-label="资产库"
              className={`relative grid h-10 w-10 place-items-center rounded-2xl transition ${
                drawerOpen && drawerTab === "assets"
                  ? "bg-fill-selected text-accent-bright"
                  : "text-ink-2 hover:bg-fill-hover hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-[18px] w-[18px]" />
              {collectionCount > 0 && (
                <span className="absolute top-1.5 right-1.5 grid min-w-3.5 place-items-center rounded-full bg-primary px-1 text-[9px] leading-3.5 font-semibold text-primary-foreground">
                  {collectionCount > 99 ? "99+" : collectionCount}
                </span>
              )}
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

          <Tooltip label="导出 .altera.json 配方收藏" side="right">
            <button
              onClick={exportRecipe}
              aria-label="收藏配方"
              className="grid h-10 w-10 place-items-center rounded-2xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <Bookmark className="h-[18px] w-[18px]" />
            </button>
          </Tooltip>
          </m.nav>
        </div>
      )}

      {/* Floating Node & Techniques Picker Popover */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="pointer-events-none fixed top-1/2 left-[74px] lg:left-[98px] z-30 -translate-y-1/2">
            <m.aside
              key="left-rail-drawer"
              initial={{ opacity: 0, x: -16, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -12, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.7 }}
              onMouseLeave={() => setHoveredKind(null)}
              className={`altera-glass pointer-events-auto max-h-[min(86dvh,920px)] max-w-[calc(100vw-82px)] origin-left overflow-y-auto rounded-[20px] border border-line p-4 transition-[width] ${
                drawerTab === "assets" ? "w-[436px]" : "w-[384px]"
              }`}
            >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 rounded-xl bg-well p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setDrawerTab("nodes")}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    drawerTab === "nodes"
                      ? "bg-surface-2 text-ink shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  节点
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab("assets")}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    drawerTab === "assets"
                      ? "bg-surface-2 text-ink shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  资产库{collectionCount > 0 ? ` (${collectionCount})` : ""}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab("techniques")}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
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
                <label className="mt-4 flex items-center gap-2 rounded-xl bg-well border border-line px-4 py-3 text-sm">
                  <Search size={16} className="text-muted" />
                  <input
                    type="search"
                    className="min-w-0 flex-1 outline-none"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="搜索节点"
                    placeholder="搜索节点…"
                  />
                </label>
                <label className="mt-3 block cursor-pointer rounded-lg border border-dashed border-line-strong p-2 text-center text-xs text-ink-2 hover:border-accent-bright">
                  ＋ 批量导入参考图
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length) setSelection({ type: "images", files });
                      e.target.value = "";
                    }}
                  />
                </label>
                {![...CORE_KINDS, ...AUX_KINDS].some(matches) && (
                  <p className="py-6 text-center text-sm text-muted">没有匹配的节点</p>
                )}
                {renderGroup("核心节点", CORE_KINDS)}
                {renderGroup("辅助节点", AUX_KINDS)}
                <div className="mt-3 rounded-xl border border-line bg-well/70 px-2.5 py-2 text-[11px] leading-relaxed text-muted">
                  提示：画幅与排版骨架已内置在「探索」节点内；从任意节点右侧拖线松手可快捷创建兼容下游。
                </div>
              </>
            ) : drawerTab === "assets" ? (
              <CollectionList center={center} />
            ) : (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => saveCurrentAsTechnique()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition hover:opacity-90"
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
                        aria-label="导入配方文件"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setSelection({ type: "recipe", file: f });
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
                    {tech.styleRefs && tech.styleRefs.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5">
                        {tech.styleRefs.slice(0, 4).map((ref, idx) => (
                          <img
                            key={idx}
                            src={ref.image}
                            alt=""
                            className="h-9 w-9 rounded-lg border border-line object-cover"
                          />
                        ))}
                      </div>
                    )}
                    {tech.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {tech.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-surface-2/80 px-1.5 py-0.5 text-[10px] text-ink-2"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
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
            </m.aside>
          </div>
        )}
      </AnimatePresence>
      {drawerOpen && drawerTab === "nodes" && hoveredKind && <NodePreviewCard kind={hoveredKind} />}
    </>
  );
}

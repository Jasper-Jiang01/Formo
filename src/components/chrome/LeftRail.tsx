import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { AnimatePresence, m } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { ImportDialog, type ImportSelection } from "./ImportDialog.tsx";
import { CollectionList } from "./CollectionList.tsx";
import { NodePreviewCard } from "./NodePreviewCard.tsx";
import "./rail-motion.css";
import {
  Bookmark,
  ChevronDown,
  Ellipsis,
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
import { ADD_GROUPS, DESKTOP_ADD_GROUPS, DESKTOP_ACTIONS, DESKTOP_TOOLS, compatibleDownstream, addEntryMeta, entryCopy, type AddEntry } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

const KIND_ICON: Record<AddEntry, typeof Image> = {
  inspiration: Wand2,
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
  mockup: Frame,
  export: Layers,
};

export function LeftRail({ starting = false, revealed = true }: { starting?: boolean; revealed?: boolean }) {
  const desktop = useDesktopCanvas();
  const shortcuts = desktop
    ? (["asset", "brief", "style", "palette", "generate", "mix"] as const)
    : (["asset", "style", "brief", "palette", "generate", "mix"] as const);
  const nodeLabel = (kind: AddEntry) => entryCopy(kind, desktop).label;
  const [toolsOpen, setToolsOpen] = useState(false);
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
  const [preview, setPreview] = useState<{ kind: Kind; row: HTMLDivElement } | null>(null);

  const tabOrder: Record<"nodes" | "assets" | "techniques", number> = {
    nodes: 0,
    assets: 1,
    techniques: 2,
  };
  const prevTabRef = useRef(drawerTab);
  const [tabDir, setTabDir] = useState(1);
  const handleSwitchTab = (next: "nodes" | "assets" | "techniques") => {
    if (next === drawerTab) return;
    setTabDir(tabOrder[next] >= tabOrder[prevTabRef.current] ? 1 : -1);
    prevTabRef.current = next;
    setPreview(null);
    setDrawerTab(next);
  };
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabIndicator, setTabIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    if (!drawerOpen) {
      setTabIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      prevTabRef.current = drawerTab;
      return;
    }
    if (drawerTab !== prevTabRef.current) {
      setTabDir(tabOrder[drawerTab] >= tabOrder[prevTabRef.current] ? 1 : -1);
      prevTabRef.current = drawerTab;
    }
    const el = tabBtnRefs.current[drawerTab];
    if (!el) return;
    setTabIndicator((prev) => ({
      left: el.offsetLeft,
      width: el.offsetWidth,
      ready: prev.width > 0 && prev.ready ? true : prev.width > 0,
    }));
  }, [drawerOpen, drawerTab, collectionCount, techniques.length]);

  const [query, setQuery] = useState("");
  const searching = Boolean(query.trim());
  const groups = desktop ? DESKTOP_ADD_GROUPS : ADD_GROUPS;
  const matches = (kind: AddEntry) =>
    [kind, nodeLabel(kind), entryCopy(kind, desktop).tip, addEntryMeta(kind).label, addEntryMeta(kind).tip]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  const renderGroup = (title: string, kinds: AddEntry[]) =>
    kinds.some(matches) && (
      <div key={title} className={desktop ? "mt-2.5" : "mt-3.5"}>
        {title && <div className="mb-1.5 px-1.5 text-[11px] font-medium tracking-wider text-muted uppercase">
          {title}
        </div>}
        <div className="flex flex-col gap-0.5">
          {kinds.filter(matches).map((k) => {
            const meta = entryCopy(k, desktop);

            const Icon = KIND_ICON[k];
            return (
              <div
                key={k}
                onMouseEnter={(event) => setPreview(k === "inspiration" ? null : { kind: k, row: event.currentTarget })}
                onMouseLeave={() => setPreview(null)}
                onFocus={(event) => setPreview(k === "inspiration" ? null : { kind: k, row: event.currentTarget })}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setPreview(null);
                }}
                className={`flex items-center gap-1 rounded-xl transition-colors ${
                  preview?.kind === k ? "bg-fill-hover" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setQuery("");
                    setToolsOpen(false);
                    if (desktop && DESKTOP_ACTIONS.includes(k) && k !== "inspiration") {
                      const state = useCanvasStore.getState();
                      const source = !starting && state.selectedIds.length === 1
                        ? state.nodes.find((n) => n.id === state.selectedIds[0]) : undefined;
                      if (source && (k === "mutation" || k === "material" || k === "dna") &&
                          compatibleDownstream(source.kind).includes(k)) {
                        if (k === "dna") state.addNodeConnected(source.id, k, source.x + source.width + 80, source.y);
                        else state.createFromSources(k, [source.id]);
                        return;
                      }
                      if (k === "dna") {
                        addNode("style");
                        state.showToast("添加参考图后，点击「分析风格」或「提取风格」");
                        return;
                      }
                    }
                    addNode(k, undefined, undefined, desktop && starting ? "desktop" : starting);
                  }}
                  className="group/item flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 text-left lg:py-1.5"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-node-chip text-node-ink-2 group-hover/item:text-node-ink">
                    <Icon size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{nodeLabel(k)}</span>
                    <span className="block truncate text-xs text-muted">{meta.tip}</span>
                  </span>
                </button>
                {["asset", "brief", "style", "generate", "palette", "layout"].includes(k) && (
                  <button
                    type="button"
                    aria-label={"添加并设置" + nodeLabel(k)}
                    title={"添加并设置" + nodeLabel(k)}
                    className="grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-fill-hover hover:text-ink"
                    onClick={() => {
                      setPreview(null);
                      setQuery("");
                      const id = addNode(k, undefined, undefined, desktop && starting ? "desktop" : starting);
                      useCanvasStore.getState().openEditor(id);
                    }}
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                )}
              </div>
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
            aria-label="画布工具"
            className="studio-rail altera-glass pointer-events-auto flex max-h-[calc(100dvh-148px)] flex-col items-center gap-1 overflow-y-auto rounded-[24px] border border-node-border/80 p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:max-h-[calc(100dvh-232px)]"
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
              className={`mb-0.5 grid h-10 w-10 place-items-center rounded-[13px] transition-colors ${
                drawerOpen && drawerTab === "nodes"
                  ? "bg-primary text-primary-foreground ring-2 ring-node-selected/50"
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
              className={`grid h-10 w-10 place-items-center rounded-[13px] transition ${
                toolMode === "select"
                  ? "bg-fill-selected text-node-accent"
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
              className={`grid h-10 w-10 place-items-center rounded-[13px] transition ${
                toolMode === "pan"
                  ? "bg-fill-selected text-node-accent"
                  : "text-ink-2 hover:bg-fill-hover hover:text-ink"
              }`}
            >
              <Hand className="h-[18px] w-[18px]" />
            </button>
          </Tooltip>

          <span className="my-0.5 h-px w-5 bg-line" />

          {shortcuts.map((kind) => {
            const Icon = KIND_ICON[kind];
            const label = {
              asset: "新增主图",
              style: "新增参考",
              brief: "新增需求",
              palette: "新增配色",
              generate: "新增探索",
              mix: "新增混搭",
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
          <div className="pointer-events-none fixed top-[68px] left-[74px] z-30 lg:top-[84px] lg:left-[90px]">
            <m.aside
              key="left-rail-drawer"
              initial={{ opacity: 0, x: -16, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -12, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.7 }}
              className="altera-glass pointer-events-auto relative max-h-[min(calc(100dvh-84px),860px)] w-[408px] max-w-[calc(100vw-86px)] origin-top-left overflow-x-hidden overflow-y-auto rounded-[28px] border-[1.5px] border-node-border p-4 lg:max-h-[min(calc(100dvh-108px),860px)] lg:max-w-[calc(100vw-114px)]"
            >
            <div className="flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="左侧面板切换"
                className="relative flex items-center gap-0.5 rounded-full bg-well p-1 text-xs"
              >
                {tabIndicator.width > 0 && (
                  <span
                    aria-hidden="true"
                    style={{
                      transform: `translate3d(${tabIndicator.left}px, 0, 0)`,
                      width: tabIndicator.width,
                    }}
                    className={`pointer-events-none absolute top-1 bottom-1 left-0 z-0 rounded-full bg-node-chip shadow-sm will-change-transform ${
                      tabIndicator.ready
                        ? "transition-[transform,width] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                        : ""
                    }`}
                  />
                )}
                {(
                  [
                    { id: "nodes" as const, label: "节点" },
                    {
                      id: "assets" as const,
                      label: `资产库${collectionCount > 0 ? ` (${collectionCount})` : ""}`,
                    },
                    { id: "techniques" as const, label: `技法卡 (${techniques.length})` },
                  ] as const
                ).map((tab) => {
                  const active = drawerTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        tabBtnRefs.current[tab.id] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSwitchTab(tab.id)}
                      className={`relative z-10 rounded-full px-3 py-1 font-medium transition-colors duration-200 active:scale-[0.97] ${
                        active ? "text-node-ink" : "text-muted hover:text-ink"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => toggleDrawer(false)}
                aria-label="关闭面板"
                className="grid h-8 w-8 place-items-center rounded-full bg-node-chip text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="relative overflow-x-hidden">
              <div
                key={drawerTab}
                className={
                  tabIndicator.ready
                    ? tabDir > 0
                      ? "rail-tab-slide-right"
                      : "rail-tab-slide-left"
                    : ""
                }
              >
            {drawerTab === "nodes" ? (
              <>
                <div className="lg:mt-3 lg:flex lg:items-center lg:gap-2">
                <label className="mt-4 flex items-center gap-2 rounded-xl bg-well border border-line px-4 py-3 text-sm lg:mt-0 lg:h-10 lg:min-w-0 lg:flex-1 lg:px-3 lg:focus-within:border-line-strong">
                  <Search size={16} className="text-muted" />
                  <input
                    type="search"
                    className="min-w-0 flex-1 outline-none"
                    value={query}
                    onChange={(e) => { setPreview(null); setQuery(e.target.value); }}
                    aria-label="搜索节点"
                    placeholder={desktop ? "搜索节点和工具" : "搜索节点…"}
                  />
                </label>
                <label title="批量导入参考图" className="mt-3 block cursor-pointer rounded-lg border border-dashed border-line-strong p-2 text-center text-xs text-ink-2 hover:border-accent-bright lg:mt-0 lg:flex lg:h-10 lg:items-center lg:gap-1.5 lg:rounded-xl lg:border-solid lg:border-line lg:px-3 lg:hover:bg-fill-hover">
                  <Upload size={14} className="hidden lg:inline"/><span className="hidden lg:inline">导入参考图</span>
                  <span className="lg:hidden">＋ 批量导入参考图</span>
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
                </div>
                {groups.map(({ title, items }) => renderGroup(title, items))}
                {desktop && (searching ? (
                  <>
                    {renderGroup("更多工具", DESKTOP_TOOLS)}
                    {renderGroup("快捷操作", DESKTOP_ACTIONS)}
                  </>
                ) : (
                  <div className="mt-2.5 border-t border-line pt-1.5">
                    <button type="button" aria-expanded={toolsOpen}
                      onClick={(e) => {
                        const section = e.currentTarget.parentElement;
                        setToolsOpen(!toolsOpen);
                        if (!toolsOpen) requestAnimationFrame(() => section?.scrollIntoView({ block: "nearest" }));
                      }}
                      className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2 text-sm text-ink-2 hover:bg-fill-hover hover:text-ink">
                      <Ellipsis size={18} className="mx-[11px]"/>更多工具
                      <span className="ml-auto text-xs text-muted">3D 模型 · 样机</span>
                      <ChevronDown size={15} className={`transition-transform ${toolsOpen ? "rotate-180" : ""}`} />
                    </button>
                    {toolsOpen && renderGroup("", DESKTOP_TOOLS)}
                  </div>
                ))}
                {!groups.some((group) => group.items.some(matches)) &&
                  !(desktop && [...DESKTOP_ACTIONS, ...DESKTOP_TOOLS].some(matches)) && (
                  <p className="py-6 text-center text-sm text-muted">没有匹配的节点</p>
                )}
                {!searching && <p className="mt-2 px-2 text-[11px] leading-relaxed text-muted">
                  {desktop ? "选中图片可生成变体、换材质。拖出连线可查看下一步。" :
                    "选中主图可直接编辑或创建副本。从节点右侧拖线松手，查看可用的下一步。"}
                </p>}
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
                        onClick={() => applyTechnique(tech.id, starting && desktop)}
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
              </div>
            </div>
            </m.aside>
            <AnimatePresence>
              {desktop && drawerTab === "nodes" && preview && (
                <NodePreviewCard
                  {...preview}
                  label={nodeLabel(preview.kind)}
                  icon={KIND_ICON[preview.kind]}
                />
              )}
            </AnimatePresence>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

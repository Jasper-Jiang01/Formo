import { create } from "zustand";
import {
  analyzeImageWithVlm,
  generateDirectionsWithAi,
  loadAiConfig,
  saveAiConfig,
  type AiConfig,
} from "@core/aiClient.ts";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { connection, NODE_META } from "@core/graph.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import type { ArtworkSpec } from "@core/posterSvg.ts";
import { buildRecipeFile, downloadRecipeJson } from "@core/recipe.ts";
import type { CanvasEdge, CanvasNode, DirectionItem, Kind } from "@core/types.ts";

interface Snapshot {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

const LAYOUT_MAP: Record<string, ArtworkSpec["layout"]> = {
  大图沉浸: "hero",
  票面分区: "ticket",
  杂志分栏: "split",
  模块网格: "grid",
};

const CONCEPT_INFO: Record<ArtworkSpec["layout"], { name: string; rationale: string }> = {
  hero: { name: "氛围沉浸", rationale: "满版视觉放大情绪张力，标题聚焦中心" },
  ticket: { name: "票面秩序", rationale: "高对比分区强化时间地点，扫描高效" },
  split: { name: "杂志分栏", rationale: "左右图文平衡留白，克制且具阅读节奏" },
  grid: { name: "模块网格", rationale: "卡片块清晰拆解多要点，节奏明快" },
};

function createInitialGraph(): Snapshot {
  const dirA: ArtworkSpec = {
    layout: "hero",
    ratio: "3:4",
    bg: "#12162E",
    fg: "#F5F7FF",
    accent: "#8B74FF",
    colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "登月仪式感",
  };
  const dirB: ArtworkSpec = {
    layout: "ticket",
    ratio: "3:4",
    bg: "#FFF1DA",
    fg: "#211B19",
    accent: "#FF7749",
    colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "复古船票",
  };
  const dirC: ArtworkSpec = {
    layout: "split",
    ratio: "3:4",
    bg: "#102320",
    fg: "#E6FAF6",
    accent: "#14B8A6",
    colors: ["#0D1F1C", "#1B433B", "#14B8A6", "#6EE7D8", "#E6FAF6"],
    image: "/moon.png",
    title: "月球漫游",
    sub: "12 月 19 日 19:30 · 佘山天文台",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "夜空逃离",
  };

  const editArtwork: ArtworkSpec = {
    ...dirB,
    bg: dirA.bg,
    fg: dirA.fg,
    accent: dirA.accent,
    colors: dirA.colors,
    layerColors: {},
  };

  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "brief",
      x: 40,
      y: 36,
      width: 260,
      title: "月球漫游",
      text: "12 月 19 日 19:30 · 佘山天文台集合，给第一次参加观星的人设计报名卡，按钮写立即报名。",
      lockedCount: 5,
      idea: "登月仪式感",
      ideas: ["夜空逃离", "登月仪式感", "复古船票", "城市观星"],
    },
    {
      id: 2,
      kind: "asset",
      x: 40,
      y: 332,
      width: 260,
      name: "月夜摄影.jpg",
      image: "/moon.png",
      role: "作为主图",
    },
    {
      id: 3,
      kind: "style",
      x: 40,
      y: 656,
      width: 260,
      name: "星夜票集",
      images: ["/moon.png"],
      tags: ["暗调氛围", "高对比光影", "冷调情绪"],
      strength: "适中融合",
    },
    {
      id: 4,
      kind: "palette",
      x: 360,
      y: 158,
      width: 248,
      name: "月夜紫",
      colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
      lockColor: "#6247EF",
    },
    {
      id: 5,
      kind: "layout",
      x: 360,
      y: 382,
      width: 248,
      layouts: ["大图沉浸", "票面分区"],
      ratio: "3:4",
    },
    {
      id: 6,
      kind: "generate",
      x: 676,
      y: 52,
      width: 648,
      source: "3 个差异方向",
      note: "三版拉开氛围、信息秩序与杂志分栏差距",
      borrowIdx: 0,
      keepIdx: 1,
      directions: [
        {
          id: "d-a",
          label: "A",
          concept: "氛围沉浸",
          rationale: "满版月夜摄影放大情绪张力，标题聚焦视觉中心",
          artwork: dirA,
        },
        {
          id: "d-b",
          label: "B",
          concept: "票面秩序",
          rationale: "高对比票根分区强化时间地点，信息扫描高效",
          artwork: dirB,
        },
        {
          id: "d-c",
          label: "C",
          concept: "杂志分栏",
          rationale: "左右图文分栏配松林冷绿，克制且具杂志感",
          artwork: dirC,
        },
      ],
    },
    {
      id: 7,
      kind: "edit",
      x: 1392,
      y: 52,
      width: 280,
      reason: "借用 A 的夜色，保留 B 的行程分区",
      verifiedCount: 5,
      artwork: editArtwork,
    },
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 6 },
    { from: 2, to: 6 },
    { from: 3, to: 6 },
    { from: 4, to: 6 },
    { from: 5, to: 6 },
    { from: 6, to: 7 },
  ];
  return { nodes, edges };
}

interface CanvasState {
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedIds: number[];
  pan: [number, number];
  scale: number;
  drawerOpen: boolean;
  editingNodeId: number | null;
  settingsOpen: boolean;
  aiConfig: AiConfig;
  theme: "dark" | "light";
  toolMode: "select" | "pan";
  toast: string | null;
  past: Snapshot[];
  future: Snapshot[];

  selectNode: (id: number | null, multi?: boolean) => void;
  setSelectedIds: (ids: number[]) => void;
  openEditor: (id: number) => void;
  closeEditor: () => void;
  setSettingsOpen: (open: boolean) => void;
  updateAiConfig: (cfg: AiConfig) => void;
  updateNode: (id: number, patch: Partial<CanvasNode>, toastMsg?: string) => void;
  duplicateNode: (id: number) => void;
  toggleTheme: () => void;
  setToolMode: (mode: "select" | "pan") => void;
  moveNode: (id: number, x: number, y: number) => void;
  moveNodesBatch: (updates: Array<{ id: number; x: number; y: number }>) => void;
  pushUndoSnapshot: () => void;
  connectNodes: (fromId: number, toId: number) => boolean;
  removeEdge: (fromId: number, toId: number) => void;
  setPan: (pan: [number, number]) => void;
  setViewportState: (pan: [number, number], scale: number) => void;
  zoomBy: (factor: number) => void;
  fitView: (vw: number, vh: number) => void;
  toggleDrawer: (open?: boolean) => void;
  showToast: (msg: string) => void;

  uploadAssetImage: (nodeId: number, file: File) => Promise<void>;
  toggleGene: (id: number) => void;
  selectIdea: (id: number, idea: string) => void;
  setMixSelection: (id: number, kind: "borrow" | "keep", idx: number) => void;
  decomposeAsset: (id: number) => Promise<void>;
  runExplore: (nodeId: number) => Promise<void>;
  adoptToEdit: (genNodeId: number, overrideIdx?: number) => void;
  branchDirection: (nodeId: number, dirIdx: number) => void;
  exportNodeImage: (nodeId: number, format: "png" | "svg") => Promise<void>;
  addNode: (kind: Kind, x?: number, y?: number) => void;
  quickExploreFromPrompt: (phrase: string) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  exportRecipe: () => void;
  resetExample: () => void;
}

const clone = <T,>(v: T): T => structuredClone(v);
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useCanvasStore = create<CanvasState>((set, get) => {
  const initial = createInitialGraph();

  const pushHistory = () => {
    const { nodes, edges, past } = get();
    return {
      past: [...past.slice(-39), { nodes: clone(nodes), edges: clone(edges) }],
      future: [] as Snapshot[],
    };
  };

  const notify = (msg: string) => {
    clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = setTimeout(() => set({ toast: null }), 3400);
  };

  return {
    projectName: "月球漫游",
    nodes: initial.nodes,
    edges: initial.edges,
    selectedIds: [6],
    pan: [64, 48],
    scale: 0.72,
    drawerOpen: false,
    editingNodeId: null,
    settingsOpen: false,
    aiConfig: loadAiConfig(),
    theme: "dark",
    toolMode: "select",
    toast: null,
    past: [],
    future: [],

    selectNode: (id, multi = false) =>
      set((s) => {
        if (id === null) return { selectedIds: [] };
        if (!multi) return { selectedIds: [id] };
        return {
          selectedIds: s.selectedIds.includes(id)
            ? s.selectedIds.filter((i) => i !== id)
            : [...s.selectedIds, id],
        };
      }),

    setSelectedIds: (ids) =>
      set((s) => {
        if (
          s.selectedIds.length === ids.length &&
          s.selectedIds.every((id, i) => id === ids[i])
        ) {
          return s;
        }
        return { selectedIds: ids };
      }),

    openEditor: (id) => set({ editingNodeId: id, selectedIds: [id] }),

    closeEditor: () => set({ editingNodeId: null }),

    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    updateAiConfig: (cfg) => {
      saveAiConfig(cfg);
      set({ aiConfig: cfg });
      notify(cfg.enabled ? `已启用 BYOK 模型（${cfg.model}）` : "已切换为纯本地零成本模式");
    },

    updateNode: (id, patch, toastMsg) => {
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      }));
      if (toastMsg) notify(toastMsg);
    },

    duplicateNode: (id) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id);
      if (!target) return;
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const copy: CanvasNode = {
        ...clone(target),
        id: newId,
        x: target.x + 36,
        y: target.y + 42,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, copy],
        selectedIds: [newId],
      });
      notify(`已复制「${NODE_META[target.kind].label}」节点`);
    },

    toggleTheme: () =>
      set((s) => {
        const next = s.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        document.documentElement.classList.toggle("dark", next === "dark");
        return { theme: next };
      }),

    setToolMode: (toolMode) => set({ toolMode }),

    moveNode: (id, x, y) =>
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      })),

    moveNodesBatch: (updates) => {
      if (!updates.length) return;
      const map = new Map(updates.map((u) => [u.id, u]));
      set((s) => ({
        nodes: s.nodes.map((n) => {
          const u = map.get(n.id);
          return u ? { ...n, x: Math.round(u.x), y: Math.round(u.y) } : n;
        }),
      }));
    },

    pushUndoSnapshot: () => set(() => pushHistory()),

    connectNodes: (fromId, toId) => {
      const { nodes, edges } = get();
      const check = connection(nodes, edges, fromId, toId);
      if ("error" in check && check.error) {
        notify(check.error);
        return false;
      }
      const nextEdges = check.replace
        ? edges.filter((e) => !(e.from === check.replace!.from && e.to === check.replace!.to))
        : [...edges];
      nextEdges.push({ from: fromId, to: toId });
      set({
        ...pushHistory(),
        edges: nextEdges,
      });
      const fromNode = nodes.find((n) => n.id === fromId);
      const toNode = nodes.find((n) => n.id === toId);
      if (fromNode && toNode) {
        notify(`已连接「${NODE_META[fromNode.kind].label}」→「${NODE_META[toNode.kind].label}」`);
      }
      return true;
    },

    removeEdge: (fromId, toId) => {
      const { edges } = get();
      if (!edges.some((e) => e.from === fromId && e.to === toId)) return;
      set({
        ...pushHistory(),
        edges: edges.filter((e) => !(e.from === fromId && e.to === toId)),
      });
      notify("已断开连线（⌘Z 可撤销）");
    },

    setPan: (pan) => set({ pan }),

    setViewportState: (pan, scale) => set({ pan, scale }),

    zoomBy: (factor) =>
      set((s) => ({
        scale: Math.min(2.2, Math.max(0.25, Number((s.scale * factor).toFixed(3)))),
      })),

    fitView: (vw, vh) => {
      const { nodes } = get();
      if (!nodes.length) return set({ pan: [0, 0], scale: 1 });
      const topReserve = 84;
      const bottomReserve = 122;
      const leftReserve = 84;
      const rightReserve = 36;
      const minX = Math.min(...nodes.map((n) => n.x));
      const minY = Math.min(...nodes.map((n) => n.y)) - 44;
      const maxX = Math.max(...nodes.map((n) => n.x + n.width));
      const maxY = Math.max(
        ...nodes.map((n) => n.y + (n.kind === "generate" ? 420 : n.kind === "edit" ? 380 : 260)),
      );
      const w = Math.max(300, maxX - minX);
      const h = Math.max(300, maxY - minY);
      const availW = Math.max(240, vw - leftReserve - rightReserve);
      const availH = Math.max(240, vh - topReserve - bottomReserve);
      const scale = Math.max(0.28, Math.min(1.0, availW / w, availH / h));
      const pan: [number, number] = [
        leftReserve + (availW - w * scale) / 2 - minX * scale,
        topReserve + (availH - h * scale) / 2 - minY * scale,
      ];
      set({ pan, scale });
    },

    toggleDrawer: (open) => set((s) => ({ drawerOpen: open ?? !s.drawerOpen })),

    showToast: notify,

    uploadAssetImage: async (nodeId, file) => {
      try {
        notify("正在解析图片色彩与视觉基因…");
        const analyzed = await analyzeImageSource(file);
        set((s) => ({
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  name: analyzed.name,
                  image: analyzed.dataUrl,
                  analyzedColors: analyzed.colors,
                  analyzedLock: analyzed.lockColor,
                  analyzedPaletteName: analyzed.paletteName,
                  analyzedRatio: analyzed.ratio,
                  analyzedLayouts: analyzed.layouts,
                  analyzedMoodTags: analyzed.moodTags,
                }
              : n,
          ),
        }));
        notify(`已上传「${analyzed.name}」并提取 5 色阶，可点击「拆解基因卡」或「结合灵感生成」`);
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片读取失败");
      }
    },

    toggleGene: (id) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextDisabled = !target.disabled;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, disabled: nextDisabled } : n)),
      }));
      notify(
        nextDisabled
          ? `已暂停「${NODE_META[target.kind].label}」基因卡`
          : `已勾选「${NODE_META[target.kind].label}」参与探索`,
      );
    },

    selectIdea: (id, idea) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextIdea = target.idea === idea ? "" : idea;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, idea: nextIdea } : n)),
      }));
      notify(nextIdea ? `已选用创意切入点「${nextIdea}」` : "已取消创意切入点");
    },

    setMixSelection: (id, kind, idx) =>
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === id ? (kind === "borrow" ? { ...n, borrowIdx: idx } : { ...n, keepIdx: idx }) : n,
        ),
      })),

    decomposeAsset: async (id) => {
      const { nodes, edges } = get();
      const asset = nodes.find((n) => n.id === id);
      if (!asset?.image) return notify("请先上传一张参考图");

      let colors = asset.analyzedColors;
      let lockColor = asset.analyzedLock;
      let paletteName = asset.analyzedPaletteName;
      let ratio = asset.analyzedRatio;
      let layouts = asset.analyzedLayouts;
      let moodTags = asset.analyzedMoodTags;

      if (!colors?.length) {
        try {
          const analyzed = await analyzeImageSource(asset.image, asset.name || "参考图.png");
          colors = analyzed.colors;
          lockColor = analyzed.lockColor;
          paletteName = analyzed.paletteName;
          ratio = analyzed.ratio;
          layouts = analyzed.layouts;
          moodTags = analyzed.moodTags;
        } catch {
          colors = ["#040819", "#0C1646", "#1A2677", "#363A9A", "#4858D7"];
          lockColor = "#4858D7";
          paletteName = "深邃夜色";
          ratio = "3:4";
          layouts = ["大图沉浸", "票面分区"];
          moodTags = ["暗调氛围", "柔和过渡", "冷调情绪"];
        }
      }

      // Optional BYOK VLM enhancement (gracefully falls back to local OKLab if disabled/unreachable)
      const cfg = get().aiConfig;
      let usedVlm = false;
      if (cfg.enabled && asset.image) {
        notify("正在调用视觉模型拆解参考图基因…");
        const vlm = await analyzeImageWithVlm(asset.image, cfg);
        if (vlm) {
          if (vlm.paletteName) paletteName = vlm.paletteName;
          if (vlm.layouts?.length) layouts = vlm.layouts;
          if (vlm.moodTags?.length) moodTags = vlm.moodTags;
          usedVlm = true;
        }
      }

      const existingOf = (k: Kind) =>
        edges
          .filter((e) => e.from === asset.id)
          .map((e) => nodes.find((n) => n.id === e.to))
          .find((t) => t?.kind === k);

      const bottomY = Math.max(...nodes.map((n) => n.y + (n.kind === "generate" ? 460 : 280))) + 44;
      let nextNodes = [...nodes];
      let nextEdges = [...edges];
      let nextId = Math.max(0, ...nextNodes.map((n) => n.id)) + 1;

      const upsert = (k: Kind, x: number, patch: Partial<CanvasNode>): number => {
        const found = existingOf(k);
        if (found) {
          nextNodes = nextNodes.map((n) =>
            n.id === found.id ? { ...n, ...patch, disabled: false } : n,
          );
          return found.id;
        }
        const nid = nextId++;
        nextNodes.push({ id: nid, kind: k, x, y: bottomY, width: k === "style" ? 260 : 248, ...patch });
        nextEdges.push({ from: asset.id, to: nid });
        return nid;
      };

      const id1 = upsert("palette", asset.x + 20, { name: paletteName, colors, lockColor });
      const id2 = upsert("layout", asset.x + 296, { layouts, ratio });
      const id3 = upsert("style", asset.x + 572, {
        name: `${(asset.name || "参考图").replace(/\.[^.]+$/, "")} · 风格`,
        images: [asset.image],
        tags: moodTags,
        strength: "适中融合",
      });

      set({
        ...pushHistory(),
        nodes: nextNodes,
        edges: nextEdges,
        selectedIds: [id1, id2, id3],
      });
      notify(
        usedVlm
          ? "视觉模型已完成拆解：3 张基因卡（配色 · 排版 · 情绪板）"
          : "已基于本地算法拆解为 3 张基因卡（配色 · 排版 · 情绪板）",
      );
    },

    runExplore: async (nodeId) => {
      const { nodes, edges, aiConfig } = get();
      const gen = nodes.find((n) => n.id === nodeId);
      if (!gen) return;

      const upstream = edges
        .filter((e) => e.to === nodeId)
        .map((e) => nodes.find((n) => n.id === e.from))
        .filter((n): n is CanvasNode => Boolean(n && !n.disabled));

      const brief = upstream.find((n) => n.kind === "brief") || nodes.find((n) => n.kind === "brief");
      const asset = upstream.find((n) => n.kind === "asset" && n.image) || nodes.find((n) => n.kind === "asset" && n.image);
      const pal = upstream.find((n) => n.kind === "palette");
      const lay = upstream.find((n) => n.kind === "layout");
      const style = upstream.find((n) => n.kind === "style");

      const baseColors =
        pal?.colors?.length
          ? pal.colors
          : asset?.analyzedColors?.length
            ? asset.analyzedColors
            : ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"];
      const accent = pal?.lockColor || asset?.analyzedLock || baseColors[2] || "#8B74FF";
      const ratio = lay?.ratio || asset?.analyzedRatio || "3:4";
      const chosenLayouts: ArtworkSpec["layout"][] = (lay?.layouts || ["大图沉浸", "票面分区", "杂志分栏"])
        .map((name) => LAYOUT_MAP[name] || "hero");
      const layoutSequence: ArtworkSpec["layout"][] = [
        chosenLayouts[0] || "hero",
        chosenLayouts[1] || "ticket",
        chosenLayouts[2] || (chosenLayouts[0] === "split" ? "grid" : "split"),
      ];

      const img = asset?.role === "仅参考特征" ? undefined : asset?.image;
      const title = brief?.title || "灵感探索主视觉";
      const sub = (brief?.text || "Altera Studio · 创意探索").slice(0, 28);
      const idea = brief?.idea || style?.tags?.[0] || "ALTERA STUDIO";

      const themeSets: { bg: string; fg: string; accent: string; colors: string[] }[] = [
        { bg: baseColors[0] || "#12162E", fg: "#F5F7FF", accent, colors: baseColors },
        { bg: baseColors[4] || "#FFF1DA", fg: baseColors[0] || "#18181B", accent, colors: baseColors },
        {
          bg: baseColors[1] || "#102320",
          fg: "#F4F7FA",
          accent: baseColors[3] || "#14B8A6",
          colors: baseColors,
        },
      ];

      const count = Math.max(1, Math.min(4, gen.directions?.length || 3));
      let aiDirs = null;
      if (aiConfig.enabled) {
        notify(`正在调用 ${aiConfig.model} 推演 ${count} 个差异方向…`);
        aiDirs = await generateDirectionsWithAi(
          {
            briefTitle: title,
            briefText: brief?.text || sub,
            idea,
            note: gen.note || "",
            moodTags: style?.tags || asset?.analyzedMoodTags || [],
            paletteName: pal?.name || asset?.analyzedPaletteName || "月夜紫",
          },
          count,
          aiConfig,
        );
      }

      const newDirs: DirectionItem[] = Array.from({ length: count }, (_, i) => {
        const ai = aiDirs?.[i];
        const layKey = ai?.layout || layoutSequence[i % layoutSequence.length]!;
        const th = themeSets[i % themeSets.length]!;
        const info = CONCEPT_INFO[layKey];
        return {
          id: `exp-${nodeId}-${i}-${Date.now()}`,
          label: "ABCD"[i] || "A",
          concept: ai?.concept || info.name,
          rationale:
            ai?.rationale ||
            `${info.rationale}${style?.tags?.[0] ? ` · 融入「${style.tags[0]}」` : ""}`,
          artwork: {
            layout: layKey,
            ratio,
            bg: th.bg,
            fg: th.fg,
            accent: ai?.accent || th.accent,
            colors: th.colors,
            image: img,
            title: ai?.title || title,
            sub: ai?.sub || sub,
            badge: ai?.badge || `NO. 0${i + 7}`,
            cta: ai?.cta || "立即报名",
            idea: ai?.idea || idea,
            layerColors: {},
          },
        };
      });

      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                directions: newDirs,
                borrowIdx: 0,
                keepIdx: Math.min(1, newDirs.length - 1),
                source: aiDirs
                  ? `AI 模型已推演 ${count} 个差异方向`
                  : `已结合${pal ? "配色+" : ""}${lay ? "排版+" : ""}${style ? "情绪板" : "参考图"}生成 ${count} 个方向`,
              }
            : n,
        ),
      }));
      notify(
        aiDirs
          ? `AI 模型已生成 ${count} 个差异化方向，点击任意方案可进入局部编辑`
          : `已结合上游参考与勾选基因卡，生成 ${count} 个差异方向`,
      );
    },

    adoptToEdit: (genNodeId, overrideIdx) => {
      const { nodes, edges } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      if (!gen?.directions?.length) return notify("请先生成至少一个方向");

      const borrowIdx = overrideIdx ?? gen.borrowIdx ?? 0;
      const keepIdx = overrideIdx ?? gen.keepIdx ?? 0;
      const colorDir = gen.directions[borrowIdx] || gen.directions[0]!;
      const layoutDir = gen.directions[keepIdx] || gen.directions[0]!;

      const composed: ArtworkSpec = {
        ...clone(layoutDir.artwork),
        bg: colorDir.artwork.bg,
        fg: colorDir.artwork.fg,
        accent: colorDir.artwork.accent,
        colors: clone(colorDir.artwork.colors),
        layerColors: {},
      };

      const reason =
        borrowIdx === keepIdx
          ? `采用方向 ${colorDir.label}（${colorDir.concept}）`
          : `借 ${colorDir.label} 的配色，留 ${layoutDir.label} 的版式`;

      const existingEdit = edges
        .filter((e) => e.from === gen.id)
        .map((e) => nodes.find((n) => n.id === e.to))
        .find((t) => t?.kind === "edit");

      if (existingEdit) {
        set((s) => ({
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            n.id === existingEdit.id ? { ...n, artwork: composed, reason } : n,
          ),
          selectedIds: [existingEdit.id],
          editingNodeId: existingEdit.id,
        }));
      } else {
        const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        const editNode: CanvasNode = {
          id: newId,
          kind: "edit",
          x: gen.x + gen.width + 68,
          y: gen.y,
          width: 280,
          reason,
          verifiedCount: 5,
          artwork: composed,
        };
        set({
          ...pushHistory(),
          nodes: [...nodes, editNode],
          edges: [...edges, { from: gen.id, to: newId }],
          selectedIds: [newId],
          editingNodeId: newId,
        });
      }
      notify(`已送入「编辑」节点（${reason}），可点选图层局部修改并导出 PNG`);
    },

    branchDirection: (nodeId, dirIdx) => {
      const { nodes, edges } = get();
      const parent = nodes.find((n) => n.id === nodeId);
      const dir = parent?.directions?.[dirIdx];
      if (!parent || !dir) return;
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const altLayout: ArtworkSpec["layout"] = dir.artwork.layout === "hero" ? "ticket" : "hero";
      const subDirs: DirectionItem[] = [
        {
          id: `b-${newId}-a`,
          label: "A",
          concept: `${dir.concept} · 克制`,
          rationale: `保留「${dir.concept}」构图，收紧对比度与色彩饱和`,
          artwork: {
            ...clone(dir.artwork),
            bg: "#121827",
            fg: "#F1F5F9",
            accent: "#60A5FA",
          },
        },
        {
          id: `b-${newId}-b`,
          label: "B",
          concept: `${dir.concept} · 撞色`,
          rationale: `延续 ${dir.label} 基因，强化主视觉层次与强调色`,
          artwork: {
            ...clone(dir.artwork),
            layout: altLayout,
            bg: "#1F171A",
            fg: "#FFF4EC",
            accent: "#FB923C",
          },
        },
      ];
      const child: CanvasNode = {
        id: newId,
        kind: "generate",
        x: parent.x,
        y: parent.y + 490,
        width: 472,
        source: `分支自 ${dir.label} · ${dir.concept}`,
        note: `基于 ${dir.label} 继续发散`,
        borrowIdx: 0,
        keepIdx: 1,
        directions: subDirs,
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, child],
        edges: [...edges, { from: parent.id, to: newId }],
        selectedIds: [newId],
      });
      notify(`已从方向 ${dir.label} 创建子分支，原方向保留在原位可对比`);
    },

    exportNodeImage: async (nodeId, format) => {
      const node = get().nodes.find((n) => n.id === nodeId);
      const artwork =
        node?.artwork || node?.directions?.[node.keepIdx ?? 0]?.artwork;
      if (!artwork) return notify("当前节点暂无可导出的画面");
      const baseName = (artwork.title || get().projectName || "altera-design").replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        "-",
      );
      try {
        if (format === "png") {
          await exportArtworkAsPng(artwork, baseName, 2);
          notify(`已导出高清 2× PNG 图片：${baseName}.png`);
        } else {
          await exportArtworkAsSvg(artwork, baseName);
          notify(`已导出可编辑矢量图：${baseName}.svg`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片导出失败");
      }
    },

    addNode: (kind, x, y) => {
      const { nodes } = get();
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const posX = x ?? 180 + (nodes.length % 4) * 60;
      const posY = y ?? 160 + (nodes.length % 3) * 50;
      const base: CanvasNode = {
        id,
        kind,
        x: posX,
        y: posY,
        width: kind === "generate" ? 472 : 260,
        ...(kind === "brief" && {
          title: "新创意需求",
          text: "输入一句想法，开始探索多个差异方向。",
          lockedCount: 0,
          ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
        }),
        ...(kind === "asset" && { name: "未上传参考", role: "作为主图" }),
        ...(kind === "palette" && {
          name: "月夜紫",
          colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
          lockColor: "#6247EF",
        }),
        ...(kind === "layout" && { layouts: ["大图沉浸", "票面分区"], ratio: "3:4" }),
        ...(kind === "style" && { name: "新情绪板", tags: ["极简留白"], strength: "适中融合" }),
        ...(kind === "generate" && {
          source: "待探索",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        }),
        ...(kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, base],
        selectedIds: [id],
        drawerOpen: false,
      });
      notify(`已添加「${NODE_META[kind].label}」节点`);
    },

    quickExploreFromPrompt: (phrase) => {
      const clean = phrase.trim();
      if (!clean) return;
      const { nodes, edges, selectedIds } = get();
      const activeNode =
        selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

      // Context-aware AI bar: act directly on the selected node when applicable!
      if (activeNode?.kind === "edit" && activeNode.artwork) {
        const colorWords: Record<string, string> = {
          橙: "#FF7749",
          紫: "#8B74FF",
          蓝: "#3B82F6",
          青: "#14B8A6",
          绿: "#10B981",
          红: "#EF4444",
          粉: "#F472B6",
          黄: "#FACC15",
          白: "#FFFFFF",
          黑: "#111217",
        };
        const hex = clean.match(/#[0-9a-f]{6}/i)?.[0] || Object.entries(colorWords).find(([w]) => clean.includes(w))?.[1];
        const quoted = clean.match(/[「“"【](.+?)[」”"】]/)?.[1];
        const layer = clean.includes("标题") ? "title" : clean.includes("背景") || clean.includes("底色") ? "bg" : "cta";
        const nextArt = clone(activeNode.artwork);
        if (hex) nextArt.layerColors = { ...(nextArt.layerColors || {}), [layer]: hex };
        if (quoted && layer !== "bg") nextArt[layer] = quoted.slice(0, 32);
        if (hex || quoted) {
          set((s) => ({
            ...pushHistory(),
            nodes: s.nodes.map((n) =>
              n.id === activeNode.id ? { ...n, artwork: nextArt, reason: `AI 局部微调：${clean}` } : n,
            ),
          }));
          notify(`已直接微调「编辑」节点：${clean}`);
          return;
        }
      }
      if (activeNode?.kind === "generate") {
        set((s) => ({
          ...pushHistory(),
          nodes: s.nodes.map((n) => (n.id === activeNode.id ? { ...n, note: clean } : n)),
        }));
        get().runExplore(activeNode.id);
        return;
      }

      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const briefId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genId = briefId + 1;
      const existingAsset = nodes.find((n) => n.kind === "asset" && n.image);
      const briefNode: CanvasNode = {
        id: briefId,
        kind: "brief",
        x: maxRight + 80,
        y: 60,
        width: 260,
        title: clean.slice(0, 12),
        text: clean,
        lockedCount: 2,
        idea: "沉浸氛围",
        ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
      };
      const makeSpec = (
        layout: ArtworkSpec["layout"],
        bg: string,
        fg: string,
        accent: string,
      ): ArtworkSpec => ({
        layout,
        ratio: "3:4",
        bg,
        fg,
        accent,
        colors: [bg, accent, fg],
        image: existingAsset?.image,
        title: clean.slice(0, 10),
        sub: clean.slice(0, 26),
        badge: "NEW",
        cta: "立即查看",
        idea: "ALTERA STUDIO",
      });
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: maxRight + 400,
        y: 60,
        width: 648,
        source: "3 个新探索方向",
        note: clean,
        borrowIdx: 0,
        keepIdx: 1,
        directions: [
          {
            id: `q-${genId}-a`,
            label: "A",
            concept: "氛围沉浸",
            rationale: "暗调主视觉突出情绪张力，聚焦核心标题",
            artwork: makeSpec("hero", "#15182E", "#F4F6FF", "#8B74FF"),
          },
          {
            id: `q-${genId}-b`,
            label: "B",
            concept: "票面秩序",
            rationale: "高对比暖调分区，关键信息一目了然",
            artwork: makeSpec("ticket", "#FDF2E3", "#1F1917", "#FB923C"),
          },
          {
            id: `q-${genId}-c`,
            label: "C",
            concept: "杂志分栏",
            rationale: "左右不对称留白，呈现克制现代感",
            artwork: makeSpec("split", "#0F1D24", "#E6FAFF", "#22D3EE"),
          },
        ],
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, briefNode, genNode],
        edges: [...edges, { from: briefId, to: genId }],
        selectedIds: [genId],
      });
      notify("已基于你的想法生成 3 个差异方向");
    },

    deleteSelected: () => {
      const { selectedIds, nodes, edges } = get();
      if (!selectedIds.length) return;
      const del = new Set(selectedIds);
      set({
        ...pushHistory(),
        nodes: nodes.filter((n) => !del.has(n.id)),
        edges: edges.filter((e) => !del.has(e.from) && !del.has(e.to)),
        selectedIds: [],
      });
      notify(`已删除 ${selectedIds.length} 个节点（⌘Z 可撤销）`);
    },

    undo: () => {
      const { past, nodes, edges, future } = get();
      const prev = past.at(-1);
      if (!prev) return notify("没有更多撤销记录");
      set({
        nodes: prev.nodes,
        edges: prev.edges,
        past: past.slice(0, -1),
        future: [{ nodes: clone(nodes), edges: clone(edges) }, ...future],
        selectedIds: [],
      });
    },

    redo: () => {
      const { future, nodes, edges, past } = get();
      const next = future[0];
      if (!next) return notify("没有更多重做记录");
      set({
        nodes: next.nodes,
        edges: next.edges,
        past: [...past, { nodes: clone(nodes), edges: clone(edges) }],
        future: future.slice(1),
        selectedIds: [],
      });
    },

    exportRecipe: () => {
      const { projectName, nodes, edges } = get();
      const recipe = buildRecipeFile(projectName, nodes, edges);
      downloadRecipeJson(recipe);
      notify("已导出 .altera.json 配方文件（已脱敏私人文案与原图）");
    },

    resetExample: () => {
      const fresh = createInitialGraph();
      set({
        ...pushHistory(),
        nodes: fresh.nodes,
        edges: fresh.edges,
        selectedIds: [6],
      });
      notify("已重置为「月球漫游 · 3 方向示例」");
    },
  };
});

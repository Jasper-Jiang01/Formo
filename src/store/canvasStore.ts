import { create } from "zustand";
import { NODE_META } from "@core/graph.ts";
import { buildRecipeFile, downloadRecipeJson } from "@core/recipe.ts";
import type { CanvasEdge, CanvasNode, DirectionItem, Kind } from "@core/types.ts";

interface Snapshot {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

function createInitialGraph(): Snapshot {
  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "brief",
      x: 40,
      y: 36,
      width: 260,
      title: "月球漫游 · 第 07 期",
      text: "给第一次参加观星活动的人设计一张报名卡，12 月 19 日 19:30 在佘山天文台集合，按钮写立即报名。",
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
      y: 636,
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
      width: 640,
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
          accent: "#8B74FF",
          bg: "#12162E",
          fg: "#F5F7FF",
          layout: "hero",
          image: "/moon.png",
        },
        {
          id: "d-b",
          label: "B",
          concept: "票面秩序",
          rationale: "高对比票根分区强化时间地点，信息扫描高效",
          accent: "#FF7749",
          bg: "#FFF1DA",
          fg: "#211B19",
          layout: "ticket",
        },
        {
          id: "d-c",
          label: "C",
          concept: "杂志分栏",
          rationale: "左右图文分栏配松林冷绿，克制且具杂志感",
          accent: "#14B8A6",
          bg: "#102320",
          fg: "#E6FAF6",
          layout: "split",
          image: "/moon.png",
        },
      ],
    },
    {
      id: 7,
      kind: "edit",
      x: 1384,
      y: 52,
      width: 268,
      reason: "借用 A 的夜色，保留 B 的行程分区",
      verifiedCount: 5,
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
  toast: string | null;
  past: Snapshot[];
  future: Snapshot[];

  selectNode: (id: number | null, multi?: boolean) => void;
  moveNode: (id: number, x: number, y: number) => void;
  setPan: (pan: [number, number]) => void;
  zoomBy: (factor: number) => void;
  fitView: (vw: number, vh: number) => void;
  toggleDrawer: (open?: boolean) => void;
  showToast: (msg: string) => void;

  toggleGene: (id: number) => void;
  selectIdea: (id: number, idea: string) => void;
  setMixSelection: (id: number, kind: "borrow" | "keep", idx: number) => void;
  decomposeAsset: (id: number) => void;
  branchDirection: (nodeId: number, dirIdx: number) => void;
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
    toastTimer = setTimeout(() => set({ toast: null }), 3200);
  };

  return {
    projectName: "月球漫游",
    nodes: initial.nodes,
    edges: initial.edges,
    selectedIds: [6],
    pan: [64, 48],
    scale: 0.72,
    drawerOpen: false,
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

    moveNode: (id, x, y) =>
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      })),

    setPan: (pan) => set({ pan }),

    zoomBy: (factor) =>
      set((s) => ({
        scale: Math.min(2.2, Math.max(0.25, Number((s.scale * factor).toFixed(3)))),
      })),

    fitView: (vw, vh) => {
      const { nodes } = get();
      if (!nodes.length) return set({ pan: [0, 0], scale: 1 });
      const minX = Math.min(...nodes.map((n) => n.x));
      const minY = Math.min(...nodes.map((n) => n.y));
      const maxX = Math.max(...nodes.map((n) => n.x + n.width));
      const maxY = Math.max(...nodes.map((n) => n.y + (n.kind === "generate" ? 440 : 260)));
      const w = Math.max(300, maxX - minX);
      const h = Math.max(300, maxY - minY);
      const scale = Math.max(0.28, Math.min(1.05, (vw - 120) / w, (vh - 180) / h));
      const pan: [number, number] = [
        (vw - w * scale) / 2 - minX * scale,
        (vh - 96 - h * scale) / 2 - minY * scale,
      ];
      set({ pan, scale });
    },

    toggleDrawer: (open) => set((s) => ({ drawerOpen: open ?? !s.drawerOpen })),

    showToast: notify,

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

    decomposeAsset: (id) => {
      const { nodes, edges } = get();
      const asset = nodes.find((n) => n.id === id);
      if (!asset) return;
      const nextId = () => Math.max(0, ...get().nodes.map((n) => n.id)) + 1;
      const bottomY = Math.max(...nodes.map((n) => n.y + (n.kind === "generate" ? 440 : 270))) + 48;
      const id1 = nextId();
      const id2 = id1 + 1;
      const id3 = id1 + 2;
      const spawned: CanvasNode[] = [
        {
          id: id1,
          kind: "palette",
          x: asset.x + 20,
          y: bottomY,
          width: 248,
          name: "深邃夜色",
          colors: ["#040819", "#0C1646", "#1A2677", "#363A9A", "#4858D7"],
          lockColor: "#4858D7",
        },
        {
          id: id2,
          kind: "layout",
          x: asset.x + 296,
          y: bottomY,
          width: 248,
          layouts: ["票面分区", "模块网格"],
          ratio: "1:1",
        },
        {
          id: id3,
          kind: "style",
          x: asset.x + 572,
          y: bottomY,
          width: 260,
          name: `${(asset.name || "参考图").replace(/\.[^.]+$/, "")} · 风格`,
          images: asset.image ? [asset.image] : [],
          tags: ["暗调氛围", "柔和过渡", "冷调情绪"],
          strength: "适中融合",
        },
      ];
      set({
        ...pushHistory(),
        nodes: [...nodes, ...spawned],
        edges: [
          ...edges,
          { from: asset.id, to: id1 },
          { from: asset.id, to: id2 },
          { from: asset.id, to: id3 },
        ],
        selectedIds: [id1, id2, id3],
      });
      notify("已拆解为 3 张基因卡（配色 · 排版 · 风格）— 可勾选启停或单独连线");
    },

    branchDirection: (nodeId, dirIdx) => {
      const { nodes, edges } = get();
      const parent = nodes.find((n) => n.id === nodeId);
      const dir = parent?.directions?.[dirIdx];
      if (!parent || !dir) return;
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const subDirs: DirectionItem[] = [
        {
          id: `b-${newId}-a`,
          label: "A",
          concept: `${dir.concept} · 克制`,
          rationale: `保留「${dir.concept}」构图，收紧对比度与色彩饱和`,
          accent: "#60A5FA",
          bg: "#121827",
          fg: "#F1F5F9",
          layout: dir.layout,
          image: dir.image,
        },
        {
          id: `b-${newId}-b`,
          label: "B",
          concept: `${dir.concept} · 撞色`,
          rationale: `延续 ${dir.label} 基因，强化主视觉层次与强调色`,
          accent: "#FB923C",
          bg: "#1F171A",
          fg: "#FFF4EC",
          layout: dir.layout === "hero" ? "ticket" : "hero",
          image: dir.image,
        },
      ];
      const child: CanvasNode = {
        id: newId,
        kind: "generate",
        x: parent.x,
        y: parent.y + 470,
        width: 468,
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
        width: kind === "generate" ? 468 : 256,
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
      const { nodes, edges } = get();
      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const briefId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genId = briefId + 1;
      const briefNode: CanvasNode = {
        id: briefId,
        kind: "brief",
        x: maxRight + 80,
        y: 60,
        width: 260,
        title: clean.slice(0, 14),
        text: clean,
        lockedCount: 2,
        idea: "沉浸氛围",
        ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
      };
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: maxRight + 400,
        y: 60,
        width: 640,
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
            accent: "#8B74FF",
            bg: "#15182E",
            fg: "#F4F6FF",
            layout: "hero",
          },
          {
            id: `q-${genId}-b`,
            label: "B",
            concept: "票面秩序",
            rationale: "高对比暖调分区，关键信息一目了然",
            accent: "#FB923C",
            bg: "#FDF2E3",
            fg: "#1F1917",
            layout: "ticket",
          },
          {
            id: `q-${genId}-c`,
            label: "C",
            concept: "杂志分栏",
            rationale: "左右不对称留白，呈现克制现代感",
            accent: "#22D3EE",
            bg: "#0F1D24",
            fg: "#E6FAFF",
            layout: "split",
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

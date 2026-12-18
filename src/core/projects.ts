import { EXPLORATION_CARD_WIDTH } from "./canvasGroups.ts";
import {
  clearWorkspaceInIndexedDb,
  loadWorkspaceFromIndexedDb,
  saveWorkspaceToIndexedDb,
  type PersistedWorkspace,
} from "./persistence.ts";
import { createInitialGraph, DEFAULT_TECHNIQUES } from "./initialGraph.ts";
import { collectMixCandidates, composeMixedArtwork } from "./mixEngine.ts";
import type { ArtworkSpec } from "./posterSvg.ts";
import type { CanvasEdge, CanvasNode } from "./types.ts";

export interface HeroRemixPreset {
  colorId: "sunset" | "paper";
  layoutId: "editorial" | "ticket";
}

export type ProjectTemplate =
  | "blank"
  | "poster-demo"
  | "icon-color"
  | "ecommerce-scene"
  | "ip-style";

export interface ProjectMeta {
  id: string;
  name: string;
  template: ProjectTemplate;
  createdAt: number;
  updatedAt: number;
  nodeCount: number;
  accent: string;
}

const INDEX_KEY = "altera_projects_index_v1";

const ACCENTS = ["#6247EF", "#00A2C7", "#1FD8A4", "#FF7749", "#EC4899", "#F59E0B"];

function defaultProject(): ProjectMeta {
  const now = Date.now();
  return {
    id: "default",
    name: "月球漫游",
    template: "poster-demo",
    createdAt: now,
    updatedAt: now,
    nodeCount: 6,
    accent: "#6247EF",
  };
}

export function listProjects(): ProjectMeta[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) {
      const seeded = [defaultProject()];
      localStorage.setItem(INDEX_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = [defaultProject()];
      localStorage.setItem(INDEX_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return (parsed as ProjectMeta[]).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [defaultProject()];
  }
}

function writeProjects(list: ProjectMeta[]): ProjectMeta[] {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(sorted));
  } catch {
    // ignore storage quota
  }
  return sorted;
}

export function buildHeroRemixGraph(preset: HeroRemixPreset) {
  const isPaper = preset.colorId === "paper";
  const isTicket = preset.layoutId === "ticket";

  const colorTheme = isPaper
    ? {
        paletteName: "森林剪纸",
        bg: "#143125",
        fg: "#F4F1E8",
        accent: "#E09F3E",
        colors: ["#143125", "#2D6A4F", "#E09F3E", "#84C7A5", "#F4F1E8"],
        motif: "papercut" as const,
        texture: "linen" as const,
        title: "纸上春天",
        sub: "4 月 18 日 10:00 · 杭州良渚艺术中心",
        badge: "SPRING FAIR",
        cta: "免费预约",
        briefText: "「纸上春天」独立出版市集，4月18日 10:00，杭州良渚艺术中心，森林剪纸绿配暖纸色，按钮：免费预约",
      }
    : {
        paletteName: "落日橘海",
        bg: "#10243B",
        fg: "#FFF3E4",
        accent: "#F25C3B",
        colors: ["#10243B", "#1E4B70", "#F25C3B", "#FFB169", "#FFF3E4"],
        motif: "sunset" as const,
        texture: "dots" as const,
        title: "海风来信",
        sub: "8 月 16 日 19:30 · 青岛金沙滩",
        badge: "SUMMER LIVE",
        cta: "立即购票",
        briefText: "「海风来信」夏日海边音乐节，8月16日 19:30，青岛金沙滩，落日橘红与海蓝配色，按钮：立即购票",
      };

  const altTheme = isPaper
    ? {
        bg: "#F4F1E8",
        fg: "#143125",
        accent: "#C84B31",
        colors: ["#F4F1E8", "#D8E8DC", "#C84B31", "#2D6A4F", "#143125"],
      }
    : {
        bg: "#FFF3E4",
        fg: "#10243B",
        accent: "#D94426",
        colors: ["#FFF3E4", "#FFD9B3", "#D94426", "#1E4B70", "#10243B"],
      };

  const targetLayout: ArtworkSpec["layout"] = isTicket ? "ticket" : "hero";
  const otherLayout: ArtworkSpec["layout"] = isTicket ? "hero" : "ticket";

  const dirA: ArtworkSpec = {
    mode: "poster",
    layout: otherLayout,
    ratio: "3:4",
    bg: colorTheme.bg,
    fg: colorTheme.fg,
    accent: colorTheme.accent,
    colors: colorTheme.colors,
    visualMotif: colorTheme.motif,
    texture: colorTheme.texture,
    image: "/demos/remix-color-source.jpg",
    title: colorTheme.title,
    sub: colorTheme.sub,
    badge: colorTheme.badge,
    cta: colorTheme.cta,
    idea: colorTheme.paletteName,
  };
  const dirB: ArtworkSpec = {
    mode: "poster",
    layout: targetLayout,
    ratio: "3:4",
    bg: altTheme.bg,
    fg: altTheme.fg,
    accent: altTheme.accent,
    colors: altTheme.colors,
    visualMotif: isPaper ? "botanical" : "vinyl",
    layoutVariant: isTicket ? "classic" : "center",
    texture: colorTheme.texture,
    image: "/demos/remix-result-hero.jpg",
    title: colorTheme.title,
    sub: colorTheme.sub,
    badge: colorTheme.badge,
    cta: colorTheme.cta,
    idea: isTicket ? "票面分栏" : "居中展演",
  };
  const dirC: ArtworkSpec = {
    mode: "poster",
    layout: "split",
    ratio: "3:4",
    bg: "#161B22",
    fg: "#F4F6FA",
    accent: colorTheme.accent,
    colors: ["#161B22", "#283240", colorTheme.accent, colorTheme.colors[3]!, "#F4F6FA"],
    visualMotif: "gallery",
    title: colorTheme.title,
    sub: colorTheme.sub,
    badge: colorTheme.badge,
    cta: colorTheme.cta,
    idea: "编辑分栏",
  };

  const briefNode: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 40,
    y: 48,
    width: 360,
    title: colorTheme.title,
    text: colorTheme.briefText,
    lockedCount: 4,
    lockedFacts: {
      title: colorTheme.title,
      sub: colorTheme.sub,
      badge: colorTheme.badge,
      cta: colorTheme.cta,
    },
    lockedSnippets: [],
    savedAt: Date.now(),
  };

  const paletteNode: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 40,
    y: 520,
    width: 360,
    name: colorTheme.paletteName,
    colors: colorTheme.colors,
    lockColor: colorTheme.accent,
    lockedColors: [],
  };

  const genNode: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 472,
    y: 48,
    width: EXPLORATION_CARD_WIDTH,
    mode: "poster",
    ratio: "3:4",
    layouts: isTicket ? ["大图沉浸", "票面分区", "杂志分栏"] : ["票面分区", "大图沉浸", "杂志分栏"],
    status: "ready",
    source: `已继承首页选择：${colorTheme.paletteName} + ${isTicket ? "票面分栏" : "居中展演"}`,
    borrowIdx: 0,
    keepIdx: 1,
    directions: [
      {
        id: "d-a",
        label: "A",
        concept: `${colorTheme.paletteName} · 主色方向`,
        rationale: `提供你选中的「${colorTheme.paletteName}」核心配色`,
        artwork: dirA,
      },
      {
        id: "d-b",
        label: "B",
        concept: isTicket ? "票面分栏 · 骨架方向" : "居中展演 · 骨架方向",
        rationale: `提供你选中的「${isTicket ? "票面分栏" : "居中展演"}」版式骨架`,
        artwork: dirB,
      },
      {
        id: "d-c",
        label: "C",
        concept: "编辑分栏 · 对照方向",
        rationale: "提供克制分栏对照组，方便继续跨稿混搭",
        artwork: dirC,
      },
    ],
  };

  const mixPicks = {
    palette: "gen:3:d-a",
    layout: "gen:3:d-b",
    copy: "gen:3:d-a",
  };
  const mixStub: CanvasNode = {
    id: 4,
    kind: "mix",
    x: 472 + EXPLORATION_CARD_WIDTH + 72,
    y: 48,
    width: 360,
    status: "ready",
    reason: `借 A 的「${colorTheme.paletteName}」配色 + 留 B 的「${isTicket ? "票面分栏" : "居中展演"}」版式`,
    mixPicks,
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
  ];
  const candidates = collectMixCandidates([briefNode, paletteNode, genNode, mixStub], edges, 4);
  const composed = composeMixedArtwork(candidates, mixPicks);
  const mixNode: CanvasNode = {
    ...mixStub,
    artwork: composed.artwork ?? {
      ...dirB,
      bg: dirA.bg,
      fg: dirA.fg,
      accent: dirA.accent,
      colors: dirA.colors,
    },
  };

  return {
    nodes: [briefNode, paletteNode, genNode, mixNode], edges,
    preview: { color: dirA, layout: dirB, combined: mixNode.artwork! },
  };
}

export function buildTemplateWorkspace(
  name: string,
  template: ProjectTemplate,
  remixPreset?: HeroRemixPreset,
): PersistedWorkspace {
  const now = Date.now();
  if (template === "poster-demo") {
    const g = remixPreset ? buildHeroRemixGraph(remixPreset) : createInitialGraph();
    return {
      schema: "altera.workspace.v1",
      graphVersion: 2,
      projectName: name,
      nodes: g.nodes,
      edges: g.edges,
      techniques: structuredClone(DEFAULT_TECHNIQUES),
      savedAt: now,
    };
  }
  if (template === "ecommerce-scene") {
    return {
      schema: "altera.workspace.v1",
      graphVersion: 2,
      projectName: name,
      nodes: [
        {
          id: 1,
          kind: "asset",
          x: 60,
          y: 48,
          width: 300,
          name: "精华液主图（可替换）",
          image: "/templates/ecommerce-hero.jpg",
          role: "作为主图",
          dimensions: ["palette", "composition", "mood"],
        },
        {
          id: 2,
          kind: "palette",
          x: 60,
          y: 520,
          width: 360,
          name: "商业光影色系",
          colors: ["#F4EFE6", "#D9B99B", "#8C5A3C", "#2F3E34", "#181614"],
          lockColor: "#8C5A3C",
          lockedColors: [],
        },
        {
          id: 3,
          kind: "brief",
          x: 60,
          y: 780,
          width: 360,
          title: "电商主图场景发散",
          text: "严格保留精华液瓶身结构与琥珀玻璃质感不变，发散 3 组不同氛围的商业场景主图：清晨露珠石台、暖阳木质光影、极简水波倒影。",
          lockedCount: 0,
        },
        {
          id: 4,
          kind: "generate",
          x: 520,
          y: 80,
          width: EXPLORATION_CARD_WIDTH,
          mode: "visual",
          ratio: "3:4",
          directionCount: 3,
          visualTarget: "background",
          status: "idle",
          source: "已预置商业样图 · 直接点击「开始探索」，或替换左侧主图为你的产品",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        },
      ],
      edges: [
        { from: 1, to: 4 },
        { from: 2, to: 4 },
        { from: 3, to: 4 },
      ],
      techniques: structuredClone(DEFAULT_TECHNIQUES),
      savedAt: now,
    };
  }
  if (template === "ip-style") {
    return {
      schema: "altera.workspace.v1",
      graphVersion: 2,
      projectName: name,
      nodes: [
        {
          id: 1,
          kind: "asset",
          x: 60,
          y: 48,
          width: 300,
          name: "探险猫角色（可替换）",
          image: "/templates/ip-character.jpg",
          role: "作为主图",
          dimensions: ["composition", "mood", "texture"],
        },
        {
          id: 2,
          kind: "brief",
          x: 60,
          y: 540,
          width: 360,
          title: "IP 角色场景与氛围发散",
          text: "保持角色五官、头盔与服装造型一致，发散 3 组不同世界观场景与光影氛围（赛博霓虹雨夜、梦幻星云花海、暖调治愈书房）。",
          lockedCount: 0,
        },
        {
          id: 3,
          kind: "generate",
          x: 520,
          y: 80,
          width: EXPLORATION_CARD_WIDTH,
          mode: "visual",
          ratio: "3:4",
          directionCount: 3,
          visualTarget: "background",
          status: "idle",
          source: "已预置 3D 角色样图 · 直接点击「开始探索」，或替换为你的角色图",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        },
      ],
      edges: [
        { from: 1, to: 3 },
        { from: 2, to: 3 },
      ],
      techniques: structuredClone(DEFAULT_TECHNIQUES),
      savedAt: now,
    };
  }
  if (template === "icon-color") {
    return {
      schema: "altera.workspace.v1",
      graphVersion: 2,
      projectName: name,
      nodes: [
        {
          id: 1,
          kind: "asset",
          x: 60,
          y: 48,
          width: 300,
          name: "星盘图标（可替换）",
          image: "/templates/app-icon.jpg",
          role: "作为主图",
          dimensions: ["palette", "mood"],
        },
        {
          id: 2,
          kind: "palette",
          x: 60,
          y: 460,
          width: 380,
          name: "目标色系",
          colors: ["#141413", "#24306B", "#6247EF", "#1FD8A4", "#FF7749"],
          lockColor: "#6247EF",
          lockedColors: [],
        },
        {
          id: 3,
          kind: "brief",
          x: 60,
          y: 720,
          width: 380,
          title: "改变图标颜色",
          text: "保持图标主体造型与背景干净，参考配色板发散 3 套不同色系的图标配色方案。",
          lockedCount: 0,
        },
        {
          id: 4,
          kind: "generate",
          x: 540,
          y: 120,
          width: EXPLORATION_CARD_WIDTH,
          mode: "visual",
          ratio: "1:1",
          directionCount: 3,
          visualTarget: "subject",
          status: "idle",
          source: "上传图标并调整色板后点击「开始探索」",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        },
      ],
      edges: [
        { from: 1, to: 4 },
        { from: 2, to: 4 },
        { from: 3, to: 4 },
      ],
      techniques: structuredClone(DEFAULT_TECHNIQUES),
      savedAt: now,
    };
  }
  return {
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: name,
    nodes: [
      {
        id: 1,
        kind: "brief",
        x: 80,
        y: 140,
        width: 380,
        title: "",
        text: "",
        lockedCount: 0,
      },
      {
        id: 2,
        kind: "generate",
        x: 540,
        y: 120,
        width: EXPLORATION_CARD_WIDTH,
        ratio: "3:4",
        directionCount: 3,
        status: "idle",
        source: "填写需求或连入主图后点击「开始探索」",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
      },
    ],
    edges: [{ from: 1, to: 2 }],
    techniques: structuredClone(DEFAULT_TECHNIQUES),
    savedAt: now,
  };
}

export async function createProject(
  name: string,
  template: ProjectTemplate = "blank",
  remixPreset?: HeroRemixPreset,
): Promise<{ meta: ProjectMeta; projects: ProjectMeta[] }> {
  const cleanName = name.trim() || "未命名探索";
  const id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const workspace = buildTemplateWorkspace(cleanName, template, remixPreset);
  await saveWorkspaceToIndexedDb(workspace, id);
  const now = Date.now();
  const list = listProjects();
  const meta: ProjectMeta = {
    id,
    name: cleanName,
    template,
    createdAt: now,
    updatedAt: now,
    nodeCount: workspace.nodes.length,
    accent: ACCENTS[list.length % ACCENTS.length]!,
  };
  const projects = writeProjects([meta, ...list]);
  return { meta, projects };
}

export async function createProjectFromGraph(
  name: string,
  nodes: PersistedWorkspace["nodes"],
  edges: PersistedWorkspace["edges"],
  accent = "#6247EF",
): Promise<{ meta: ProjectMeta; projects: ProjectMeta[] }> {
  const id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const cleanName = name.trim() || "Fork 灵感思路";
  const workspace: PersistedWorkspace = {
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: cleanName,
    nodes,
    edges,
    techniques: structuredClone(DEFAULT_TECHNIQUES),
    savedAt: now,
  };
  await saveWorkspaceToIndexedDb(workspace, id);
  const meta: ProjectMeta = {
    id,
    name: cleanName,
    template: "blank",
    createdAt: now,
    updatedAt: now,
    nodeCount: nodes.length,
    accent,
  };
  const projects = writeProjects([meta, ...listProjects()]);
  return { meta, projects };
}

export function updateProjectMeta(
  id: string,
  patch: Partial<Pick<ProjectMeta, "name" | "updatedAt" | "nodeCount" | "accent">>,
): ProjectMeta[] {
  const list = listProjects();
  const exists = list.some((p) => p.id === id);
  const next = exists
    ? list.map((p) => (p.id === id ? { ...p, ...patch } : p))
    : [
        {
          id,
          name: patch.name || "未命名探索",
          template: "blank" as const,
          createdAt: Date.now(),
          updatedAt: patch.updatedAt ?? Date.now(),
          nodeCount: patch.nodeCount ?? 0,
          accent: patch.accent || "#6247EF",
        },
        ...list,
      ];
  return writeProjects(next);
}

export async function renameProject(id: string, name: string): Promise<ProjectMeta[]> {
  const clean = name.trim();
  if (!clean) return listProjects();
  const now = Date.now();
  const projects = updateProjectMeta(id, { name: clean, updatedAt: now });
  try {
    const loaded = await loadWorkspaceFromIndexedDb(id);
    if (loaded && loaded.projectName !== clean) {
      await saveWorkspaceToIndexedDb(
        {
          ...loaded,
          projectName: clean,
          savedAt: now,
        },
        id,
      );
    }
  } catch {
    // ProjectMeta is already updated and authoritative on next open.
  }
  return projects;
}

export interface DuplicateProjectResult {
  meta: ProjectMeta;
  projects: ProjectMeta[];
  nodeCount: number;
  edgeCount: number;
}

export async function duplicateProject(
  id: string,
  liveWorkspace?: PersistedWorkspace,
): Promise<DuplicateProjectResult | null> {
  const list = listProjects();
  const src = list.find((p) => p.id === id);
  if (!src) return null;

  let loaded: PersistedWorkspace | null = liveWorkspace ?? null;
  if (!loaded) {
    try {
      loaded = await loadWorkspaceFromIndexedDb(id);
    } catch {
      loaded = null;
    }
  }
  if (!loaded) {
    const appearsEdited = src.updatedAt > src.createdAt;
    if (appearsEdited || (src.template === "blank" && src.nodeCount > 2)) {
      throw new Error("原项目画布尚未完成本机同步，请先打开原项目确认后再复制");
    }
    loaded = buildTemplateWorkspace(src.name, src.template);
  }

  const newId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const newName = `${src.name} 副本`;
  const now = Date.now();
  const cloned: PersistedWorkspace = {
    ...structuredClone(loaded),
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: newName,
    savedAt: now,
  };

  await saveWorkspaceToIndexedDb(cloned, newId);

  const verified = await loadWorkspaceFromIndexedDb(newId);
  if (
    !verified ||
    verified.nodes.length !== cloned.nodes.length ||
    verified.edges.length !== cloned.edges.length
  ) {
    await clearWorkspaceInIndexedDb(newId).catch(() => undefined);
    throw new Error("副本写入校验失败，节点数与原稿不一致，已取消本次复制");
  }

  const meta: ProjectMeta = {
    ...src,
    id: newId,
    name: newName,
    createdAt: now,
    updatedAt: now,
    nodeCount: verified.nodes.length,
  };
  const projects = writeProjects([meta, ...list]);
  return {
    meta,
    projects,
    nodeCount: verified.nodes.length,
    edgeCount: verified.edges.length,
  };
}

export function resolveProjectName(
  projectId: string,
  savedName?: string,
  fallbackName?: string,
): string {
  const fb = fallbackName?.trim();
  if (fb) return fb;
  try {
    const metaName = listProjects().find((p) => p.id === projectId)?.name?.trim();
    if (metaName) return metaName;
  } catch {
    // ignore in headless test environments
  }
  const trimmed = savedName?.trim();
  if (trimmed) return trimmed;
  return projectId === "default" ? "月球漫游" : "未命名探索";
}

export async function deleteProject(id: string): Promise<ProjectMeta[]> {
  await clearWorkspaceInIndexedDb(id);
  const remaining = listProjects().filter((p) => p.id !== id);
  if (!remaining.length) {
    const seeded = defaultProject();
    return writeProjects([seeded]);
  }
  return writeProjects(remaining);
}

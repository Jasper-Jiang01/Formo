import {
  clearWorkspaceInIndexedDb,
  loadWorkspaceFromIndexedDb,
  saveWorkspaceToIndexedDb,
  type PersistedWorkspace,
} from "./persistence.ts";
import { createInitialGraph, DEFAULT_TECHNIQUES } from "./initialGraph.ts";

export type ProjectTemplate = "blank" | "poster-demo" | "icon-color";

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

export function buildTemplateWorkspace(
  name: string,
  template: ProjectTemplate,
): PersistedWorkspace {
  const now = Date.now();
  if (template === "poster-demo") {
    const g = createInitialGraph();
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
          y: 80,
          width: 320,
          name: "上传图标或主图",
          role: "作为主图",
          dimensions: ["palette", "mood"],
        },
        {
          id: 2,
          kind: "palette",
          x: 60,
          y: 380,
          width: 400,
          name: "目标色系",
          colors: ["#141413", "#24306B", "#6247EF", "#1FD8A4", "#FF7749"],
          lockColor: "#6247EF",
          lockedColors: [],
        },
        {
          id: 3,
          kind: "brief",
          x: 60,
          y: 620,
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
          width: 668,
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
        title: name,
        text: "",
        lockedCount: 0,
      },
      {
        id: 2,
        kind: "generate",
        x: 540,
        y: 120,
        width: 668,
        mode: "poster",
        ratio: "3:4",
        directionCount: 3,
        status: "idle",
        source: "填写需求或连入参考图后点击「开始探索」",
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
): Promise<{ meta: ProjectMeta; projects: ProjectMeta[] }> {
  const cleanName = name.trim() || "未命名探索";
  const id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const workspace = buildTemplateWorkspace(cleanName, template);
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

export async function duplicateProject(id: string): Promise<{ meta: ProjectMeta; projects: ProjectMeta[] } | null> {
  const list = listProjects();
  const src = list.find((p) => p.id === id);
  if (!src) return null;
  const loaded =
    (await loadWorkspaceFromIndexedDb(id)) || buildTemplateWorkspace(src.name, src.template);
  const newId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const newName = `${src.name} 副本`;
  await saveWorkspaceToIndexedDb({ ...loaded, projectName: newName, savedAt: Date.now() }, newId);
  const now = Date.now();
  const meta: ProjectMeta = {
    ...src,
    id: newId,
    name: newName,
    createdAt: now,
    updatedAt: now,
    nodeCount: loaded.nodes.length,
  };
  const projects = writeProjects([meta, ...list]);
  return { meta, projects };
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

import { NODE_REGISTRY } from "./nodeRegistry.ts";
import type { TaskChoice } from "./imageTask.ts";
import type { CanvasNode, TechniqueItem } from "./types.ts";

export type AssistantTriggerKind = "@" | "/" | "#";

export interface AssistantTriggerMatch {
  trigger: AssistantTriggerKind;
  query: string;
  /** Inclusive index of the trigger character (`@`, `/`, `#`). */
  start: number;
  /** Exclusive end index (caret position). */
  end: number;
}

export type AssistantSkillId =
  | "series"
  | "edit"
  | "palette"
  | "moodboard"
  | "poster"
  | "visual"
  | "matrix"
  | "save-technique";

export interface AssistantSkill {
  id: AssistantSkillId;
  slash: string;
  label: string;
  subtitle: string;
  description: string;
  badge: string;
  keywords: string[];
  /**
   * "immediate" runs the canvas action directly on current/mentioned target;
   * "compose" configures mode/prompt so the user can describe their goal and send.
   */
  execution: "immediate" | "compose";
  promptPrefix?: string;
  taskChoice?: TaskChoice;
}

export interface AssistantStarterCard {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  action: "prefill" | "skill";
  skillId?: AssistantSkillId;
  prompt?: string;
  taskChoice?: TaskChoice;
}

export const ASSISTANT_SKILLS: readonly AssistantSkill[] = [
  {
    id: "visual",
    slash: "/纯视觉探索",
    label: "纯视觉 / 商品图探索",
    subtitle: "不叠加海报文字，多方向发散纯画面",
    description: "以纯视觉模式搭建「需求 → 探索」链路，适合主视觉、商品场景、3D 物体与图标方向探索。",
    badge: "视觉",
    keywords: ["visual", "视觉", "商品", "主图", "图标", "product", "3d"],
    execution: "compose",
    taskChoice: "visual",
  },
  {
    id: "edit",
    slash: "/精修换背景",
    label: "精准修图 / 换背景",
    subtitle: "保留主体更换背景、光影或局部重绘",
    description: "基于当前选中或 @ 引用的主图/稿件，打开局部精修视图或按指令执行非破坏性修图。",
    badge: "精修",
    keywords: ["edit", "修图", "换背景", "抠图", "重绘", "局部", "background"],
    execution: "compose",
    taskChoice: "edit",
  },
  {
    id: "poster",
    slash: "/海报排版",
    label: "版式海报设计",
    subtitle: "自动锁定标题、时间地点与行动按钮",
    description: "以海报模式搭建「需求 → 探索」链路，严格保留锁定文案并确保 WCAG 4.5:1 对比度。",
    badge: "海报",
    keywords: ["poster", "海报", "排版", "活动", "封面", "宣传", "文案"],
    execution: "compose",
    taskChoice: "poster",
  },
  {
    id: "series",
    slash: "/延展尺寸",
    label: "系列尺寸延展",
    subtitle: "一张定稿延展社媒、横版、竖版多尺寸",
    description: "基于选中或 @ 引用的稿件/探索结果，在画布创建「系列延展」节点并保持构图与视觉统一。",
    badge: "延展",
    keywords: ["series", "resize", "尺寸", "延展", "系列", "社媒", "横版", "竖版"],
    execution: "immediate",
  },
  {
    id: "palette",
    slash: "/提取色板",
    label: "提取可复用色板",
    subtitle: "从参考图或方向稿件提取 OKLab 配色",
    description: "从选中或 @ 引用的参考图/探索方向中提取独立色板资产块，方便跨链换色复用。",
    badge: "色板",
    keywords: ["palette", "color", "色板", "配色", "取色", "颜色"],
    execution: "immediate",
  },
  {
    id: "moodboard",
    slash: "/建情绪板",
    label: "合并参考图为情绪板",
    subtitle: "收纳多张参考图并提炼风格基因",
    description: "将多选或 @ 引用的参考图合并为情绪板容器，统一驱动风格探索。",
    badge: "风格",
    keywords: ["moodboard", "style", "情绪板", "风格", "合并", "参考组"],
    execution: "immediate",
  },
  {
    id: "matrix",
    slash: "/变量矩阵",
    label: "多维变量矩阵",
    subtitle: "从混搭节点展开批量维度组合对比",
    description: "基于选中或 @ 引用的混搭节点生成变量矩阵，一次对比多组配色、构图与风格组合。",
    badge: "矩阵",
    keywords: ["matrix", "矩阵", "变量", "批量", "变体", "variants", "campaign"],
    execution: "immediate",
  },
  {
    id: "save-technique",
    slash: "/保存技法",
    label: "保存当前链路为技法卡",
    subtitle: "脱敏沉淀为可复用的 # 技法模板",
    description: "将当前探索链路（色板、风格、画幅与发散策略）脱敏保存为技法卡，不泄露私人文案与原图。",
    badge: "技法",
    keywords: ["technique", "recipe", "技法", "配方", "模板", "保存", "复用"],
    execution: "immediate",
  },
] as const;

export const ASSISTANT_STARTER_CARDS: readonly AssistantStarterCard[] = [
  {
    id: "starter-visual",
    title: "商品图 / 纯视觉",
    subtitle: "一句话发散多组纯画面方向",
    badge: "视觉",
    action: "prefill",
    taskChoice: "visual",
    prompt: "生成一组极简暖沙质感的陶瓷香薰瓶商品主图，柔光阴影，干净背景",
  },
  {
    id: "starter-edit",
    title: "修图 / 换背景",
    subtitle: "保留主体更换场景与光影",
    badge: "精修",
    action: "prefill",
    taskChoice: "edit",
    prompt: "保留主体不变，把背景换成清晨阳光洒在浅灰石材桌面上的极简场景",
  },
  {
    id: "starter-poster",
    title: "活动海报 / 封面",
    subtitle: "锁定关键文案并探索多版式",
    badge: "海报",
    action: "prefill",
    taskChoice: "poster",
    prompt: "设计一张「秋季咖啡市集」活动海报，时间 10.18–10.20，地点上海安福路，按钮「预约入场」",
  },
  {
    id: "starter-series",
    title: "系列尺寸延展",
    subtitle: "基于定稿一键适配社媒与横竖版",
    badge: "延展",
    action: "skill",
    skillId: "series",
  },
] as const;

const TRIGGER_CHARS = new Set<string>(["@", "/", "#"]);

/**
 * Detects an active `@`, `/`, or `#` token immediately before `caret`.
 * The trigger must be at the start of input or preceded by whitespace,
 * and the query segment must not contain whitespace.
 */
export function detectActiveTrigger(text: string, caret: number): AssistantTriggerMatch | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, safeCaret);

  for (let i = before.length - 1; i >= 0; i -= 1) {
    const ch = before[i]!;
    if (/\s/.test(ch)) {
      return null;
    }
    if (TRIGGER_CHARS.has(ch)) {
      const prev = i > 0 ? before[i - 1]! : "";
      if (i === 0 || /\s/.test(prev)) {
        return {
          trigger: ch as AssistantTriggerKind,
          query: before.slice(i + 1),
          start: i,
          end: safeCaret,
        };
      }
      return null;
    }
  }
  return null;
}

export function applyTriggerReplacement(
  text: string,
  match: AssistantTriggerMatch,
  replacement: string,
): { nextText: string; nextCaret: number } {
  const prefix = text.slice(0, match.start);
  const suffix = text.slice(match.end);
  const needsSpaceAfter = replacement.length > 0 && !replacement.endsWith(" ") && !/^\s/.test(suffix);
  const inserted = needsSpaceAfter ? `${replacement} ` : replacement;
  const nextText = `${prefix}${inserted}${suffix}`;
  return {
    nextText,
    nextCaret: prefix.length + inserted.length,
  };
}

export function formatNodeMentionLabel(node: CanvasNode): string {
  const meta = NODE_REGISTRY[node.kind];
  const kindLabel = meta?.label ?? node.kind;
  const rawName =
    node.name?.trim() ||
    node.title?.trim() ||
    (node.kind === "brief" ? node.text?.trim().slice(0, 14) : "") ||
    (node.kind === "generate" && node.directions?.length ? `${node.directions.length} 个方向` : "") ||
    `#${node.id}`;
  const cleanName = rawName.length > 18 ? `${rawName.slice(0, 18)}…` : rawName;
  return `${kindLabel} · ${cleanName}`;
}

export function filterMentionableNodes(nodes: CanvasNode[], query: string): CanvasNode[] {
  const q = query.trim().toLowerCase();
  const candidates = nodes.filter((n) => !n.disabled && Object.hasOwn(NODE_REGISTRY, n.kind));
  if (!q) return candidates.slice(0, 10);
  return candidates
    .filter((n) => {
      const label = formatNodeMentionLabel(n).toLowerCase();
      const idStr = String(n.id);
      const kind = n.kind.toLowerCase();
      return label.includes(q) || idStr === q || kind.includes(q);
    })
    .slice(0, 10);
}

export function filterAssistantSkills(query: string): AssistantSkill[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...ASSISTANT_SKILLS];
  return ASSISTANT_SKILLS.filter(
    (skill) =>
      skill.label.toLowerCase().includes(q) ||
      skill.slash.toLowerCase().includes(q) ||
      skill.subtitle.toLowerCase().includes(q) ||
      skill.id.toLowerCase().includes(q) ||
      skill.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
}

export function filterTechniques(techniques: TechniqueItem[], query: string): TechniqueItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return techniques.slice(0, 10);
  return techniques
    .filter(
      (tech) =>
        tech.name.toLowerCase().includes(q) ||
        tech.description.toLowerCase().includes(q) ||
        (tech.badge?.toLowerCase().includes(q) ?? false) ||
        tech.tags.some((t) => t.toLowerCase().includes(q)),
    )
    .slice(0, 10);
}

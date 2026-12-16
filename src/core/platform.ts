import type { AiConfig } from "./aiConfig.ts";
import type { SubscriptionTierId } from "./subscriptions.ts";
import { safeRandomUUID } from "./uuid.ts";

export const qualityNames = { fast: "快速", balanced: "均衡", high: "高质量" } as const;
export const taskNames = {
  plan: "创意与排版",
  vision: "读图分析",
  generate: "从零生图",
  edit: "原图编辑",
  mask: "选区重绘",
  extend: "扩图",
} as const;
export type Quality = keyof typeof qualityNames;
export type CloudTask = keyof typeof taskNames;
export type EditIntent = "page_style" | "icon_recolor" | "photo_edit";
export const modeNames = { smart: "智能选择", local: "仅本机", developer: "开发者" } as const;
export type ServiceMode = keyof typeof modeNames;
export type Offer = {
  model: string;
  provider: string;
  backup?: string;
  units: number;
  version: string;
  promptVersion?: string;
};
export type Catalog = Record<Quality, Partial<Record<CloudTask, Offer>>>;
export type Usage = {
  limit: number;
  available: number;
  held: number;
  resetsAt: string;
  recent: {
    id: string;
    task: CloudTask;
    status: string;
    units: number;
    model: string;
    backup: boolean;
    time: number;
  }[];
};
export interface Capabilities {
  catalog: Catalog;
  usage: Usage;
  maxTask: number;
  agentPlan?: boolean;
  tier?: {
    id: SubscriptionTierId;
    label: string;
    allowedQualities: Quality[];
    maxDirections: number;
  };
}
export interface PlatformConfig {
  planTask?: "vision" | "plan";
  quality: Quality;
  routes: Catalog[Quality];
  maxTask: number;
  agentPlan?: boolean;
  tier?: Capabilities["tier"];
}
export const defaultCatalog = (): Catalog => ({ fast: {}, balanced: {}, high: {} });
const key = "altera_model_preferences_v1";
export function preferences(dev: AiConfig): { mode: ServiceMode; quality: Quality } {
  let p: Record<string, unknown> = {};
  try {
    p = JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch {
    /* storage disabled */
  }
  const mode =
    p.mode === "smart" || p.mode === "local" || p.mode === "developer"
      ? p.mode
      : dev.enabled
        ? "developer"
        : "smart";
  return { mode, quality: p.quality === "fast" || p.quality === "high" ? p.quality : "balanced" };
}
export function savePreferences(mode: ServiceMode, quality: Quality) {
  try {
    localStorage.setItem(key, JSON.stringify({ mode, quality }));
    return true;
  } catch {
    return false;
  }
}
export function effectiveConfig(
  mode: ServiceMode,
  quality: Quality,
  dev: AiConfig,
  service?: Capabilities,
): AiConfig {
  if (mode === "developer") return dev;
  const routes = mode === "smart" ? (service?.catalog[quality] ?? {}) : {};
  const enabled = Object.keys(routes).length > 0;
  return {
    enabled,
    provider: "custom",
    apiKey: "",
    rememberKey: false,
    baseUrl: enabled ? "Formo 平台" : "本机处理",
    model: routes.plan?.model ?? routes.vision?.model ?? "",
    imageModel: routes.edit?.model ?? "",
    textImageModel: routes.generate?.model ?? "",
    maskModel: routes.mask?.model ?? "",
    ...(mode === "smart" && enabled
      ? {
          platform: {
            quality,
            routes,
            maxTask: service?.maxTask ?? 0,
            ...(service?.agentPlan ? { agentPlan: true } : {}),
            ...(service?.tier ? { tier: service.tier } : {}),
          },
        }
      : {}),
  };
}
export function quote(p: PlatformConfig, task: CloudTask, count = 1) {
  const offer = p.routes[task];
  if (!offer) throw new Error("平台暂未提供" + taskNames[task] + "，请切换任务或使用本机工具");
  const cost = offer.units * count;
  if (cost > p.maxTask) throw new Error("本次用量超过单次上限，请减少生成数量或切换偏好");
  return {
    offer,
    cost,
    label: [
      qualityNames[p.quality],
      taskNames[task],
      offer.provider + " / " + offer.model,
      offer.backup ? "限流时备用 " + offer.backup : "",
      "最多 " + cost + " 点",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
import { getAccessToken } from "./auth.ts";
import type { CommandContextSnapshot, CommandToolDecision } from "./commandRouter.ts";

async function authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

export async function capabilities(): Promise<Capabilities> {
  const res = await fetch("/api/v1/capabilities", {
    cache: "no-store",
    redirect: "error",
    headers: await authHeaders(),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("无法读取平台能力");
  const data = await res.json();
  if (!data.catalog?.balanced || !data.usage) throw new Error("未接入平台");
  return data;
}
export type PlatformResult = {
  items: Record<string, unknown>[];
  model: string;
  backup: boolean;
  usage: Usage;
};
export async function dispatchPlatform(
  p: PlatformConfig,
  task: CloudTask,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  requestId = safeRandomUUID(),
): Promise<PlatformResult> {
  const batchCount = Array.isArray(body.prompts) ? body.prompts.length : 1;
  const { offer } = quote(p, task, batchCount);
  const timeout = AbortSignal.timeout(
    task === "plan" || task === "vision"
      ? 75000
      : Math.min(600000, Math.max(250000, batchCount * 45000)),
  );
  try {
    const res = await fetch("/api/v1/explorations", {
      method: "POST",
      redirect: "error",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ requestId, task, quality: p.quality, version: offer.version, body }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const result = await res.json();
    if (!res.ok || !Array.isArray(result.items))
      throw new Error(result.error || "平台没有返回有效结果");
    return result;
  } finally {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("altera-usage"));
  }
}

export interface AgentPlanDirection {
  concept: string;
  rationale: string;
  layout: "hero" | "ticket" | "split" | "grid";
  editTarget: "icon" | "background" | "full";
  palette: string[];
  prompt: string;
  title?: string;
  sub?: string;
  cta?: string;
  badge?: string;
}

export interface PlatformAgentPlanResult {
  result: {
    plan?: {
      summary: string;
      mode: "visual" | "poster";
      directions: AgentPlanDirection[];
    };
    textSummary: string;
    turns: number;
    toolCalls: number;
    stoppedByLimit: boolean;
    model: string;
    provider: string;
  };
  usage: Usage;
}

export async function dispatchPlatformAgentPlan(
  p: PlatformConfig,
  input: {
    mode: "visual" | "poster";
    briefText: string;
    directionCount?: number;
    paletteColors?: string[];
    lockedColorIndices?: number[];
    paletteOverride?: boolean;
    designIrSummary?: string;
    allowedLayouts?: ("hero" | "ticket" | "split" | "grid")[];
    lockedFacts?: string[];
    moodTags?: string[];
    hasReferenceImage?: boolean;
    references?: { image: string; scope: string }[];
    maxSteps?: number;
  },
  signal?: AbortSignal,
  requestId = safeRandomUUID(),
): Promise<PlatformAgentPlanResult> {
  const task = input.references?.length && p.routes.vision ? "vision" : "plan";
  const { offer } = quote(p, task, 1);
  const timeout = AbortSignal.timeout(90000);
  try {
    const res = await fetch("/api/v1/agent/plan", {
      method: "POST",
      redirect: "error",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        requestId,
        quality: p.quality,
        version: offer.version,
        input,
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await res.json();
    if (!res.ok || !data?.result) {
      throw new Error(data?.error || "规划服务没有返回有效结果");
    }
    return data as PlatformAgentPlanResult;
  } finally {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("altera-usage"));
  }
}

export interface SemanticIntentResult {
  mode?: "visual" | "poster";
  scope?: "subject" | "background" | "both";
  model?: string;
  fallback?: boolean;
}

export async function classifyIntentWithPlatform(
  text: string,
  hasImage: boolean,
  signal?: AbortSignal,
): Promise<SemanticIntentResult> {
  const timeout = AbortSignal.timeout(8000);
  try {
    const res = await fetch("/api/v1/intent", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ text, hasImage }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) return { fallback: true };
    return (await res.json()) as SemanticIntentResult;
  } catch {
    return { fallback: true };
  }
}

export interface CommandRouteResult {
  decision?: CommandToolDecision;
  model?: string;
  fallback?: boolean;
  error?: string;
}

export async function routeCommandWithPlatform(
  text: string,
  context: CommandContextSnapshot,
  signal?: AbortSignal,
): Promise<CommandRouteResult> {
  const timeout = AbortSignal.timeout(8000);
  try {
    const res = await fetch("/api/v1/command-route", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ text, context }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (res.status === 401) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return { fallback: true, error: json.error || "请先登录后使用云端 AI 服务" };
    }
    if (!res.ok) return { fallback: true };
    return (await res.json()) as CommandRouteResult;
  } catch {
    return { fallback: true };
  }
}

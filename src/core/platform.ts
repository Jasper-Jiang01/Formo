import { needsApiKey, type AiConfig } from "./aiConfig.ts";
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
  authRequired?: boolean;
  authenticated?: boolean;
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
export const CREDIT_UNIT = "积分";
export const UNLIMITED_CREDITS_THRESHOLD = 999000;

export function isUnlimitedCredits(available?: number): boolean {
  return available !== undefined && available >= UNLIMITED_CREDITS_THRESHOLD;
}

export function formatCredits(units: number): string {
  return `${units} ${CREDIT_UNIT}`;
}

export function formatCreditBalance(available?: number): string {
  if (available === undefined) return "";
  return isUnlimitedCredits(available) ? "无限积分" : formatCredits(available);
}

export interface CreditBreakdownItem {
  task: CloudTask;
  label: string;
  model: string;
  provider: string;
  backup?: string;
  unitPrice: number;
  quantity: number;
  unitLabel: "次" | "步" | "张";
  maxCost: number;
}

export interface ExploreQuoteResult {
  task: CloudTask;
  offer: Offer;
  cost: number;
  label: string;
  breakdown: CreditBreakdownItem[];
  directImage: boolean;
}

/**
 * Single source of truth for estimating cloud exploration cost across
 * ExploreConfig buttons, ImageApproval dialog, and server reservation.
 */
export function quoteExploreRun(
  p: PlatformConfig,
  opts: {
    isVisual: boolean;
    hasMainImage?: boolean;
    extend?: boolean;
    hasRefs?: boolean;
    refCount?: number;
    count: number;
  },
): ExploreQuoteResult | null {
  const count = Math.max(1, Math.round(opts.count || 1));
  if (opts.isVisual) {
    const task: CloudTask = opts.extend ? "extend" : opts.hasMainImage ? "edit" : "generate";
    const { offer, label, cost } = quote(p, task, count);
    return {
      task,
      offer,
      cost,
      label: `${label} · ${count} 张`,
      directImage: true,
      breakdown: [
        {
          task,
          label: taskNames[task],
          model: offer.model,
          provider: offer.provider,
          backup: offer.backup,
          unitPrice: offer.units,
          quantity: count,
          unitLabel: "张",
          maxCost: cost,
        },
      ],
    };
  }
  if (!p.routes.vision && !p.routes.plan) return null;
  const refCount = opts.refCount ?? (opts.hasRefs ? 1 : 0);
  const planTask: "vision" | "plan" =
    p.routes.vision && (refCount > 0 || !p.routes.plan) ? "vision" : "plan";
  const usesAgentHarness =
    Boolean(p.agentPlan) &&
    p.quality !== "fast" &&
    (refCount === 0 || (refCount <= 3 && Boolean(p.routes.vision)));
  const planMultiplier = usesAgentHarness ? 3 : 1;
  const { offer, label, cost } = quote(p, planTask, planMultiplier);
  return {
    task: planTask,
    offer,
    cost,
    label,
    directImage: false,
    breakdown: [
      {
        task: planTask,
        label: taskNames[planTask],
        model: offer.model,
        provider: offer.provider,
        backup: offer.backup,
        unitPrice: offer.units,
        quantity: planMultiplier,
        unitLabel: usesAgentHarness ? "步" : "次",
        maxCost: cost,
      },
    ],
  };
}

export function needsCloudAuth(service?: Capabilities | null): boolean {
  return Boolean(service?.authRequired && !service?.authenticated);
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
  const hasUsableDev = Boolean(dev.enabled && !needsApiKey(dev));
  const mode =
    p.mode === "smart" || p.mode === "local"
      ? p.mode
      : p.mode === "developer"
        ? hasUsableDev
          ? "developer"
          : "smart"
        : hasUsableDev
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
  const platformRoutes = service?.catalog[quality] ?? {};
  const hasPlatform = Object.keys(platformRoutes).length > 0;
  // Auto-heal trapped keyless BYOK sessions back to managed platform mode when platform routes are available.
  if (mode === "developer" && (!needsApiKey(dev) || !hasPlatform)) return dev;
  const effectiveMode: ServiceMode = mode === "developer" ? "smart" : mode;
  const routes = effectiveMode === "smart" ? platformRoutes : {};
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
    ...(effectiveMode === "smart" && enabled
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
      "最多 " + formatCredits(cost),
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
import { getAccessToken } from "./auth.ts";
import type {
  AssistantAgentRequest,
  AssistantAgentResponse,
} from "./assistantAgent.ts";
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
    const result = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(result?.items))
      throw new Error(result?.error || `平台服务返回异常（HTTP ${res.status}）`);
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
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.result) {
      throw new Error(data?.error || `规划服务返回异常（HTTP ${res.status}）`);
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

export interface PlatformAssistantResult {
  result?: AssistantAgentResponse;
  error?: string;
}

export async function runAssistantWithPlatform(
  payload: AssistantAgentRequest,
  signal?: AbortSignal,
): Promise<PlatformAssistantResult> {
  const timeout = AbortSignal.timeout(30_000);
  try {
    const res = await fetch("/api/v1/assistant", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const json = (await res.json().catch(() => ({}))) as AssistantAgentResponse & {
      error?: string;
    };
    if (res.status === 401) {
      return { error: json.error || "请先登录后使用云端 AI 创意助手" };
    }
    if (!res.ok) {
      return { error: json.error || `AI 助手服务暂不可用（HTTP ${res.status}）` };
    }
    return { result: json };
  } catch (err) {
    return {
      error: err instanceof Error ? `AI 助手请求失败：${err.message}` : "AI 助手网络异常，请稍后重试",
    };
  }
}

export interface PlatformJobStatus {
  id: string;
  task: CloudTask;
  units: number;
  status: string;
  model: string;
  backup: number;
  time: number;
}

/**
 * Queries real server-side settlement status for a previously submitted job ID.
 * Used after page refresh or timeout so clients never blindly retry and double-charge.
 */
export async function fetchExplorationJobStatus(
  jobId: string,
  signal?: AbortSignal,
): Promise<{ found: boolean; job?: PlatformJobStatus; error?: string }> {
  if (!/^[\da-f-]{36}$/i.test(jobId)) {
    return { found: false, error: "无效的任务编号" };
  }
  const timeout = AbortSignal.timeout(6000);
  try {
    const res = await fetch(`/api/v1/explorations/${encodeURIComponent(jobId)}`, {
      method: "GET",
      redirect: "error",
      headers: await authHeaders(),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (res.status === 404) return { found: false };
    if (!res.ok) return { found: false, error: `状态查询失败（HTTP ${res.status}）` };
    return { found: true, job: (await res.json()) as PlatformJobStatus };
  } catch {
    return { found: false, error: "网络异常，暂时无法核对服务端状态" };
  }
}

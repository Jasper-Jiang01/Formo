import { supportsMultiImageModel } from "./ai/providerAdapters.ts";
import { needsApiKey, type AiConfig } from "./aiConfig.ts";
import { DIRECTION_BATCH_SIZE, type SubscriptionTierId } from "./subscriptions.ts";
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
  multiImage?: false | { provider: string; model: string; backup?: string };
};
export type Catalog = Record<Quality, Partial<Record<CloudTask, Offer>>>;
export type Usage = {
  limit: number;
  available: number;
  held: number;
  /** Settled units for the entire day, independent of the recent job limit. */
  spent?: number;
  /** Permanent purchased credit balance that does not reset daily. */
  purchasedBalance?: number;
  dailyRemaining?: number;
  monthlyRemaining?: number;
  monthlyLimit?: number;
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
export type PaymentChannel = "alipay" | "wxpay";
export interface Capabilities {
  catalog: Catalog;
  usage: Usage;
  maxTask: number;
  agentPlan?: boolean;
  authRequired?: boolean;
  authenticated?: boolean;
  payments?: {
    enabled: boolean;
    provider?: "zpay";
    channels: PaymentChannel[];
  };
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
  catalog?: Catalog;
  maxTask: number;
  agentPlan?: boolean;
  tier?: Capabilities["tier"];
}
export const CREDIT_UNIT = "积分";
export const UNLIMITED_CREDITS_THRESHOLD = 999000;

export function isUnlimitedCredits(available?: number): boolean {
  return available !== undefined && available >= UNLIMITED_CREDITS_THRESHOLD;
}

export function creditShortfall(cost?: number, available?: number): number {
  if (cost === undefined || available === undefined || isUnlimitedCredits(available)) return 0;
  return Math.max(0, cost - available);
}

export interface CreditShortfall {
  title: string;
  cost: number;
  available: number;
}

type ShortfallListener = (notice: CreditShortfall) => void;
const shortfallListeners = new Set<ShortfallListener>();

export function onCreditShortfall(listener: ShortfallListener) {
  shortfallListeners.add(listener);
  return () => {
    shortfallListeners.delete(listener);
  };
}

// Only personal balance failures qualify. Rate limits and platform quotas also use HTTP 429.
export function reportCreditShortfall(title: string, cost?: number, available?: number) {
  if (typeof cost !== "number" || typeof available !== "number" || !creditShortfall(cost, available)) return;
  for (const listener of shortfallListeners) listener({ title, cost, available });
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
  const planMultiplier = (usesAgentHarness ? 3 : 1) * Math.ceil(count / DIRECTION_BATCH_SIZE);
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
export function platformQuality(
  service: Pick<Capabilities, "catalog" | "tier">,
  preferred: Quality,
  task?: CloudTask,
) {
  const choices: Quality[] = [preferred, "balanced", "fast", "high"];
  return choices.find((q) =>
    (!service.tier || service.tier.allowedQualities.includes(q)) &&
    (task ? service.catalog[q]?.[task] : Object.keys(service.catalog[q] ?? {}).length > 0),
  );
}

/** Old catalogs did not expose the compatible subset of the edit route. */
export function multiImageEdit(offer?: Offer): Offer | undefined {
  if (!offer || offer.multiImage === false) return;
  if (offer.multiImage) return { ...offer, ...offer.multiImage, backup: offer.multiImage.backup };
  const url = offer.provider === "火山方舟" ? "https://ark.cn-beijing.volces.com/api/v3"
    : offer.provider === "OpenRouter" ? "https://openrouter.ai/api/v1" : "";
  return supportsMultiImageModel(url, offer.model) ? offer : undefined;
}

export function configForImageReferences(cfg: AiConfig): AiConfig {
  const p = cfg.platform;
  if (!p) return cfg;
  const choices: Quality[] = [p.quality, "balanced", "fast", "high"];
  for (const quality of new Set(choices)) {
    if (p.tier && !p.tier.allowedQualities.includes(quality)) continue;
    const routes = quality === p.quality ? p.routes : p.catalog?.[quality];
    const edit = multiImageEdit(routes?.edit);
    if (routes && edit) return withRoutes(cfg, p, quality, { ...routes, edit });
  }
  return cfg;
}

/** Use another permitted platform tier only when the preferred one lacks this task. */
export function configForTask(cfg: AiConfig, task: CloudTask): AiConfig {
  const p = cfg.platform;
  if (!p?.catalog || p.routes[task]) return cfg;
  const quality = platformQuality({ catalog: p.catalog, tier: p.tier }, p.quality, task);
  if (!quality) return cfg;
  return withRoutes(cfg, p, quality, p.catalog[quality]);
}

function withRoutes(cfg: AiConfig, p: PlatformConfig, quality: Quality, routes: Catalog[Quality]): AiConfig {
  return {
    ...cfg,
    model: routes.plan?.model ?? routes.vision?.model ?? "",
    imageModel: routes.edit?.model ?? "",
    textImageModel: routes.generate?.model ?? "",
    maskModel: routes.mask?.model ?? "",
    platform: { ...p, quality, routes },
  };
}

export function effectiveConfig(
  mode: ServiceMode,
  quality: Quality,
  dev: AiConfig,
  service?: Capabilities,
): AiConfig {
  const selected = service && platformQuality(service, quality);
  const platformRoutes = selected ? service!.catalog[selected] : {};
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
            quality: selected ?? quality,
            routes,
            catalog: service?.catalog,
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
  if (!Number.isFinite(cost) || cost < 0 || !Number.isInteger(count) || count < 1)
    throw new Error("平台报价无效，请稍后重试");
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
  if (res.status === 401) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || "登录已过期，请重新登录");
  }
  if (res.status === 403) throw new Error("该账号未获内测邀请，仍可使用本机编辑");
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `无法读取平台能力（HTTP ${res.status}）`);
  }
  const data = await res.json();
  if (!data.catalog || !Number.isFinite(data.usage?.available) || !Number.isFinite(data.maxTask))
    throw new Error("平台未返回有效用量或报价");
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
    if (res.status === 429)
      reportCreditShortfall(taskNames[task], result?.shortfall?.cost, result?.shortfall?.available);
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
    if (res.status === 429)
      reportCreditShortfall(taskNames[task], data?.shortfall?.cost, data?.shortfall?.available);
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
  result?: { requestId?: string; items?: PlatformResult["items"] };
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

export interface CreatedPaymentOrder {
  orderId: string;
  packId: string;
  packName: string;
  credits: number;
  amount: number;
  channel: PaymentChannel;
  tradeNo?: string;
  payUrl?: string;
  qrCode?: string;
  qrImage?: string;
}

export interface PaymentOrderStatus {
  orderId: string;
  status: "pending" | "paid" | "failed" | "expired";
  createdAt: number;
  warning?: string;
  credits: number;
  amount: number;
  channel: PaymentChannel;
  paidAt?: number;
}

export async function createPaymentOrder(
  packId: string,
  channel: PaymentChannel,
): Promise<{ order?: CreatedPaymentOrder; error?: string }> {
  try {
    const res = await fetch("/api/v1/payments/create", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ packId, channel }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as CreatedPaymentOrder & { error?: string };
    if (!res.ok) {
      return { error: json.error || `创建支付订单失败（HTTP ${res.status}）` };
    }
    return { order: json };
  } catch (err) {
    return {
      error: err instanceof Error ? `创建支付订单失败：${err.message}` : "网络异常，请稍后重试",
    };
  }
}

export async function fetchPaymentOrderStatus(
  orderId: string,
): Promise<{ status?: PaymentOrderStatus; error?: string }> {
  try {
    const res = await fetch(`/api/v1/payments/status?orderId=${encodeURIComponent(orderId)}`, {
      method: "GET",
      redirect: "error",
      headers: await authHeaders(),
      signal: AbortSignal.timeout(8_000),
    });
    const json = (await res.json().catch(() => ({}))) as PaymentOrderStatus & { error?: string };
    if (!res.ok) {
      return { error: json.error || `查询订单状态失败（HTTP ${res.status}）` };
    }
    if (json.orderId !== orderId || !["pending", "paid", "expired", "failed"].includes(json.status))
      return { error: "订单状态不匹配，请重新查询" };
    return { status: json };
  } catch {
    return { error: "网络异常，暂时无法查询支付状态" };
  }
}

export interface PaymentHistory {
  orders: PaymentOrderStatus[];
  ledger: {
    id: number;
    kind: "welcome" | "recharge" | "grant" | "hold" | "refund";
    ref?: string | null;
    jobStatus?: string | null;
    time: number;
    delta: number;
    balance: number;
  }[];
}

export async function fetchPaymentHistory(): Promise<PaymentHistory> {
  const response = await fetch("/api/v1/payments/history", {
    headers: await authHeaders(), redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("无法读取积分记录");
  return response.json();
}

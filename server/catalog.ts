import { createHash } from "node:crypto";
import {
  defaultCatalog,
  qualityNames,
  taskNames,
  type EditIntent,
  type Quality,
  type CloudTask,
  type Offer,
} from "../src/core/platform.ts";
import { supportsMultiImageModel } from "../src/core/ai/providerAdapters.ts";
import { resolveEnvApiKey } from "./modelKeys.ts";
type Env = Record<string, string>;
export interface Candidate {
  url: string;
  key: string;
  model: string;
  provider: string;
  units: number;
  jsonSchema: boolean;
  gateway?: boolean;
}
export type Plan = { offer: Offer; primary: Candidate; backup?: Candidate };
const providers = {
  or: { url: "https://openrouter.ai/api/v1", name: "OpenRouter" },
  openai: { url: "https://api.openai.com/v1", name: "OpenAI" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai", name: "Gemini" },
  ark: { url: "https://ark.cn-beijing.volces.com/api/v3", name: "火山方舟" },
  sf: { url: "https://api.siliconflow.cn/v1", name: "硅基流动" },
  dash: { url: "https://dashscope.aliyuncs.com/compatible-mode/v1", name: "阿里云百炼" },
};
type Provider = keyof typeof providers | "gateway";

export function normalizeGatewayUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || !URL.canParse(trimmed)) return undefined;
  const parsed = new URL(trimmed);
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return undefined;
  }
  return parsed.toString().replace(/\/+$/, "");
}
export function limit(raw: string | undefined, defaultValue: number) {
  if (raw == null || raw === "") return defaultValue;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n < 1e7 ? n : 0;
}
function defaultModel(id: Provider, quality: Quality, task: CloudTask): string | undefined {
  switch (id) {
    case "gateway":
      if (task === "plan") return `altera-plan-${quality}`;
      if (task === "vision") return `altera-vision-${quality}`;
      if (task === "generate") return `altera-image-${quality}`;
      if (task === "edit") return `altera-edit-${quality}`;
      return undefined;
    case "or":
      if (task === "plan" || task === "vision") {
        return quality === "high" ? "openai/gpt-6.3-astra" : "google/gemini-2.5-flash";
      }
      if (task === "generate" || task === "edit") {
        return quality === "fast"
          ? "google/gemini-2.5-flash-image"
          : quality === "balanced"
            ? "black-forest-labs/flux.2-pro"
            : "openai/gpt-5-image";
      }
      return undefined;
    case "gemini":
      if (task === "plan" || task === "vision") {
        return quality === "high" ? "gemini-2.5-pro" : "gemini-2.5-flash";
      }
      return undefined;
    case "openai":
      if (task === "plan") return quality === "high" ? "gpt-4o" : "gpt-4o-mini";
      if (task === "vision") return quality === "fast" ? "gpt-4o-mini" : "gpt-4o";
      if (task === "generate" || task === "edit" || task === "mask") return "gpt-image-1";
      return undefined;
    case "ark":
      if (task === "plan") {
        return quality === "fast" ? "doubao-1-5-lite-32k-250115" : "doubao-1-5-pro-32k-250115";
      }
      if (task === "vision") {
        return quality === "fast"
          ? "doubao-1-5-vision-lite-250315"
          : "doubao-1-5-vision-pro-32k-250115";
      }
      if (task === "generate" || task === "edit") {
        return quality === "high"
          ? "doubao-seedream-5-0-pro-260628"
          : "doubao-seedream-4-0-20260415";
      }
      return undefined;
    case "dash":
      if (task === "plan") {
        return quality === "fast" ? "qwen-flash" : quality === "balanced" ? "qwen-plus" : "qwen-max";
      }
      if (task === "vision") {
        return quality === "fast" ? "qwen3-vl-flash" : "qwen3-vl-plus";
      }
      return undefined;
    case "sf":
      if (task === "plan" || task === "vision") return "Qwen/Qwen3-VL-32B-Instruct";
      if (task === "generate") return "Qwen/Qwen-Image";
      if (task === "edit") return "Qwen/Qwen-Image-Edit-2509";
      return undefined;
  }
}
function defaultUnits(id: Provider, quality: Quality, task: CloudTask): number {
  if (id === "gateway") {
    if (task === "plan") return quality === "high" ? 3 : 1;
    if (task === "vision") return quality === "high" ? 4 : 2;
    return quality === "fast" ? 4 : quality === "balanced" ? 6 : 10;
  }
  const isProOverseas = quality === "high" && (id === "or" || id === "openai" || id === "gemini");
  if (task === "plan") return isProOverseas ? 3 : 1;
  if (task === "vision") return isProOverseas ? 4 : 2;
  if (id === "or") return quality === "fast" ? 4 : quality === "balanced" ? 6 : 10;
  if (id === "ark" && quality === "high") return 10;
  return id === "openai" ? 10 : 5;
}
function providerOrder(quality: Quality, task: CloudTask): Provider[] {
  const isText = task === "plan" || task === "vision";
  if (quality === "fast") {
    // 统一网关优先；未配置网关时优先国内直连，低成本极速，海外兜底
    return ["gateway", "dash", "ark", "sf", "gemini", "or", "openai"];
  }
  if (quality === "balanced") {
    // 统一网关优先；均衡档规划看图优先 OpenRouter/Gemini，国内直连兜底；生图优先国内直连（即梦/硅基）
    return isText
      ? ["gateway", "or", "gemini", "ark", "sf", "dash", "openai"]
      : ["gateway", "ark", "sf", "openai", "dash", "or", "gemini"];
  }
  // 统一网关优先；高质量档（Pro/高积分）：优先海外顶级模型，国内强模兜底
  return isText
    ? ["gateway", "or", "openai", "gemini", "ark", "dash", "sf"]
    : ["gateway", "openai", "ark", "sf", "dash", "or", "gemini"];
}
export function preferCandidateForIntent(
  plan: Plan,
  quality: Quality,
  intent?: EditIntent,
): { primary: Candidate; backup?: Candidate } {
  if (!intent || intent === "photo_edit" || !plan.backup || plan.primary.gateway) {
    return { primary: plan.primary, backup: plan.backup };
  }
  const order: string[] =
    intent === "page_style"
      ? quality === "high"
        ? ["OpenRouter", "OpenAI", "火山方舟", "硅基流动", "阿里云百炼", "Gemini"]
        : ["火山方舟", "OpenRouter", "OpenAI", "硅基流动", "阿里云百炼", "Gemini"]
      : ["硅基流动", "火山方舟", "OpenRouter", "OpenAI", "阿里云百炼", "Gemini"];
  const rank = (c: Candidate) => {
    const idx = order.indexOf(c.provider);
    return idx === -1 ? order.length : idx;
  };
  if (rank(plan.backup) < rank(plan.primary) && plan.backup.units <= plan.offer.units) {
    return { primary: plan.backup, backup: plan.primary };
  }
  return { primary: plan.primary, backup: plan.backup };
}

export const DEPRECATED_MODELS: Record<string, { reason: string; replacement?: string }> = {
  "doubao-seedream-4-0-250828": {
    reason: "火山方舟旧版 Seedream 4.0 已下线（404）",
    replacement: "doubao-seedream-4-0-20260415",
  },
  "doubao-seedream-4-5-251128": {
    reason: "火山方舟 Seedream 4.5 已停止新购（retiring）",
    replacement: "doubao-seedream-4-0-20260415",
  },
  "doubao-seedream-5-0-260128": {
    reason: "火山方舟 Seedream 5.0-lite 已停止新购（retiring）",
    replacement: "doubao-seedream-4-0-20260415",
  },
};

const warnedDeprecated = new Set<string>();

function candidate(
  env: Env,
  id: Provider,
  quality: Quality,
  task: CloudTask,
): Candidate | undefined {
  let serviceUrl: string;
  let serviceName: string;
  let key: string;
  if (id === "gateway") {
    const gatewayUrl = normalizeGatewayUrl(env.ALTERA_GATEWAY_URL);
    const gatewayKey = env.ALTERA_GATEWAY_KEY?.trim() ?? "";
    if (!gatewayUrl || !gatewayKey) return;
    serviceUrl = gatewayUrl;
    serviceName = env.ALTERA_GATEWAY_NAME?.trim() || "AI 网关";
    key = gatewayKey;
  } else {
    const service = providers[id];
    serviceUrl = service.url;
    serviceName = service.name;
    key = resolveEnvApiKey(service.url, env).trim();
    if (!key) return;
  }
  const prefix = "ALTERA_" + id.toUpperCase() + "_" + task.toUpperCase();
  const slot = prefix + "_" + quality.toUpperCase();
  // An operator can opt a model in per capability, or disable it with "-".
  const model = (env[slot] ?? env[prefix] ?? defaultModel(id, quality, task))?.trim();
  if (!model || model === "-" || model.length > 140 || !/^[\w./:@-]+$/.test(model)) return;
  const deprecated = DEPRECATED_MODELS[model];
  if (deprecated && !warnedDeprecated.has(model)) {
    warnedDeprecated.add(model);
    console.warn(
      `[catalog] 检测到已下线/停售模型 ${model}（${deprecated.reason}）${
        deprecated.replacement ? `，建议改为 ${deprecated.replacement}` : ""
      }`,
    );
  }
  // A shared Ark image model carries the same default price across legacy quality slots.
  const sameImageModel = id === "ark" && quality === "high" && (task === "edit" || task === "generate") &&
    model === (env[prefix + "_BALANCED"] ?? env[prefix] ?? defaultModel(id, "balanced", task))?.trim();
  const units = limit(
    env[slot + "_UNITS"] ?? (sameImageModel ? env[prefix + "_BALANCED_UNITS"] : undefined) ?? env[prefix + "_UNITS"],
    defaultUnits(id, sameImageModel ? "balanced" : quality, task),
  );
  if (!units) return;
  const jsonSchema = (task === "plan" || task === "vision") &&
    (env[slot + "_JSON_SCHEMA"] ?? env[prefix + "_JSON_SCHEMA"]) === "1";
  return {
    url: serviceUrl,
    key,
    model,
    provider: serviceName,
    units,
    jsonSchema,
    ...(id === "gateway" ? { gateway: true } : {}),
  };
}
export function multiImageCandidates(plan: Pick<Plan, "primary" | "backup">) {
  return [plan.primary, plan.backup].filter(
    (item): item is Candidate => !!item && supportsMultiImageModel(item.url, item.model),
  );
}

export function buildCatalog(env: Env) {
  const catalog = defaultCatalog();
  const plans = new Map<string, Plan>();
  if (env.ALTERA_PLATFORM_ENABLED !== "1") return { catalog, plans };
  for (const quality of Object.keys(qualityNames) as Quality[]) {
    for (const task of Object.keys(taskNames) as CloudTask[]) {
      const order = providerOrder(quality, task);
      const [primary, backup] = order
        .map((id) => candidate(env, id, quality, task))
        .filter((x): x is Candidate => !!x);
      if (!primary) continue;
      const { model, provider } = primary;
      const alt = backup && backup.provider + " / " + backup.model;
      const units = Math.max(primary.units, backup?.units ?? 0);
      const promptVersion = task === "plan" || task === "vision" ? "canvas.v1" : undefined;
      const version = createHash("sha256")
        .update(JSON.stringify([quality, task, provider, model, alt, primary.units, backup?.units,
          promptVersion, primary.jsonSchema, backup?.jsonSchema]))
        .digest("hex")
        .slice(0, 20);
      const offer: Offer = { model, provider, units, backup: alt, version, promptVersion };
      if (task === "edit") {
        const [first, second] = multiImageCandidates({ primary, backup });
        offer.multiImage = first ? {
          provider: first.provider,
          model: first.model,
          backup: second && second.provider + " / " + second.model,
        } : false;
      }
      catalog[quality][task] = offer;
      plans.set(version, { offer, primary, backup });
    }
  }
  return { catalog, plans };
}

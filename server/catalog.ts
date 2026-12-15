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
import { resolveEnvApiKey } from "./modelKeys.ts";
type Env = Record<string, string>;
export interface Candidate {
  url: string;
  key: string;
  model: string;
  provider: string;
  units: number;
  jsonSchema: boolean;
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
type Provider = keyof typeof providers;
export function limit(raw: string | undefined, defaultValue: number) {
  if (raw == null || raw === "") return defaultValue;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n < 1e7 ? n : 0;
}
function defaultModel(id: Provider, quality: Quality, task: CloudTask): string | undefined {
  switch (id) {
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
          : "doubao-seedream-4-0-250828";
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
  const isProOverseas = quality === "high" && (id === "or" || id === "openai" || id === "gemini");
  if (task === "plan") return isProOverseas ? 3 : 1;
  if (task === "vision") return isProOverseas ? 4 : 2;
  if (id === "or") return quality === "fast" ? 4 : quality === "balanced" ? 6 : 10;
  if (id === "ark" && quality === "high") return 8;
  return id === "openai" ? 10 : 5;
}
function providerOrder(quality: Quality, task: CloudTask): Provider[] {
  const isText = task === "plan" || task === "vision";
  if (quality === "fast") {
    // 免费/快速档：优先国内直连，低成本极速，海外兜底
    return ["dash", "ark", "sf", "gemini", "or", "openai"];
  }
  if (quality === "balanced") {
    // 均衡档：规划看图优先 OpenRouter/Gemini，国内直连兜底；生图优先国内直连（即梦/硅基）
    return isText
      ? ["or", "gemini", "ark", "sf", "dash", "openai"]
      : ["ark", "sf", "openai", "dash", "or", "gemini"];
  }
  // 高质量档（Pro/高积分）：优先海外顶级模型，国内强模兜底
  return isText
    ? ["or", "openai", "gemini", "ark", "dash", "sf"]
    : ["openai", "ark", "sf", "dash", "or", "gemini"];
}
export function preferCandidateForIntent(
  plan: Plan,
  quality: Quality,
  intent?: EditIntent,
): { primary: Candidate; backup?: Candidate } {
  if (!intent || intent === "photo_edit" || !plan.backup) {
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

function candidate(
  env: Env,
  id: Provider,
  quality: Quality,
  task: CloudTask,
): Candidate | undefined {
  const service = providers[id],
    key = resolveEnvApiKey(service.url, env).trim();
  if (!key) return;
  const prefix = "ALTERA_" + id.toUpperCase() + "_" + task.toUpperCase();
  const slot = prefix + "_" + quality.toUpperCase();
  // An operator can opt a model in per capability, or disable it with "-".
  const model = (env[slot] ?? env[prefix] ?? defaultModel(id, quality, task))?.trim();
  if (!model || model === "-" || model.length > 140 || !/^[\w./:@-]+$/.test(model)) return;
  const units = limit(
    env[slot + "_UNITS"] ?? env[prefix + "_UNITS"],
    defaultUnits(id, quality, task),
  );
  if (!units) return;
  const jsonSchema = (task === "plan" || task === "vision") &&
    (env[slot + "_JSON_SCHEMA"] ?? env[prefix + "_JSON_SCHEMA"]) === "1";
  return { url: service.url, key, model, provider: service.name, units, jsonSchema };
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
      const offer = { model, provider, units, backup: alt, version, promptVersion };
      catalog[quality][task] = offer;
      plans.set(version, { offer, primary, backup });
    }
  }
  return { catalog, plans };
}

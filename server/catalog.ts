import { createHash } from "node:crypto";
import {
  defaultCatalog,
  qualityNames,
  taskNames,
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
  sf: { url: "https://api.siliconflow.cn/v1", name: "硅基流动" },
  dash: { url: "https://dashscope.aliyuncs.com/compatible-mode/v1", name: "阿里云百炼" },
};
type Provider = keyof typeof providers;
export function limit(raw: string | undefined, defaultValue: number) {
  if (raw == null || raw === "") return defaultValue;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n < 1e7 ? n : 0;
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
  const defaults: Partial<Record<CloudTask, string>> =
    id === "dash"
      ? {
          plan:
            quality === "fast" ? "qwen-flash" : quality === "balanced" ? "qwen-plus" : "qwen-max",
          vision: quality === "fast" ? "qwen3-vl-flash" : "qwen3-vl-plus",
        }
      : {
          plan: "Qwen/Qwen3-VL-32B-Instruct",
          vision: "Qwen/Qwen3-VL-32B-Instruct",
          generate: "Qwen/Qwen-Image",
          edit: "Qwen/Qwen-Image-Edit-2509",
        };
  const model = (env[slot] ?? env[prefix] ?? defaults[task])?.trim();
  if (!model || model === "-" || model.length > 140 || !/^[\w./:@-]+$/.test(model)) return;
  const units = limit(
    env[slot + "_UNITS"] ?? env[prefix + "_UNITS"],
    task === "plan" ? 1 : task === "vision" ? 2 : 5,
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
      const order: Provider[] = quality === "balanced" ? ["sf", "dash"] : ["dash", "sf"];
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

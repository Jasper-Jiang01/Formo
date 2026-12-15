import { quote, type PlatformConfig, type CloudTask } from "./platform.ts";

export type AiProviderId =
  | "ollama"
  | "siliconflow"
  | "openrouter"
  | "dashscope"
  | "ark"
  | "gemini"
  | "openai"
  | "custom";

export interface AiConfig {
  platform?: PlatformConfig;
  enabled: boolean;
  provider: AiProviderId;
  baseUrl: string;
  apiKey: string;
  rememberKey: boolean;
  model: string;
  imageModel: string;
  textImageModel?: string;
  maskModel?: string;
}

export interface AiPreset {
  id: AiProviderId;
  label: string;
  badge: string;
  baseUrl: string;
  defaultModel: string;
  defaultImageModel: string;
  hint: string;
}

export const AI_PRESETS: AiPreset[] = [
  {
    id: "ollama",
    label: "本地 Ollama / LM Studio",
    badge: "零成本",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5vl:7b",
    defaultImageModel: "",
    hint: "本机免费运行，支持 Qwen2.5-VL / Qwen3，数据不出本地",
  },
  {
    id: "siliconflow",
    label: "硅基流动 SiliconFlow",
    badge: "国内直连",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen3-VL-32B-Instruct",
    defaultImageModel: "Qwen/Qwen-Image-Edit-2509",
    hint: "国内直连速度快，支持 Qwen3-VL 看图规划 + Qwen-Image-Edit 图片编辑",
  },
  {
    id: "dashscope",
    label: "通义千问 DashScope",
    badge: "国内直连",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-vl-max",
    defaultImageModel: "",
    hint: "阿里云百炼 OpenAI 兼容接口，中文设计语义理解优秀",
  },
  {
    id: "ark",
    label: "火山方舟 豆包 / 即梦",
    badge: "国内顶配生图",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-vision-pro-32k-250115",
    defaultImageModel: "doubao-seedream-4-0-250828",
    hint: "国内直连，豆包多模态看图规划 + 即梦 Seedream 4.0 高质感文生图与参考图风格编辑",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    badge: "多模型聚合",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    defaultImageModel: "google/gemini-2.5-flash-image",
    hint: "单 Key 切换 Gemini (Nano Banana) / GPT Image / FLUX / Claude",
  },
  {
    id: "gemini",
    label: "Gemini OpenAI 兼容",
    badge: "极速多模态",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    defaultImageModel: "",
    hint: "多模态看图拆解极快，性价比极高",
  },
  {
    id: "openai",
    label: "OpenAI",
    badge: "顶级生图",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    defaultImageModel: "gpt-image-1",
    hint: "GPT-4o 规划看图 + gpt-image-1 高精度生图与改图",
  },
  {
    id: "custom",
    label: "自定义兼容端点",
    badge: "BYOK",
    baseUrl: "http://127.0.0.1:11440/v1",
    defaultModel: "qwen2.5-coder:1.5b",
    defaultImageModel: "",
    hint: "兼容任意 OpenAI /v1/chat/completions 协议服务",
  },
];

const CONFIG_KEY = "altera_v1_ai_config";
const SESSION_KEY = "altera_v1_api_key";

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  provider: "siliconflow",
  baseUrl: "https://api.siliconflow.cn/v1",
  apiKey: "",
  rememberKey: false,
  model: "Qwen/Qwen3-VL-32B-Instruct",
  imageModel: "Qwen/Qwen-Image-Edit-2509",
};

export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl.trim());
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "0.0.0.0" ||
      hostname === "[::1]" ||
      hostname.endsWith(".local") ||
      /^192\.168\./.test(hostname) ||
      /^10\./.test(hostname)
    );
  } catch {
    return false;
  }
}

export function needsApiKey(cfg: AiConfig): boolean {
  return cfg.enabled && !cfg.platform && !isLocalBaseUrl(cfg.baseUrl) && !cfg.apiKey.trim();
}

export function loadAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AiConfig>) : {};
    const key = sessionStorage.getItem(SESSION_KEY);
    const session = key?.startsWith("{") ? JSON.parse(key) : null;
    const sessionKey = session?.baseUrl === parsed.baseUrl ? session?.apiKey || "" : "";
    return {
      ...DEFAULT_AI_CONFIG,
      ...parsed,
      platform: undefined,
      apiKey: parsed.rememberKey ? parsed.apiKey || sessionKey : sessionKey,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(cfg: AiConfig): boolean {
  try {
    const toPersist: AiConfig = {
      ...cfg,
      apiKey: cfg.rememberKey ? cfg.apiKey : "",
    };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(toPersist));
    if (cfg.apiKey)
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey }),
      );
    else sessionStorage.removeItem(SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

export function imageRoute(cfg: AiConfig, source: boolean, mask = false, extend = false) {
  if (cfg.platform) {
    if (extend && !source) throw new Error("扩图需要主图");
    const task: CloudTask = extend ? "extend" : mask ? "mask" : source ? "edit" : "generate";
    const { offer } = quote(cfg.platform, task);
    return { model: offer.model, multipart: mask || extend };
  }
  if (extend && !cfg.maskModel?.trim()) throw new Error("扩图需要配置支持遮罩的编辑模型");
  const multipart = source && (mask || extend) && !!cfg.maskModel?.trim();
  const model = multipart
    ? cfg.maskModel!.trim()
    : (!source && cfg.textImageModel?.trim()) || cfg.imageModel.trim();
  if (!model) throw new Error("请先设置图片模型");
  if (!source && /Qwen-Image-Edit|inpaint|outpaint|flux.1-fill/i.test(model))
    throw new Error("编辑模型需要主图，请设置文生图模型");
  if (
    source &&
    !multipart &&
    /(?:^|\/)(?:Qwen-Image(?:-\d+)?|FLUX\.1-(?:dev|schnell)|stable-diffusion-xl-base-1\.0)$/i.test(
      model,
    )
  )
    throw new Error("当前模型只支持文生图，请设置编辑模型");
  return { model, multipart };
}

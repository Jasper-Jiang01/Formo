export type AiProviderId =
  | "ollama"
  | "siliconflow"
  | "openrouter"
  | "dashscope"
  | "gemini"
  | "custom";

export interface AiConfig {
  enabled: boolean;
  provider: AiProviderId;
  baseUrl: string;
  apiKey: string;
  rememberKey: boolean;
  model: string;
  imageModel: string;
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
    defaultModel: "Qwen/Qwen2.5-VL-72B-Instruct",
    defaultImageModel: "black-forest-labs/FLUX.1-schnell",
    hint: "国内直连速度快，一个 Key 同时支持视觉拆解与 FLUX 生图",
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
    id: "openrouter",
    label: "OpenRouter",
    badge: "多模型聚合",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    defaultImageModel: "",
    hint: "单 Key 切换 Gemini / Claude / GPT / Qwen 视觉模型",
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
  model: "Qwen/Qwen2.5-VL-72B-Instruct",
  imageModel: "",
};

export function loadAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AiConfig>) : {};
    const sessionKey = sessionStorage.getItem(SESSION_KEY) || "";
    return {
      ...DEFAULT_AI_CONFIG,
      ...parsed,
      apiKey: parsed.rememberKey ? parsed.apiKey || sessionKey : sessionKey,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(cfg: AiConfig): void {
  try {
    const toPersist: AiConfig = {
      ...cfg,
      apiKey: cfg.rememberKey ? cfg.apiKey : "",
    };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(toPersist));
    if (cfg.apiKey) sessionStorage.setItem(SESSION_KEY, cfg.apiKey);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage quota errors
  }
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function postProxy(
  cfg: AiConfig,
  endpointPath: string,
  body: Record<string, unknown>,
  timeoutMs = 35000,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch("/api/ai-proxy", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: cfg.baseUrl,
        endpointPath,
        apiKey: cfg.apiKey,
        body,
      }),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // non-JSON response
    }
    if (!res.ok) {
      const msg =
        (typeof json.error === "string"
          ? json.error
          : (json.error as { message?: string } | undefined)?.message) ||
        `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function testAiConnection(
  cfg: AiConfig,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const t0 = performance.now();
  try {
    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        messages: [{ role: "user", content: '请只返回 JSON：{"status":"ok"}' }],
        max_tokens: 32,
        temperature: 0,
      },
      15000,
    );
    const ms = Math.round(performance.now() - t0);
    const choices = data.choices as { message?: { content?: string } }[] | undefined;
    if (!choices?.[0]?.message?.content) {
      return { ok: false, latencyMs: ms, message: "接口已响应，但未返回标准内容" };
    }
    return { ok: true, latencyMs: ms, message: `连接成功 · ${ms}ms` };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      message: err instanceof Error ? err.message : "连接失败",
    };
  }
}

export interface VlmDecomposeResult {
  paletteName?: string;
  layouts?: string[];
  moodTags?: string[];
}

export async function analyzeImageWithVlm(
  dataUrl: string,
  cfg: AiConfig,
): Promise<VlmDecomposeResult | null> {
  if (!cfg.enabled || !cfg.baseUrl || !cfg.model) return null;
  try {
    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        temperature: 0.35,
        max_tokens: 240,
        messages: [
          {
            role: "system",
            content:
              '你是资深视觉设计师。请拆解参考图的设计基因，只返回合法 JSON：{"paletteName":"4字中文色系名","layouts":["从 大图沉浸/票面分区/杂志分栏/模块网格 中选2个"],"moodTags":["3个4字以内中文情绪或材质标签"]}',
          },
          {
            role: "user",
            content: [
              { type: "text", text: "请拆解这张参考图的色系氛围、构图骨架和情绪材质标签。" },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      },
      25000,
    );
    const content = (data.choices as { message?: { content?: string } }[] | undefined)?.[0]
      ?.message?.content;
    if (!content) return null;
    const obj = extractJsonObject(content);
    if (!obj) return null;
    const validLayouts = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
    const layouts = Array.isArray(obj.layouts)
      ? obj.layouts.filter((x): x is string => typeof x === "string" && validLayouts.includes(x))
      : undefined;
    const moodTags = Array.isArray(obj.moodTags)
      ? obj.moodTags.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 4)
      : undefined;
    return {
      paletteName: typeof obj.paletteName === "string" ? obj.paletteName.slice(0, 10) : undefined,
      layouts: layouts?.length ? layouts : undefined,
      moodTags: moodTags?.length ? moodTags : undefined,
    };
  } catch {
    return null;
  }
}

export interface AiDirectionProposal {
  concept: string;
  rationale: string;
  title: string;
  sub: string;
  badge: string;
  cta: string;
  idea: string;
  layout: "hero" | "ticket" | "split" | "grid";
  accent?: string;
}

export async function generateDirectionsWithAi(
  input: {
    briefTitle: string;
    briefText: string;
    idea: string;
    note: string;
    moodTags: string[];
    paletteName: string;
  },
  count: number,
  cfg: AiConfig,
): Promise<AiDirectionProposal[] | null> {
  if (!cfg.enabled || !cfg.baseUrl || !cfg.model) return null;
  try {
    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        temperature: 0.65,
        max_tokens: 680,
        messages: [
          {
            role: "system",
            content:
              '你是中文创意总监。针对同一需求输出彼此有实质差异的设计方向，只返回合法 JSON：{"directions":[{"concept":"4字概念名","rationale":"18字以内中文设计理由","title":"简短主标题","sub":"副标题或时间地点","badge":"简短角标","cta":"按钮词","idea":"情绪关键词","layout":"hero|ticket|split|grid","accent":"#六位十六进制色"}]}',
          },
          {
            role: "user",
            content: `请生成 ${count} 个差异显著的设计方向。\n主题：${input.briefTitle}\n需求：${input.briefText}\n切入点：${input.idea}\n色系：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n额外要求：${input.note || "拉开构图与氛围差异"}`,
          },
        ],
      },
      30000,
    );
    const content = (data.choices as { message?: { content?: string } }[] | undefined)?.[0]
      ?.message?.content;
    if (!content) return null;
    const obj = extractJsonObject(content);
    const arr = obj?.directions;
    if (!Array.isArray(arr) || !arr.length) return null;
    const validLayouts = new Set(["hero", "ticket", "split", "grid"]);
    return arr.slice(0, count).map((item, i) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const lay =
        typeof rec.layout === "string" && validLayouts.has(rec.layout)
          ? (rec.layout as AiDirectionProposal["layout"])
          : (["hero", "ticket", "split", "grid"][i % 4] as AiDirectionProposal["layout"]);
      return {
        concept: typeof rec.concept === "string" ? rec.concept.slice(0, 12) : `方向 ${i + 1}`,
        rationale:
          typeof rec.rationale === "string"
            ? rec.rationale.slice(0, 36)
            : "基于当前需求与参考基因推演",
        title: typeof rec.title === "string" ? rec.title.slice(0, 18) : input.briefTitle,
        sub: typeof rec.sub === "string" ? rec.sub.slice(0, 30) : input.briefText.slice(0, 26),
        badge: typeof rec.badge === "string" ? rec.badge.slice(0, 10) : `NO. 0${i + 7}`,
        cta: typeof rec.cta === "string" ? rec.cta.slice(0, 10) : "立即报名",
        idea: typeof rec.idea === "string" ? rec.idea.slice(0, 12) : input.idea,
        layout: lay,
        accent:
          typeof rec.accent === "string" && /^#[0-9a-f]{6}$/i.test(rec.accent)
            ? rec.accent
            : undefined,
      };
    });
  } catch {
    return null;
  }
}

export async function generateImageWithAi(
  prompt: string,
  cfg: AiConfig,
): Promise<string | null> {
  if (!cfg.enabled || !cfg.baseUrl || !cfg.imageModel) return null;
  try {
    const data = await postProxy(
      cfg,
      "/images/generations",
      {
        model: cfg.imageModel,
        prompt,
        size: "768x1024",
        response_format: "b64_json",
      },
      45000,
    );
    const first = (data.data as { b64_json?: string; url?: string }[] | undefined)?.[0];
    if (first?.b64_json) return `data:image/png;base64,${first.b64_json}`;
    if (first?.url) return first.url;
    return null;
  } catch {
    return null;
  }
}

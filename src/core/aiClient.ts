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
    defaultModel: "Qwen/Qwen3-VL-32B-Instruct",
    defaultImageModel: "Qwen/Qwen-Image-Edit-2509",
    hint: "国内直连速度快，支持 Qwen3-VL 看图规划 + Qwen-Image-Edit 原图级像素修复",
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
  return cfg.enabled && !isLocalBaseUrl(cfg.baseUrl) && !cfg.apiKey.trim();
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
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch("/api/ai-proxy", {
      method: "POST",
      signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: cfg.baseUrl.trim(),
        endpointPath,
        apiKey: cfg.apiKey.trim(),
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
        (typeof json.message === "string" ? json.message : undefined) ||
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

export interface AiCallOutcome<T> {
  data: T | null;
  error?: string;
}

/**
 * 将高分辨率 PNG dataURL 压缩为 <= 768px 的 JPEG，避免国产 VLM 接口因体积过大超时或报 400
 */
const pendingImages = new WeakMap<AbortSignal, Map<string, Promise<string>>>();
function compressForVlm(src: string, signal?: AbortSignal) {
  if (!signal) return encodeImage(src);
  const cache = pendingImages.get(signal) ?? new Map<string, Promise<string>>();
  pendingImages.set(signal, cache);
  if (!cache.has(src)) cache.set(src, encodeImage(src));
  return cache.get(src)!;
}

async function encodeImage(src: string): Promise<string> {
  if (typeof document === "undefined") return src;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片加载失败"));
      el.src = src;
    });
    const maxEdge = 768;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画布不可用");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    throw new Error("参考图压缩失败，已停止发送");
  }
}

export async function analyzeImageWithVlm(
  dataUrl: string,
  cfg: AiConfig,
  signal?: AbortSignal,
): Promise<AiCallOutcome<VlmDecomposeResult>> {
  if (!cfg.enabled) return { data: null };
  if (!cfg.baseUrl.trim() || !cfg.model.trim())
    return { data: null, error: "请填写模型名称和接口地址" };
  try {
    const compactImage = await compressForVlm(dataUrl);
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
              { type: "image_url", image_url: { url: compactImage } },
            ],
          },
        ],
      },
      30000,
      signal,
    );
    const content = (data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message
      ?.content;
    if (!content) return { data: null, error: "视觉模型未返回内容" };
    const obj = extractJsonObject(content);
    if (!obj) return { data: null, error: "视觉模型返回非 JSON 格式" };
    const validLayouts = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
    const layouts = Array.isArray(obj.layouts)
      ? obj.layouts.filter((x): x is string => typeof x === "string" && validLayouts.includes(x))
      : undefined;
    const moodTags = Array.isArray(obj.moodTags)
      ? obj.moodTags
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(0, 4)
      : undefined;
    return {
      data: {
        paletteName: typeof obj.paletteName === "string" ? obj.paletteName.slice(0, 10) : undefined,
        layouts: layouts?.length ? layouts : undefined,
        moodTags: moodTags?.length ? moodTags : undefined,
      },
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "视觉模型调用失败",
    };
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
  visualTreatment?: "clean" | "glass" | "matte" | "duotone";
  target?: "subject" | "background" | "both";
  imagePrompt?: string;
  accent?: string;
}

export async function generateDirectionsWithAi(
  input: {
    mode?: "visual" | "poster";
    visualTarget?: "auto" | "subject" | "background" | "both";
    referenceImages?: string[];
    briefTitle: string;
    briefText: string;
    idea: string;
    note: string;
    moodTags: string[];
    paletteName: string;
    lockedFacts?: { title?: string; sub?: string; badge?: string; cta?: string };
  },
  count: number,
  cfg: AiConfig,
  signal?: AbortSignal,
): Promise<AiCallOutcome<AiDirectionProposal[]>> {
  if (!cfg.enabled) return { data: null };
  if (!cfg.baseUrl.trim() || !cfg.model.trim())
    return { data: null, error: "请填写模型名称和接口地址" };
  const isVisual = input.mode === "visual";
  const targetHint =
    input.visualTarget === "subject"
      ? "【作用范围：仅修改前景主体/图标，严格保持背景不变】"
      : input.visualTarget === "background"
        ? "【作用范围：仅修改背景与环境光影，严格保持前景主体/图标原样不变】"
        : input.visualTarget === "both"
          ? "【作用范围：主体与背景整体融合调色与重塑】"
          : "【作用范围：请根据用户需求自动判断 target 为 subject / background / both】";

  const lockedLines: string[] = [];
  if (!isVisual) {
    if (input.lockedFacts?.title) lockedLines.push(`标题=${input.lockedFacts.title}`);
    if (input.lockedFacts?.sub) lockedLines.push(`时间地点=${input.lockedFacts.sub}`);
    if (input.lockedFacts?.badge) lockedLines.push(`角标=${input.lockedFacts.badge}`);
    if (input.lockedFacts?.cta) lockedLines.push(`按钮=${input.lockedFacts.cta}`);
  }

  const systemPrompt = isVisual
    ? '你是资深视觉与图标修图总监。先仔细观察用户附带的参考图（如有），再针对修图/改色/视觉探索任务输出彼此有实质差异的视觉方案（严禁输出海报文案或按钮）。只返回合法 JSON：{"directions":[{"concept":"4字概念名","rationale":"18字以内中文修改理由","target":"subject|background|both","visualTreatment":"clean|glass|matte|duotone","imagePrompt":"一段精准的英文图像编辑指令（用于 Qwen-Image-Edit，明确说明基于原图保留什么、修改什么，绝不添加任何文字）"}]}'
    : '你是中文创意总监。先观察参考图（如有），再针对同一需求输出彼此有实质差异的设计方向，只返回合法 JSON：{"directions":[{"concept":"4字概念名","rationale":"18字以内中文设计理由","title":"简短主标题","sub":"副标题或时间地点","badge":"简短角标","cta":"按钮词","idea":"情绪关键词","layout":"hero|ticket|split|grid"}]}。若用户提供了【已锁定事实】，必须原样保留，严禁改写或遗漏。';

  const userText = isVisual
    ? `请为以下纯视觉/修图任务生成 ${count} 个差异显著的方案（严禁包含任何海报文字）：\n${targetHint}\n任务：${input.briefTitle}\n具体要求：${input.briefText}\n色系参考：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n补充说明：${input.note || "保持原图结构清晰，精准落实修改意图"}`
    : `请生成 ${count} 个差异显著的设计方向（layout 必须各不相同）。\n主题：${input.briefTitle}\n需求：${input.briefText}\n切入点：${input.idea}\n色系：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n额外要求：${input.note || "拉开构图与氛围差异"}${lockedLines.length ? `\n【已锁定事实，必须原样保留】：${lockedLines.join("；")}` : ""}`;

  try {
    // Attach compressed upstream reference images so VLM actually SEES the user's image!
    const refUrls = (input.referenceImages || []).filter(Boolean).slice(0, 2);
    let userContent: string | Array<{ type: string; text?: string; image_url?: { url: string } }> =
      userText;
    if (refUrls.length > 0) {
      const compressed = await Promise.all(refUrls.map((u) => compressForVlm(u, signal)));
      userContent = [
        { type: "text", text: userText },
        ...compressed.map((url) => ({ type: "image_url", image_url: { url } })),
      ];
    }

    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        temperature: 0.65,
        max_tokens: 900,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      },
      35000,
      signal,
    );
    const content = (data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message
      ?.content;
    if (!content) return { data: null, error: "模型未返回内容" };
    const obj = extractJsonObject(content);
    const arr = obj?.directions;
    if (!Array.isArray(arr) || !arr.length)
      return { data: null, error: "模型返回格式不符合方向 JSON" };
    if (
      arr.length < count ||
      arr
        .slice(0, count)
        .some(
          (item) =>
            !item ||
            typeof item !== "object" ||
            ![item.concept, item.title, item.imagePrompt, item.rationale].some(
              (x) => typeof x === "string" && x.trim(),
            ),
        )
    ) {
      return { data: null, error: "模型返回的有效方向不足" };
    }
    const validLayouts = new Set(["hero", "ticket", "split", "grid"]);
    const validTreatments = new Set(["clean", "glass", "matte", "duotone"]);
    const validTargets = new Set(["subject", "background", "both"]);
    return {
      data: arr.slice(0, count).map((item, i) => {
        const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        const lay =
          typeof rec.layout === "string" && validLayouts.has(rec.layout)
            ? (rec.layout as AiDirectionProposal["layout"])
            : (["hero", "ticket", "split", "grid"][i % 4] as AiDirectionProposal["layout"]);
        const treat =
          typeof rec.visualTreatment === "string" && validTreatments.has(rec.visualTreatment)
            ? (rec.visualTreatment as AiDirectionProposal["visualTreatment"])
            : (["clean", "glass", "matte", "duotone"][
                i % 4
              ] as AiDirectionProposal["visualTreatment"]);
        const target =
          typeof rec.target === "string" && validTargets.has(rec.target)
            ? (rec.target as AiDirectionProposal["target"])
            : undefined;
        return {
          concept: typeof rec.concept === "string" ? rec.concept.slice(0, 12) : `方向 ${i + 1}`,
          rationale:
            typeof rec.rationale === "string"
              ? rec.rationale.slice(0, 36)
              : "基于当前需求与参考基因推演",
          title: typeof rec.title === "string" ? rec.title.slice(0, 18) : input.briefTitle,
          sub: typeof rec.sub === "string" ? rec.sub.slice(0, 30) : input.briefText.slice(0, 26),
          badge: typeof rec.badge === "string" ? rec.badge.slice(0, 10) : "",
          cta: typeof rec.cta === "string" ? rec.cta.slice(0, 10) : "",
          idea: typeof rec.idea === "string" ? rec.idea.slice(0, 12) : input.idea,
          layout: lay,
          visualTreatment: treat,
          target,
          imagePrompt:
            typeof rec.imagePrompt === "string" ? rec.imagePrompt.slice(0, 420) : undefined,
          accent:
            typeof rec.accent === "string" && /^#[0-9a-f]{6}$/i.test(rec.accent)
              ? rec.accent
              : undefined,
        };
      }),
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "创意模型调用失败",
    };
  }
}

/**
 * 真实图像生成 / 原图级图像编辑（支持硅基流动 Qwen/Qwen-Image-Edit-2509 图生图编辑与标准 /images/generations）
 */
export async function generateImageWithAi(
  prompt: string,
  cfg: AiConfig,
  sourceImage?: string,
  signal?: AbortSignal,
): Promise<AiCallOutcome<string>> {
  if (!cfg.enabled || !cfg.baseUrl || !cfg.imageModel) return { data: null };
  try {
    const payload: Record<string, unknown> = {
      model: cfg.imageModel,
      prompt,
      negative_prompt: "text, words, letters, watermark, signature, blurry, distorted, low quality",
      batch_size: 1,
    };
    if (sourceImage) {
      payload.image = await compressForVlm(sourceImage, signal);
    } else {
      payload.image_size = "1024x1024";
    }

    const data = await postProxy(cfg, "/images/generations", payload, 120000, signal);

    // Support both SiliconFlow format (`images: [{ url }]`) and OpenAI format (`data: [{ b64_json | url }]`)
    const sfImages = data.images as { url?: string; b64_json?: string }[] | undefined;
    const oaiData = data.data as { b64_json?: string; url?: string }[] | undefined;
    const first = sfImages?.[0] || oaiData?.[0];
    if (first?.b64_json) return { data: `data:image/png;base64,${first.b64_json}` };
    if (first?.url) return { data: first.url };
    return { data: null, error: "生图接口未返回图片 URL 或 base64" };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "图像编辑/生图模型调用失败",
    };
  }
}

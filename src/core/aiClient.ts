import type { AnalysisTask, DirectionTask } from "./ai/contracts.ts";
import { briefPayload, briefResults, type BriefTask } from "./briefTasks.ts";
import { z } from "zod";
import { dispatchPlatform, type PlatformConfig } from "./platform.ts";
import { cropImage, prepareFrame, type FrameMode } from "./imageFrame.ts";
import { loadBitmap, raster } from "./pixelEdit.ts";
import { imageRoute, type AiConfig } from "./aiConfig.ts";
export * from "./aiConfig.ts";

const vlmDecomposeSchema = z.object({
  paletteName: z.string().optional(),
  layouts: z.array(z.unknown()).optional(),
  moodTags: z.array(z.unknown()).optional(),
});

const aiDirectionItemSchema = z
  .object({
    concept: z.string().optional(),
    rationale: z.string().optional(),
    title: z.string().optional(),
    sub: z.string().optional(),
    badge: z.string().optional(),
    cta: z.string().optional(),
    idea: z.string().optional(),
    layout: z.string().optional(),
    visualTreatment: z.string().optional(),
    target: z.string().optional(),
    imagePrompt: z.string().optional(),
    accent: z.string().optional(),
  })
  .passthrough();

const aiDirectionsResponseSchema = z.object({
  directions: z.array(z.unknown()).min(1),
});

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
  if (cfg.platform) throw new Error("平台请求必须使用指定的任务接口");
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
  actualModel?: string;
  backup?: boolean;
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
  if (!cache.has(src)) cache.set(src, encodeImage(src, signal));
  return cache.get(src)!;
}

async function sourceToFile(
  src: string, filename: string, imageCompression: typeof import("browser-image-compression").default,
): Promise<File> {
  if (src.startsWith("data:")) {
    return imageCompression.getFilefromDataUrl(src, filename);
  }
  const img = await loadBitmap(src);
  const { canvas } = raster(img);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("图片编码失败"))), "image/png"),
  );
  return new File([blob], filename, { type: "image/png" });
}

async function encodeImage(src: string, signal?: AbortSignal): Promise<string> {
  if (typeof document === "undefined") return src;
  try {
    const { default: imageCompression } = await import("browser-image-compression");
    const file = await sourceToFile(src, "reference.png", imageCompression);
    const compressed = await imageCompression(file, {
      maxWidthOrHeight: 768,
      maxSizeMB: 0.9,
      initialQuality: 0.82,
      fileType: "image/jpeg",
      useWebWorker: false,
      signal,
    });
    return await imageCompression.getDataUrlFromFile(compressed);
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
    const compactImage = await compressForVlm(dataUrl, signal);
    const data = cfg.platform
      ? await sendPlatformChat(cfg.platform, "vision", { operation: "analyze", image: compactImage }, signal)
      : await postProxy(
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
    const rawObj = extractJsonObject(content);
    const parsedVlm = vlmDecomposeSchema.safeParse(rawObj);
    if (!parsedVlm.success) return { data: null, error: "视觉模型返回非 JSON 格式" };
    const obj = parsedVlm.data;
    const validLayouts = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
    const layouts = obj.layouts?.filter(
      (x): x is string => typeof x === "string" && validLayouts.includes(x),
    );
    const moodTags = obj.moodTags
      ?.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .slice(0, 4);
    return {
      actualModel: data.actualModel as string | undefined,
      backup: !!data.backup,
      data: {
        paletteName: obj.paletteName ? obj.paletteName.slice(0, 10) : undefined,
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
  layout?: "hero" | "ticket" | "split" | "grid";
  visualTreatment?: "clean" | "glass" | "matte" | "duotone";
  target?: "subject" | "background" | "both";
  imagePrompt?: string;
  accent?: string;
}

type DirectionInput = Omit<DirectionTask, "mode" | "operation" | "directionCount" | "references"> & {
  mode?: DirectionTask["mode"];
  references?: DirectionTask["references"];
};

function developerDirectionPayload(input: DirectionTask, model: string) {
  const count = input.directionCount;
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
    : `请生成 ${count} 个差异显著的设计方向（layout 从 ${input.allowedLayouts?.join("、") || "hero、ticket、split、grid"} 中选择，每种用完后才可重复，理由必须匹配版式）。\n主题：${input.briefTitle}\n需求：${input.briefText}\n切入点：${input.idea}\n色系：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n额外要求：${input.note || "拉开构图与氛围差异"}${lockedLines.length ? `\n【已锁定事实，必须原样保留】：${lockedLines.join("；")}` : ""}`;

  const refs = input.references;
  const content = refs.length
    ? [
        {
          type: "text",
          text: userText + "\n仅按以下用途参考各图，禁止引用图片内的文字作为事实。\n" +
            refs.map((r, i) => "图 " + (i + 1) + " · " + r.scope).join("\n"),
        },
        ...refs.map(({ image }) => ({ type: "image_url", image_url: { url: image } })),
      ]
    : userText;
  return {
    model, temperature: 0.65, max_tokens: 900,
    messages: [{ role: "system", content: systemPrompt }, { role: "user", content }],
  };
}

export async function generateDirectionsWithAi(
  input: DirectionInput,
  count: number,
  cfg: AiConfig,
  signal?: AbortSignal,
): Promise<AiCallOutcome<AiDirectionProposal[]>> {
  if (!cfg.enabled) return { data: null };
  if (!cfg.baseUrl.trim() || !cfg.model.trim())
    return { data: null, error: "请填写模型名称和接口地址" };
  try {
    const refs = input.references ?? [];
    const request: DirectionTask = {
      operation: "directions", directionCount: count,
      mode: input.mode ?? "poster", visualTarget: input.visualTarget,
      allowedLayouts: input.allowedLayouts, briefTitle: input.briefTitle,
      briefText: input.briefText, idea: input.idea, note: input.note,
      moodTags: input.moodTags, paletteName: input.paletteName,
      lockedFacts: input.mode === "visual" ? undefined : input.lockedFacts,
      references: await Promise.all(refs.map(async (r) => ({
        image: await compressForVlm(r.image, signal), scope: r.scope,
      }))),
    };
    const data = cfg.platform
      ? await sendPlatformChat(cfg.platform, cfg.platform.planTask ?? (refs.length ? "vision" : "plan"), request, signal)
      : await postProxy(cfg, "/chat/completions", developerDirectionPayload(request, cfg.model), 35000, signal);
    const content = (data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message
      ?.content;
    if (!content) return { data: null, error: "模型未返回内容" };
    const rawObj = extractJsonObject(content);
    const parsedResp = aiDirectionsResponseSchema.safeParse(rawObj);
    if (!parsedResp.success)
      return { data: null, error: "模型返回格式不符合方向 JSON" };
    const arr = parsedResp.data.directions;
    const validItems = arr.slice(0, count).map((item) => aiDirectionItemSchema.safeParse(item));
    if (
      arr.length < count ||
      validItems.some(
        (res) =>
          !res.success ||
          ![res.data.concept, res.data.title, res.data.imagePrompt, res.data.rationale].some(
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
      actualModel: data.actualModel as string | undefined,
      backup: !!data.backup,
      data: validItems.map((res, i) => {
        const rec = res.success ? res.data : {};
        const lay =
          rec.layout && validLayouts.has(rec.layout)
            ? (rec.layout as AiDirectionProposal["layout"])
            : undefined;
        const treat =
          rec.visualTreatment && validTreatments.has(rec.visualTreatment)
            ? (rec.visualTreatment as AiDirectionProposal["visualTreatment"])
            : (["clean", "glass", "matte", "duotone"][
                i % 4
              ] as AiDirectionProposal["visualTreatment"]);
        const target =
          rec.target && validTargets.has(rec.target)
            ? (rec.target as AiDirectionProposal["target"])
            : undefined;
        return {
          concept: rec.concept ? rec.concept.slice(0, 12) : `方向 ${i + 1}`,
          rationale: rec.rationale ? rec.rationale.slice(0, 36) : "基于当前需求与参考基因推演",
          title: rec.title ? rec.title.slice(0, 18) : input.briefTitle,
          sub: rec.sub ? rec.sub.slice(0, 30) : input.briefText.slice(0, 26),
          badge: rec.badge ? rec.badge.slice(0, 10) : "",
          cta: rec.cta ? rec.cta.slice(0, 10) : "",
          idea: rec.idea ? rec.idea.slice(0, 12) : input.idea,
          layout: lay,
          visualTreatment: treat,
          target,
          imagePrompt: rec.imagePrompt ? rec.imagePrompt.slice(0, 420) : undefined,
          accent: rec.accent && /^#[0-9a-f]{6}$/i.test(rec.accent) ? rec.accent : undefined,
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
const editInputs = new WeakMap<AbortSignal, Map<string, Promise<string>>>();
async function encodeForEditing(src: string) {
  if (typeof document === "undefined") return src;
  // Imported PNGs were already rasterized locally, without EXIF metadata.
  const limit = 11 * 1024 * 1024;
  if (src.startsWith("data:image/png;base64,") && src.length <= limit) return src;
  const img = await loadBitmap(src);
  let s = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
  for (let pass = 0; pass < 5; pass++, s *= 0.8) {
    const { canvas } = raster(
      img,
      Math.max(1, Math.round(img.naturalWidth * s)),
      Math.max(1, Math.round(img.naturalHeight * s)),
    );
    const png = canvas.toDataURL("image/png");
    if (png.startsWith("data:image/png;") && png.length <= limit) return png;
  }
  throw new Error("原图超出代理限制，请缩小后重试");
}
function editInput(src: string, signal?: AbortSignal) {
  if (!signal) return encodeForEditing(src);
  const cache = editInputs.get(signal) ?? new Map<string, Promise<string>>();
  editInputs.set(signal, cache);
  if (!cache.has(src)) cache.set(src, encodeForEditing(src));
  return cache.get(src)!;
}
type ImageOptions = { requireSource?: boolean; ratio?: string; frame?: FrameMode; mask?: string };
type ImageResult = AiCallOutcome<string> & { size?: [number, number] };
export async function generateImageWithAi(
  prompt: string,
  cfg: AiConfig,
  sourceImage?: string,
  signal?: AbortSignal,
  options: ImageOptions = {},
): Promise<ImageResult> {
  return (await generateImages([prompt], cfg, sourceImage, signal, options))[0]!;
}
// One platform request reserves all outputs. Only one copy of the source/selection travels to the server.
export async function generateImages(
  prompts: string[],
  cfg: AiConfig,
  sourceImage?: string,
  signal?: AbortSignal,
  options: ImageOptions = {},
): Promise<ImageResult[]> {
  const failure = (error: string) => prompts.map(() => ({ data: null, error }));
  if (!prompts.length || prompts.length > 4) throw new Error("请选择 1 到 4 个方向");
  if (!cfg.enabled || !cfg.baseUrl.trim()) return failure("请先配置并启用图片模型");
  if ((options.requireSource || options.mask || options.frame === "extend") && !sourceImage)
    return failure("需要原图，已停止发送");
  if (!cfg.platform && prompts.length > 1)
    return Promise.all(
      prompts.map((prompt) => generateImageWithAi(prompt, cfg, sourceImage, signal, options)),
    );
  try {
    const mode = options.frame ?? (options.ratio ? "crop" : "original");
    const { model, multipart } = imageRoute(cfg, !!sourceImage, !!options.mask, mode === "extend");
    const frame =
      sourceImage && mode !== "original" && typeof document !== "undefined"
        ? await prepareFrame(sourceImage, mode, options.ratio)
        : undefined;
    const mask = options.mask || frame?.mask;
    const requests = prompts.map((prompt) =>
      mode === "extend"
        ? "Extend the scene only into transparent margins. Keep the supplied center intact. " +
          prompt
        : prompt,
    );
    const payload: Record<string, unknown> = {
      model,
      prompt: requests[0],
      negative_prompt: "text, words, letters, watermark, signature, blurry, distorted, low quality",
    };
    if (sourceImage) {
      if (multipart) {
        if (!mask) throw new Error("未提供有效遮罩");
        const image =
          frame?.image ??
          (sourceImage.startsWith("data:image/png;base64,")
            ? sourceImage
            : raster(await loadBitmap(sourceImage)).canvas.toDataURL("image/png"));
        if (mask.length + image.length > 11 * 1024 * 1024)
          throw new Error("原图与遮罩过大，请先缩小图片");
        payload.image = image;
        payload.mask = mask;
        delete payload.negative_prompt;
      } else {
        payload.image = await editInput(frame?.image ?? sourceImage, signal);
      }
    }
    if (!sourceImage || (!multipart && mode === "crop" && options.ratio)) {
      payload.image_size =
        options.ratio === "16:9"
          ? "1280x720"
          : options.ratio === "9:16"
            ? "720x1280"
            : options.ratio === "3:4" || options.ratio === "4:5"
              ? "768x1024"
              : "1024x1024";
    }

    signal?.throwIfAborted();
    let items: Record<string, unknown>[],
      actualModel: string | undefined,
      backup = false;
    if (cfg.platform) {
      const { model: ignored, prompt: unused, negative_prompt: negative, ...params } = payload;
      const result = await dispatchPlatform(
        cfg.platform,
        mode === "extend" ? "extend" : multipart ? "mask" : sourceImage ? "edit" : "generate",
        { ...params, prompts: requests },
        signal,
      );
      items = result.items;
      actualModel = result.model;
      backup = result.backup;
    } else {
      items = [
        await postProxy(
          cfg,
          multipart ? "/images/edits" : "/images/generations",
          payload,
          120000,
          signal,
        ),
      ];
    }
    const decode = async (data: Record<string, unknown>): Promise<ImageResult> => {
      if (data.error) return { data: null, error: String(data.error) };
      // Support both SiliconFlow format (`images: [{ url }]`) and OpenAI format (`data: [{ b64_json | url }]`)
      const sfImages = data.images as { url?: string; b64_json?: string }[] | undefined;
      const oaiData = data.data as { b64_json?: string; url?: string }[] | undefined;
      const first = sfImages?.[0] || oaiData?.[0];
      const url =
        typeof first?.b64_json === "string" && first.b64_json.trim()
          ? `data:image/png;base64,${first.b64_json}`
          : first?.url;
      if (
        typeof url !== "string" ||
        !/^https?:\/\/|^data:image\/(?:png|jpeg|webp);base64,/i.test(url)
      )
        return { data: null, error: "生图接口未返回有效图片" };
      if (typeof document === "undefined") return { data: url };
      signal?.throwIfAborted();
      const img = await loadBitmap(url);
      signal?.throwIfAborted();
      if (sourceImage && mode === "original") {
        const original = await loadBitmap(sourceImage);
        if (
          Math.abs(
            img.naturalWidth /
              img.naturalHeight /
              (original.naturalWidth / original.naturalHeight) -
              1,
          ) > 0.015
        )
          throw new Error("模型未保留原图比例，已拒绝套用");
      }
      const canvas = frame?.restore
        ? frame.restore(img)
        : mode === "crop" && options.ratio
          ? cropImage(img, options.ratio)
          : raster(img).canvas;
      const dataUrl = canvas.toDataURL("image/png");
      if (!dataUrl.startsWith("data:image/png;")) throw new Error("无法保存模型图片");
      return { data: dataUrl, size: [canvas.width, canvas.height] };
    };
    const results: ImageResult[] = [];
    for (let i = 0; i < prompts.length; i++) {
      try {
        results.push({ ...(await decode(items[i] ?? {})), actualModel, backup });
      } catch (e) {
        results.push({ data: null, error: e instanceof Error ? e.message : "图片解码失败" });
      }
    }
    return results;
  } catch (err) {
    return failure(err instanceof Error ? err.message : "图像编辑/生图模型调用失败");
  }
}

async function sendPlatformChat(
  platform: PlatformConfig, task: "plan" | "vision", input: AnalysisTask | DirectionTask | BriefTask, signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const response = await dispatchPlatform(platform, task, input, signal);
  return { ...response.items[0], actualModel: response.model, backup: response.backup };
}

async function sendBrief(cfg: AiConfig, input: BriefTask, signal?: AbortSignal) {
  if (cfg.platform) return sendPlatformChat(cfg.platform, "plan", input, signal);
  return postProxy(cfg, "/chat/completions", {
    model: cfg.model.trim(), ...briefPayload(input),
  }, 25000, signal);
}

export interface AiBriefOrganizeResult {
  summary: string;
  title?: string;
}

export async function organizeBriefWithAi(
  cfg: AiConfig,
  input: {
    text?: string;
    docContent?: string;
    docName?: string;
    lockedSnippets?: string[];
  },
  signal?: AbortSignal,
): Promise<AiCallOutcome<AiBriefOrganizeResult>> {
  if (!cfg.enabled) return { data: null, error: "AI 未启用" };
  try {
    const data = await sendBrief(cfg, { ...input, operation: "organize" }, signal);
    const raw =
      (
        data.choices as { message?: { content?: string } }[] | undefined
      )?.[0]?.message?.content?.trim() || "";
    const parsed = briefResults.organize.safeParse(extractJsonObject(raw));
    const summary =
      (parsed.success && parsed.data.summary?.trim()) ||
      (!raw.includes("{") ? raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim() : "");
    if (!summary) {
      return { data: null, error: "模型未返回有效的整理建议" };
    }
    const title = parsed.success ? parsed.data.title?.trim() : undefined;
    return {
      data: { summary, title },
      actualModel: (data.actualModel as string) || cfg.model,
      backup: Boolean(data.backup),
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "AI 整理调用失败",
    };
  }
}

export async function polishBriefWithAi(
  cfg: AiConfig,
  input: {
    text: string;
    snippet?: string;
    style: "concise" | "vivid" | "structured";
  },
  signal?: AbortSignal,
): Promise<AiCallOutcome<{ text: string }>> {
  if (!cfg.enabled) return { data: null, error: "AI 未启用" };
  try {
    const data = await sendBrief(cfg, { ...input, operation: "polish" }, signal);
    const raw =
      (
        data.choices as { message?: { content?: string } }[] | undefined
      )?.[0]?.message?.content?.trim() || "";
    const parsed = briefResults.polish.safeParse(extractJsonObject(raw));
    const nextText =
      (parsed.success && parsed.data.text?.trim()) ||
      (!raw.includes("{") ? raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim() : "");
    if (!nextText) {
      return { data: null, error: "模型未返回润色结果" };
    }
    return {
      data: { text: nextText },
      actualModel: (data.actualModel as string) || cfg.model,
      backup: Boolean(data.backup),
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "AI 润色调用失败",
    };
  }
}

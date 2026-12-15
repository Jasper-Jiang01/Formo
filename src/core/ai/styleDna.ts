import { z } from "zod";
import { styleDnaResult } from "./contracts.ts";
import { extractJsonObject, extractMessageText } from "./jsonParse.ts";
import {
  compressForVlm,
  postProxy,
  sendPlatformChat,
  type AiCallOutcome,
} from "./transport.ts";
import type { AiConfig } from "../aiConfig.ts";
import type { StyleDna } from "../types.ts";

const vlmDecomposeSchema = z.object({
  paletteName: z.string().optional(),
  layouts: z.array(z.unknown()).optional(),
  moodTags: z.array(z.unknown()).optional(),
});

export interface VlmDecomposeResult {
  paletteName?: string;
  layouts?: string[];
  moodTags?: string[];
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
      ? await sendPlatformChat(
          cfg.platform,
          "vision",
          { operation: "analyze", image: compactImage },
          signal,
        )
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
    const content = extractMessageText(
      (data.choices as { message?: { content?: unknown } }[] | undefined)?.[0],
    );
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

export function computeStyleSourceHash(images: string[]): string {
  // Fast deterministic FNV-1a 32-bit hash over image lengths + sampled slices.
  let h = 0x811c9dc5;
  for (const img of images) {
    const sample =
      img.length <= 256
        ? img
        : `${img.length}:${img.slice(0, 96)}:${img.slice(Math.floor(img.length / 2), Math.floor(img.length / 2) + 64)}:${img.slice(-96)}`;
    for (let i = 0; i < sample.length; i++) {
      h ^= sample.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x7c;
    h = Math.imul(h, 0x01000193);
  }
  return `sd_${(h >>> 0).toString(36)}_${images.length}`;
}

export async function extractStyleDnaWithVlm(
  images: string[],
  cfg: AiConfig,
  signal?: AbortSignal,
): Promise<AiCallOutcome<Omit<StyleDna, "sourceHash">>> {
  const unique = [...new Set(images.filter(Boolean))].slice(0, 3);
  if (!unique.length || !cfg.enabled) return { data: null };
  if (!cfg.platform && (!cfg.baseUrl.trim() || !cfg.model.trim()))
    return { data: null, error: "请填写模型名称和接口地址" };
  if (cfg.platform && !cfg.platform.routes.vision) return { data: null };
  try {
    const compactImages = await Promise.all(unique.map((img) => compressForVlm(img, signal)));
    const data = cfg.platform
      ? await sendPlatformChat(
          cfg.platform,
          "vision",
          { operation: "style_dna", images: compactImages },
          signal,
        )
      : await postProxy(
          cfg,
          "/chat/completions",
          {
            model: cfg.model,
            temperature: 0.3,
            max_tokens: 420,
            messages: [
              {
                role: "system",
                content:
                  '你是资深 UI 与品牌视觉总监。请只提炼参考情绪板的纯粹视觉风格 DNA，绝对不要描述或照抄图中的具体商品、文字内容或业务文案。只返回合法 JSON：{"summary":"40词以内的英文综合视觉风格描述（配色体系、头图氛围、材质质感与版面气质）","headerStyle":"头图渐变与装饰风格","cardStyle":"卡片底色、圆角与阴影风格","buttonStyle":"按钮与标签风格","spacing":"留白与信息密度"}',
              },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: "请提炼这组情绪板的视觉设计基因（风格 DNA），用于指导其它页面的风格迁移。",
                  },
                  ...compactImages.map((url) => ({ type: "image_url", image_url: { url } })),
                ],
              },
            ],
          },
          45000,
          signal,
        );
    const content = extractMessageText(
      (data.choices as { message?: { content?: unknown } }[] | undefined)?.[0],
    );
    if (!content) return { data: null, error: "视觉模型未返回风格 DNA" };
    const parsed = styleDnaResult.safeParse(extractJsonObject(content));
    if (!parsed.success) return { data: null, error: "风格 DNA 返回格式无效" };
    return {
      actualModel: data.actualModel as string | undefined,
      backup: !!data.backup,
      data: parsed.data,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "情绪板风格提炼失败",
    };
  }
}

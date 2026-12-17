import { z } from "zod";
import type { AiConfig } from "../aiConfig.ts";
import type { VisualDomain, VisualSpec } from "../visualSpec.ts";
import { extractJsonObject, extractMessageText } from "./jsonParse.ts";
import {
  compressForVlm,
  postProxy,
  type AiCallOutcome,
} from "./transport.ts";

export const imageQaSchema = z.object({
  subjectMatch: z.boolean(),
  noGarbledText: z.boolean(),
  exposureOk: z.boolean(),
  domainClean: z.boolean(),
  paletteMatch: z.boolean().optional(),
  aestheticFloor: z.number().min(1).max(5),
  failReason: z.string().nullable().optional(),
});

export type ImageQaResult = z.infer<typeof imageQaSchema>;

export interface ImageQaCandidate<T = string> {
  item: T;
  qa?: ImageQaResult | null;
}

function buildDomainFourthCheck(spec: VisualSpec): string {
  const { locks } = spec;
  if (locks.domain === "poster") {
    if (locks.safeZone !== "auto" && locks.safeZone !== "none") {
      return `domainClean (boolean): Is the explicitly reserved typography safe zone (${locks.safeZone}) calm and uncluttered enough to overlay readable headlines without clashing?`;
    }
    return "domainClean (boolean): Does the composition maintain healthy visual breathing room and clean figure-ground separation without feeling overcrowded?";
  }
  if (locks.domain === "visual_3d") {
    if (locks.backdropIsolation || locks.cameraProjection) {
      return "domainClean (boolean): Is the locked 3D camera perspective consistent, material refined (no cheap plastic glare or melted geometry), and studio backdrop clean for cutout/compositing?";
    }
    return "domainClean (boolean): Are the 3D materials refined (no cheap plastic glare or melted geometry) with coherent lighting and clean sculptural edges?";
  }
  if (locks.allowDeviceMockup) {
    return "domainClean (boolean): Is the UI cleanly presented on the device mockup with aligned layout hierarchy and readable structure?";
  }
  return "domainClean (boolean): Is this a strictly flat 2D orthographic UI screen (NOT a tilted laptop/phone desk photo) with aligned grid hierarchy?";
}

export function buildImageQaSystemPrompt(spec: VisualSpec): string {
  const { locks } = spec;
  const lockedHexes = locks.paletteHexes?.filter(Boolean) ?? [];
  const hasLockedPalette = lockedHexes.length > 0;
  const lines = [
    "You are a strict commercial design QA inspector. Evaluate the generated image against the target visual spec. Be strict, do not be polite.",
    `Domain: ${locks.domain}`,
    `Target Subject: ${locks.subject}`,
    `Reserved Safe Zone: ${locks.safeZone}`,
    ...(hasLockedPalette ? [`Locked Palette Hexes: ${lockedHexes.join(", ")}`] : []),
    `Inspect ONLY these ${hasLockedPalette ? "5" : "4"} hard-fail booleans and 1 aesthetic floor integer (1-5):`,
    "1. subjectMatch (boolean): Does the image accurately depict the Target Subject without major distortion, hallucinated anatomy, or going off-topic?",
    "2. noGarbledText (boolean): Is the image free of garbled text, random fake letters, or watermarks?",
    "3. exposureOk (boolean): Is exposure and contrast healthy? Fail if washed out, foggy/pale, clipped white, or crushed pitch-black.",
    `4. ${buildDomainFourthCheck(spec)}`,
    ...(hasLockedPalette
      ? [
          `5. paletteMatch (boolean): Does the image faithfully respect the Locked Palette Hexes (${lockedHexes.join(", ")}) as its dominant/accent colors without drifting into an unrelated hue family?`,
          "6. aestheticFloor (1-5 integer): 1=unusable/broken, 2=amateur/cheap, 3=acceptable commercial baseline, 4=good, 5=editorial quality.",
          'Return strict JSON only: {"subjectMatch":boolean,"noGarbledText":boolean,"exposureOk":boolean,"domainClean":boolean,"paletteMatch":boolean,"aestheticFloor":number,"failReason":string|null}',
        ]
      : [
          "5. aestheticFloor (1-5 integer): 1=unusable/broken, 2=amateur/cheap, 3=acceptable commercial baseline, 4=good, 5=editorial quality.",
          'Return strict JSON only: {"subjectMatch":boolean,"noGarbledText":boolean,"exposureOk":boolean,"domainClean":boolean,"aestheticFloor":number,"failReason":string|null}',
        ]),
  ];
  return lines.join("\n");
}

export function countHardPasses(qa: ImageQaResult): number {
  return (
    Number(qa.subjectMatch) +
    Number(qa.noGarbledText) +
    Number(qa.exposureOk) +
    Number(qa.domainClean) +
    Number(qa.paletteMatch !== false)
  );
}

export function shouldRetryImageQa(qa: ImageQaResult): boolean {
  return countHardPasses(qa) < 5 || qa.aestheticFloor < 3;
}

export function buildRetryPromptAdjustment(
  basePrompt: string,
  qa: ImageQaResult,
  domain: VisualDomain,
  lockedPaletteHexes?: string[],
): string {
  const reinforcements: string[] = [];
  if (!qa.noGarbledText) {
    reinforcements.push("STRICT: zero letters, zero text, zero watermarks anywhere in the frame");
  }
  if (!qa.exposureOk) {
    reinforcements.push("STRICT: balanced rich exposure and crisp tonal contrast, never washed out or pitch black");
  }
  if (!qa.subjectMatch) {
    reinforcements.push("STRICT: keep the exact target subject centered, anatomically and structurally accurate");
  }
  if (!qa.domainClean) {
    if (domain === "poster") {
      reinforcements.push("STRICT: keep the reserved typography safe zone completely smooth and uncluttered");
    } else if (domain === "visual_3d") {
      reinforcements.push("STRICT: lock exact 3D camera angle, refined studio material, isolated clean solid backdrop");
    } else {
      reinforcements.push("STRICT: flat 2D orthographic UI view only, never tilted device photos, crisp aligned grid");
    }
  }
  if (qa.paletteMatch === false) {
    const hexList = lockedPaletteHexes?.filter(Boolean).join(", ");
    reinforcements.push(
      hexList
        ? `STRICT: strictly adhere to the locked color palette (${hexList}) with zero hue drift`
        : "STRICT: strictly adhere to the locked brand color palette with zero hue drift",
    );
  }
  return reinforcements.length ? `${reinforcements.join(". ")}. ${basePrompt}` : basePrompt;
}

/**
 * Picks the highest-quality candidate after at most 1 silent retry.
 * Priority: more hard checks passed -> higher aestheticFloor -> earlier candidate.
 */
export function pickBestQaCandidate<T>(candidates: ImageQaCandidate<T>[]): ImageQaCandidate<T> {
  if (candidates.length === 0) {
    throw new Error("pickBestQaCandidate requires at least one candidate");
  }
  let best = candidates[0]!;
  let bestScore = best.qa ? countHardPasses(best.qa) * 10 + best.qa.aestheticFloor : -1;
  for (let i = 1; i < candidates.length; i++) {
    const cur = candidates[i]!;
    const score = cur.qa ? countHardPasses(cur.qa) * 10 + cur.qa.aestheticFloor : -1;
    if (score > bestScore) {
      best = cur;
      bestScore = score;
    }
  }
  return best;
}

export async function evaluateGeneratedImageWithVlm(
  imageDataUrl: string,
  spec: VisualSpec,
  cfg: AiConfig,
  signal?: AbortSignal,
): Promise<AiCallOutcome<ImageQaResult>> {
  if (!cfg.enabled) return { data: null, error: "视觉质检未启用" };
  if (cfg.platform) {
    return { data: null, error: "平台托管模式暂未接入 qa_gate 路由，请在直连 VLM 模式或回归脚本中启用" };
  }
  if (!cfg.baseUrl.trim() || !cfg.model.trim()) {
    return { data: null, error: "请先配置视觉质检模型与接口地址" };
  }
  try {
    const compactImage = await compressForVlm(imageDataUrl, signal);
    const systemPrompt = buildImageQaSystemPrompt(spec);
    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        temperature: 0.1,
        max_tokens: 220,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: "Evaluate this generated image and return strict JSON." },
              { type: "image_url", image_url: { url: compactImage } },
            ],
          },
        ],
      },
      20000,
      signal,
    );
    const content = extractMessageText(
      (data.choices as { message?: { content?: unknown } }[] | undefined)?.[0],
    );
    if (!content) return { data: null, error: "视觉质检模型未返回内容" };
    const parsed = imageQaSchema.safeParse(extractJsonObject(content));
    if (!parsed.success) return { data: null, error: "视觉质检返回格式无效" };
    return {
      actualModel: data.actualModel as string | undefined,
      backup: !!data.backup,
      data: parsed.data,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "视觉质检调用失败",
    };
  }
}

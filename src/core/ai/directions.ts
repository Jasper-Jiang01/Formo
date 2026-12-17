import { z } from "zod";
import type { DirectionTask } from "./contracts.ts";
import { extractDirectionsPayload, extractMessageText } from "./jsonParse.ts";
import {
  compressForVlm,
  postProxy,
  sendPlatformChat,
  type AiCallOutcome,
} from "./transport.ts";
import { DIRECTION_BATCH_SIZE, MAX_DIRECTIONS } from "../subscriptions.ts";
import { dispatchPlatformAgentPlan } from "../platform.ts";
import type { AiConfig } from "../aiConfig.ts";

const optStr = z
  .string()
  .nullish()
  .transform((v) => v ?? undefined);

const aiDirectionItemSchema = z
  .object({
    concept: optStr,
    rationale: optStr,
    title: optStr,
    sub: optStr,
    badge: optStr,
    cta: optStr,
    idea: optStr,
    layout: optStr,
    visualTreatment: optStr,
    target: optStr,
    imagePrompt: optStr,
    accent: optStr,
  })
  .passthrough();

const aiDirectionsResponseSchema = z.object({
  directions: z.array(z.unknown()).min(1),
});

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

export type DirectionInput = Omit<
  DirectionTask,
  "mode" | "operation" | "directionCount" | "references"
> & {
  mode?: DirectionTask["mode"];
  references?: DirectionTask["references"];
  paletteColors?: string[];
  lockedColorIndices?: number[];
  paletteOverride?: boolean;
  designIrSummary?: string;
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
    ? '你是资深视觉与图标修图总监。先仔细观察用户附带的参考图（如有），再针对修图/改色/视觉探索任务输出彼此有实质差异的视觉方案（严禁输出海报文案或按钮）。只返回合法 JSON（不要输出解释文字或 Markdown 代码块）：{"directions":[{"concept":"4字概念名","rationale":"18字以内中文修改理由","target":"subject|background|both","visualTreatment":"clean|glass|matte|duotone","imagePrompt":"简明精准的英文图像编辑指令（1-2句、50词以内，用于 Qwen-Image-Edit，明确说明基于原图保留什么、修改什么，绝不添加任何文字）"}]}'
    : '你是中文创意总监。先观察参考图（如有），再针对同一需求输出彼此有实质差异的设计方向，只返回合法 JSON（不要输出解释文字或 Markdown 代码块）：{"directions":[{"concept":"4字概念名","rationale":"18字以内中文设计理由","title":"简短主标题","sub":"副标题或时间地点","badge":"简短角标","cta":"按钮词","idea":"情绪关键词","layout":"hero|ticket|split|grid"}]}。若用户提供了【已锁定事实】，必须原样保留，严禁改写或遗漏。';

  const userText = isVisual
    ? `请为以下纯视觉/修图任务生成 ${count} 个差异显著的方案（严禁包含任何海报文字）：\n${targetHint}\n任务：${input.briefTitle}\n具体要求：${input.briefText}\n色系参考：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n补充说明：${input.note || "保持原图结构清晰，精准落实修改意图"}`
    : `请生成 ${count} 个差异显著的设计方向（layout 从 ${input.allowedLayouts?.join("、") || "hero、ticket、split、grid"} 中选择，每种用完后才可重复，理由必须匹配版式）。\n主题：${input.briefTitle}\n需求：${input.briefText}\n切入点：${input.idea}\n色系：${input.paletteName}\n风格标签：${input.moodTags.join("、")}\n额外要求：${input.note || "拉开构图与氛围差异"}${lockedLines.length ? `\n【已锁定事实，必须原样保留】：${lockedLines.join("；")}` : ""}`;

  const refs = input.references;
  const content = refs.length
    ? [
        {
          type: "text",
          text:
            userText +
            "\n仅按以下用途参考各图，禁止引用图片内的文字作为事实。\n" +
            refs.map((r, i) => "图 " + (i + 1) + " · " + r.scope).join("\n"),
        },
        ...refs.map(({ image }) => ({ type: "image_url", image_url: { url: image } })),
      ]
    : userText;
  return {
    model,
    temperature: 0.65,
    max_tokens: Math.max(1800, count * 600),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content },
    ],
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
  const clampedCount = Math.max(1, Math.min(MAX_DIRECTIONS, Math.round(count)));
  if (clampedCount > DIRECTION_BATCH_SIZE) {
    const collected: AiDirectionProposal[] = [];
    let remaining = clampedCount;
    while (remaining > 0) {
      if (signal?.aborted) return { data: collected.length ? collected : null, error: "已取消生成" };
      const batch = Math.min(DIRECTION_BATCH_SIZE, remaining);
      const seenConcepts = collected
        .map((d) => d.concept)
        .filter(Boolean)
        .slice(-24);
      const batchNote = seenConcepts.length
        ? [input.note, `请提出全新思路，避免与已有方向重复：${seenConcepts.join("、")}`]
            .filter(Boolean)
            .join("\n")
        : input.note;
      const res = await generateDirectionsWithAi(
        { ...input, note: batchNote },
        batch,
        cfg,
        signal,
      );
      if (!res.data?.length) {
        return collected.length ? { data: collected, error: res.error } : res;
      }
      collected.push(...res.data);
      remaining -= res.data.length;
      if (res.data.length < batch) break;
    }
    return { data: collected.slice(0, clampedCount) };
  }
  try {
    const refs = input.references ?? [];
    const request: DirectionTask = {
      operation: "directions",
      directionCount: count,
      mode: input.mode ?? "poster",
      visualTarget: input.visualTarget,
      allowedLayouts: input.allowedLayouts,
      briefTitle: input.briefTitle,
      briefText: input.briefText,
      idea: input.idea,
      note: input.note,
      moodTags: input.moodTags,
      paletteName: input.paletteName,
      lockedFacts: input.mode === "visual" ? undefined : input.lockedFacts,
      references: await Promise.all(
        refs.map(async (r) => ({
          image: await compressForVlm(r.image, signal),
          scope: r.scope,
        })),
      ),
    };
    // 均衡/高质量档位（服务端宣告支持 agentPlan）静默启用 Pi Agent Harness；
    // 无参考图走 plan 候选，1-3 张参考图（含色卡/情绪板）走 vision 多模态候选；
    // 若未提交最终方案（如触达 maxSteps），自动回退单次规划接口。
    const hasAgentRefs = request.references.length > 0;
    const canUseAgentRefs =
      !hasAgentRefs ||
      (request.references.length <= 3 && Boolean(cfg.platform?.routes.vision));
    if (
      cfg.platform &&
      cfg.platform.agentPlan &&
      cfg.platform.quality !== "fast" &&
      canUseAgentRefs &&
      (hasAgentRefs ? cfg.platform.routes.vision : cfg.platform.routes.plan)
    ) {
      const lockedList =
        request.mode === "poster" && request.lockedFacts
          ? Object.values(request.lockedFacts).filter(
              (v): v is string => typeof v === "string" && !!v.trim(),
            )
          : [];
      try {
        const agentResp = await dispatchPlatformAgentPlan(
          cfg.platform,
          {
            mode: request.mode === "visual" ? "visual" : "poster",
            briefText: [request.briefTitle, request.briefText, request.note]
              .filter(Boolean)
              .join(" · "),
            directionCount: count,
            paletteColors: input.paletteColors,
            lockedColorIndices: input.lockedColorIndices,
            paletteOverride: input.paletteOverride,
            designIrSummary: input.designIrSummary,
            allowedLayouts: request.allowedLayouts,
            lockedFacts: lockedList,
            moodTags: request.moodTags,
            hasReferenceImage: hasAgentRefs,
            references: hasAgentRefs ? request.references : undefined,
            maxSteps: 3,
          },
          signal,
        );
        const committed = agentResp.result.plan?.directions;
        if (committed && committed.length >= count) {
          const mapped: AiDirectionProposal[] = committed.slice(0, count).map((d) => ({
            concept: d.concept,
            rationale: d.rationale,
            idea: request.idea || d.concept,
            layout: d.layout,
            target:
              d.editTarget === "icon"
                ? "subject"
                : d.editTarget === "background"
                  ? "background"
                  : "both",
            imagePrompt: d.prompt,
            accent: d.palette[1] || d.palette[0],
            title: request.mode === "poster" ? request.lockedFacts?.title || d.title || "" : "",
            sub: request.mode === "poster" ? request.lockedFacts?.sub || d.sub || "" : "",
            cta: request.mode === "poster" ? request.lockedFacts?.cta || d.cta || "" : "",
            badge: request.mode === "poster" ? request.lockedFacts?.badge || d.badge || "" : "",
          }));
          return { data: mapped, actualModel: agentResp.result.model };
        }
      } catch (agentErr) {
        if (signal?.aborted) throw agentErr;
        const msg = agentErr instanceof Error ? agentErr.message : "";
        // Auth, tier, and quota errors must surface immediately; otherwise fall back to single-shot plan.
        if (/请先登录|登录态|订阅方案|额度|积分|上限|繁忙|401|402|403|429/.test(msg)) {
          throw agentErr;
        }
        console.warn("[directions] agentPlan failed, falling back to single-shot plan:", msg);
      }
    }
    const data = cfg.platform
      ? await sendPlatformChat(
          cfg.platform,
          cfg.platform.planTask ?? (refs.length ? "vision" : "plan"),
          request,
          signal,
        )
      : await postProxy(
          cfg,
          "/chat/completions",
          developerDirectionPayload(request, cfg.model),
          90000,
          signal,
        );
    const firstChoice = (
      data.choices as { message?: { content?: unknown }; finish_reason?: string }[] | undefined
    )?.[0];
    const content = extractMessageText(firstChoice);
    if (!content) return { data: null, error: "模型未返回内容" };
    const rawObj = extractDirectionsPayload(content);
    const parsedResp = aiDirectionsResponseSchema.safeParse(rawObj);
    if (!parsedResp.success) {
      if (typeof console !== "undefined") {
        console.warn("[Altera AI] 方向 JSON 解析失败", {
          finishReason: firstChoice?.finish_reason,
          preview: content.slice(0, 300),
        });
      }
      return {
        data: null,
        error:
          firstChoice?.finish_reason === "length"
            ? "模型输出过长被截断，未能返回完整 JSON"
            : "模型返回格式不符合方向 JSON",
      };
    }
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
      return {
        data: null,
        error:
          firstChoice?.finish_reason === "length"
            ? "模型输出过长被截断，未能返回完整 JSON"
            : "模型返回的有效方向不足",
      };
    }
    const validLayouts = new Set(["hero", "ticket", "split", "grid"]);
    const validTreatments = new Set(["clean", "glass", "matte", "duotone"]);
    const validTargets = new Set(["subject", "background", "both"]);
    return {
      actualModel: data.actualModel as string | undefined,
      backup: !!data.backup,
      data: validItems.map((res, i) => {
        const rec: Partial<z.infer<typeof aiDirectionItemSchema>> = res.success ? res.data : {};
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

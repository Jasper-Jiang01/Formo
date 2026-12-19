import { extractJsonObject } from "./jsonParse.ts";
import { postProxy, sendPlatformChat, type AiCallOutcome } from "./transport.ts";
import { briefPayload, briefResults, type BriefTask } from "../briefTasks.ts";
import type { AiConfig } from "../aiConfig.ts";

async function sendBrief(cfg: AiConfig, input: BriefTask, signal?: AbortSignal) {
  if (cfg.platform) return sendPlatformChat(cfg.platform, "plan", input, signal);
  return postProxy(
    cfg,
    "/chat/completions",
    {
      model: cfg.model.trim(),
      ...briefPayload(input),
    },
    25000,
    signal,
  );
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

export interface AiPaletteResult {
  name: string;
  colors: string[];
  lockColor: string;
}

export async function generatePaletteWithAi(
  cfg: AiConfig,
  input: {
    prompt: string;
    colors: string[];
    lockedColors: string[];
    lockColor?: string;
  },
  signal?: AbortSignal,
): Promise<AiCallOutcome<AiPaletteResult>> {
  if (!cfg.enabled) return { data: null, error: "AI 未启用" };
  const targetCount = Math.max(3, Math.min(8, input.colors.length || 5));
  const lockedList = [...new Set(input.lockedColors.map((c) => c.toUpperCase()))];
  const primary = (input.lockColor || lockedList[0] || input.colors[2] || "#6247EF").toUpperCase();
  try {
    const data = await sendBrief(cfg, { ...input, operation: "palette" }, signal);
    const raw =
      (
        data.choices as { message?: { content?: string } }[] | undefined
      )?.[0]?.message?.content?.trim() || "";
    const obj = extractJsonObject(raw);
    const rawColors = Array.isArray(obj?.colors)
      ? obj.colors
          .filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c.trim()))
          .map((c) => c.trim().toUpperCase())
      : [];
    if (rawColors.length < 3) {
      return { data: null, error: "模型未返回有效的 HEX 色板" };
    }
    const merged = rawColors.slice(0, targetCount);
    while (merged.length < targetCount) {
      merged.push(input.colors[merged.length]?.toUpperCase() || "#6247EF");
    }
    // Enforce locked colors at their original positions
    input.colors.forEach((orig, idx) => {
      const upper = orig.toUpperCase();
      if (lockedList.includes(upper) && idx < merged.length) {
        merged[idx] = upper;
      }
    });
    const outLock =
      typeof obj?.lockColor === "string" && /^#[0-9a-f]{6}$/i.test(obj.lockColor.trim())
        ? obj.lockColor.trim().toUpperCase()
        : lockedList[0] || merged[Math.floor(merged.length / 2)] || primary;
    const outName =
      typeof obj?.name === "string" && obj.name.trim()
        ? obj.name.trim().slice(0, 12)
        : "AI 定制色板";
    return {
      data: { name: outName, colors: merged, lockColor: outLock },
      actualModel: (data.actualModel as string) || cfg.model,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "AI 配色调用失败",
    };
  }
}

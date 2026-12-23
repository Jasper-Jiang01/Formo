import { extractJsonObject, extractMessageText } from "./jsonParse.ts";
import { postProxy, sendPlatformChat, type AiCallOutcome } from "./transport.ts";
import {
  decodeWorkflow,
  workflowPayload,
  workflowTask,
  type WorkflowTask,
} from "./workflowTask.ts";
import type { AiConfig } from "../aiConfig.ts";

export async function planWorkflowWithAi(
  cfg: AiConfig,
  input: WorkflowTask,
  signal: AbortSignal,
): Promise<AiCallOutcome<ReturnType<typeof decodeWorkflow>>> {
  if (!cfg.enabled) return { data: null, error: "AI 未启用" };
  if (!workflowTask.safeParse(input).success)
    return { data: null, error: "工作流需求过长或素材数量不符" };
  try {
    const response = cfg.platform
      ? await sendPlatformChat(cfg.platform, input.images ? "vision" : "plan", input, signal)
      : await postProxy(
          cfg,
          "/chat/completions",
          { model: cfg.model, ...workflowPayload(input) },
          input.images ? 60000 : 35000,
          signal,
        );
    const choice = (response.choices as { message?: { content?: unknown } }[] | undefined)?.[0];
    return {
      data: decodeWorkflow(input, extractJsonObject(extractMessageText(choice))),
      actualModel: (response.actualModel as string) || cfg.model,
      backup: Boolean(response.backup),
    };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : "工作流规划失败" };
  }
}

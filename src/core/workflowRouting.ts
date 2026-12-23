import { namedStyles, requestedMaterial } from "./styleDirections.ts";
import { needsApiKey, type AiConfig } from "./aiConfig.ts";
import { countOf, ratioOf } from "./creativePlan.ts";
import { noText } from "./imageTask.ts";
import { configForTask } from "./platform.ts";
import type { WorkflowTask } from "./ai/workflowTask.ts";

export function plannerAvailable(config: AiConfig, task: "plan" | "vision" = "plan") {
  const cfg = configForTask(config, task);
  return (
    cfg.enabled &&
    (cfg.platform ? !!cfg.platform.routes[task] : !!cfg.model.trim() && !needsApiKey(cfg))
  );
}

export function asksForWorkflow(text: string) {
  const value = text.trim().replace(/[「“"【][^」”"】]*[」”"】]/g, "");
  if (
    /^(?:[/#]|如何|怎么|请问)|为什么|[?？]|[吗呢]$|仅本地|本机处理|不要用\s*\bAI\b|不要(?:自动)?规划|撤销|断开|重试/i.test(
      value,
    )
  )
    return false;
  return /自动(?:编排|规划)|(?:规划|搭建|编排|组织).{0,8}(?:节点|流程|工作流)|\bAI\b\s*规划|\bplan (?:a |the )?workflow\b/i.test(
    value,
  );
}

// Only considered after explicit, locally resolvable workflows. Keep single tools and
// follow-ups on their existing paths, including when the user just wants advice.
export function needsWorkflowPlanner(text: string, mode?: string, imageCount = 0) {
  const value = text.trim().replace(/[「“"【][^」”"】]*[」”"】]/g, "");
  if (
    !value ||
    mode === "edit" ||
    mode === "style" ||
    /^(?:[/#]|如何|怎么|请问)|为什么|[?？]|[吗呢]$|样机|撤销|重试|重新生成|断开|技法卡|变量矩阵|仅本地|本机处理|不要用\s*\bAI\b|\b(?:retry|undo|mockup)\b/i.test(
      value,
    )
  )
    return false;
  if (requestedMaterial(value) || namedStyles(value).length) return true;
  if (
    imageCount &&
    /(?:分析|判断|识别|分配|区分|规划).{0,12}(?:图片|素材|分工|用途|主图|参考图)|(?:根据|按照).{0,8}图片内容/.test(
      value,
    )
  )
    return true;
  if (
    /(?:规划|搭建|安排|设计|组织|生成).{0,8}(?:节点|流程|工作流)|\bAI\b\s*规划|\bplan (?:a |the )?workflow\b/i.test(
      value,
    )
  )
    return true;
  if (
    !/设计|创作|生成|探索|做|画一|出一|想要|需要|出图|制作|打造|宣传图|主视觉|\b(?:create|design|generate)\b/i.test(
      value,
    )
  )
    return false;
  if (imageCount >= 2) return true;
  const signals = [
    /这款|这瓶|这件|产品|商品|电商|包装|瓶身|品牌|\b(?:product|brand|packaging)\b/i,
    /一组|系列|多套|多种|不同|几个方向|多个方向|\b(?:series|variations)\b/i,
    /保留|保护|保持|不能改|不要改|不变|突出|强调|\b(?:preserve|highlight)\b/i,
    /参考|借用|提取|沿用|结合|融合|综合|搭配|\b(?:reference|combine)\b/i,
    /风格|调性|氛围|构图|光影|通透|质感|配色|高级|留白|\b(?:style|lighting|composition)\b/i,
  ];
  return signals.filter((pattern) => pattern.test(value)).length >= 2;
}

export function workflowRequest(
  text: string,
  imageCount: number,
  limit: number,
  choice?: string,
  main?: number | null,
): WorkflowTask {
  const raw = text.replace(/[「“"【][^」”"】]*[」”"】]/g, "");
  const styles =
    choice !== "poster" && !/海报|宣传单|排版|邀请函/.test(raw) ? namedStyles(raw) : [];
  const count = countOf(raw, styles.length);
  const ratio = ratioOf(raw) as WorkflowTask["ratio"];
  const mode =
    noText.test(raw) || choice === "visual"
      ? "visual"
      : choice === "poster" || /海报|宣传单|排版|邀请函|\bposters?\b/i.test(raw)
        ? "poster"
        : undefined;
  if (!text.trim() || text.length > 6000) throw new Error("请将规划需求控制在 1 到 6000 字之间");
  if (main != null && (main < 1 || main > imageCount)) throw new Error("请核对指定的主图编号");
  if (imageCount > 4) throw new Error("请最多选择四张工作流图片");
  if (limit < 1 || (count && count > limit))
    throw new Error("单次最多探索 " + limit + " 个方向，请减少数量");
  return {
    operation: "workflow",
    text,
    imageCount,
    limit,
    ...(mode && { mode }),
    ...(count && { count }),
    ...(ratio && { ratio }),
    ...(main !== undefined && { main }),
  };
}

import { jsonrepair } from "jsonrepair";
import { z } from "zod";
import { resolveTask } from "./imageTask.ts";

export const commandContextSnapshotSchema = z.object({
  scopeKind: z.enum([
    "none",
    "brief",
    "asset",
    "assets",
    "style",
    "palette",
    "generate",
    "direction",
    "directions",
    "layer",
  ]),
  selectedNodeKind: z.string().max(40).optional(),
  selectedNodeName: z.string().max(120).optional(),
  hasSelectedImage: z.boolean(),
  selectedCount: z.number().int().min(0).max(100),
  hasCanvasPrimaryImage: z.boolean().optional(),
});

export type CommandContextSnapshot = z.infer<typeof commandContextSnapshotSchema>;

export const commandToolDecisionSchema = z.discriminatedUnion("tool", [
  z.object({
    tool: z.literal("generate_visual"),
    prompt: z.string().trim().min(1).max(1200),
    reply: z.string().trim().max(300).optional(),
  }),
  z.object({
    tool: z.literal("edit_image"),
    prompt: z.string().trim().min(1).max(1200),
    scope: z.enum(["subject", "background", "region", "both"]).optional(),
    reply: z.string().trim().max(300).optional(),
  }),
  z.object({
    tool: z.literal("design_poster"),
    prompt: z.string().trim().min(1).max(1200),
    reply: z.string().trim().max(300).optional(),
  }),
  z.object({
    tool: z.literal("extract_palette"),
    reply: z.string().trim().max(300).optional(),
  }),
  z.object({
    tool: z.literal("create_moodboard"),
    reply: z.string().trim().max(300).optional(),
  }),
  z.object({
    tool: z.literal("chat_reply"),
    reply: z.string().trim().min(1).max(800),
  }),
]);

export type CommandToolDecision = z.infer<typeof commandToolDecisionSchema>;

export const COMMAND_ROUTER_SYSTEM_PROMPT = [
  "你是 Formo AI 设计画布的意图路由器。根据用户的自然语言和当前画布上下文，只返回一个严格 JSON 对象（不要 markdown 代码块，不要多余解释）。",
  "",
  "可用工具（必须选其一）：",
  '1. {"tool":"generate_visual","prompt":"整理后的清晰中文生图提示词（保留用户原意、自动修正错别字）","reply":"简短中文反馈"}',
  "   适用：用户想从零生成纯视觉画面、3D物体、插画、图标、产品场景、角色、素材等，或者在空白画布/探索节点上发散纯图方向（不含海报文案排版）。",
  '2. {"tool":"edit_image","prompt":"清晰的修改指令","scope":"subject"|"background"|"region"|"both","reply":"简短中文反馈"}',
  "   适用：仅当 hasSelectedImage=true 时，用户想修改/重绘/换色/去背/调整当前选中的图片。",
  '3. {"tool":"design_poster","prompt":"整理后的海报需求","reply":"简短中文反馈"}',
  "   适用：用户明确想做带标题、副标题、活动文案、按钮或版式排版的海报/宣传卡/封面。",
  '4. {"tool":"extract_palette","reply":"简短中文反馈"}',
  "   适用：scopeKind=asset 且用户只想提取配色/色板。",
  '5. {"tool":"create_moodboard","reply":"简短中文反馈"}',
  "   适用：scopeKind=assets（多选图片）且用户想合并/打组为参考组。",
  '6. {"tool":"chat_reply","reply":"清晰友好的中文回答或引导"}',
  "   适用：用户在打招呼、提问用法、闲聊、或表达过于模糊无法直接生图（此时不要硬建画布节点，直接用中文回复并给出 1 句引导）。",
  "",
  "硬规则：",
  "- 当 hasSelectedImage=false 时，禁止返回 edit_image（如果用户想画新图，用 generate_visual）。",
  "- 自动容忍中文错别字（例如「一课3D的树」理解为一棵3D渲染风格的树 → generate_visual）。",
  "- 只有明确涉及海报/文案/标题/排版/活动卡时才用 design_poster，其余视觉需求优先 generate_visual。",
].join("\n");

export function parseCommandToolDecision(rawText: string): CommandToolDecision | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const slice = cleaned.slice(start, end + 1);
  try {
    const parsed = JSON.parse(slice) as unknown;
    const checked = commandToolDecisionSchema.safeParse(parsed);
    if (checked.success) return checked.data;
  } catch {
    // Fall through to jsonrepair
  }
  try {
    const repaired = JSON.parse(jsonrepair(slice)) as unknown;
    const checked = commandToolDecisionSchema.safeParse(repaired);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

export function isCreateReferenceGroupCommand(text: string): boolean {
  return /建参考组|^创建参考$|情绪[板版]|合并|打组|归组/.test(text) && !/探索|生成/.test(text);
}

export function fallbackCommandDecision(
  text: string,
  ctx: CommandContextSnapshot,
): CommandToolDecision {
  const clean = text.trim();
  if (/^(?:你好|嗨|hi|hello|在吗|你是谁|怎么用|帮帮我)[!！?？。.\s]*$/i.test(clean)) {
    return {
      tool: "chat_reply",
      reply:
        "你好！你可以直接告诉我想要什么画面（例如「生成一棵 3D 渲染风格的树」），或者先选中画布上的图片再告诉我怎么修改。",
    };
  }
  if (ctx.scopeKind === "asset" && /提取配色|取色|提取色板|色板/.test(clean) && !/探索|生成|海报/.test(clean)) {
    return { tool: "extract_palette", reply: "已从该参考图提取色板并放到画布上。" };
  }
  if (ctx.scopeKind === "assets" && isCreateReferenceGroupCommand(clean)) {
    return { tool: "create_moodboard", reply: "已将选中的参考图合并为参考组。" };
  }
  const task = resolveTask(clean, "auto", ctx.hasSelectedImage);
  if (task === "edit" && ctx.hasSelectedImage) {
    return { tool: "edit_image", prompt: clean };
  }
  if (task === "poster") {
    return { tool: "design_poster", prompt: clean };
  }
  return { tool: "generate_visual", prompt: clean };
}

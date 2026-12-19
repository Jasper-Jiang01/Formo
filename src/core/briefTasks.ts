import { z } from "zod";

// These operations use the text planning offer and its price. Only the typed
// input crosses the platform boundary, never a client-supplied system prompt.
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export const briefTaskSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("palette"),
    prompt: z.string().max(1200),
    colors: z.array(hexColor).max(8),
    lockedColors: z.array(hexColor).max(8),
    lockColor: hexColor.optional(),
  }),
  z.strictObject({
    operation: z.literal("organize"),
    text: z.string().max(12000).optional(),
    docContent: z.string().max(12000).optional(),
    docName: z.string().max(512).optional(),
    lockedSnippets: z.array(z.string().max(12000)).max(100).optional(),
  }).refine((v) => !!(v.text?.trim() || v.docContent?.trim()) &&
    (v.lockedSnippets?.join("").length ?? 0) <= 12000),
  z.strictObject({
    operation: z.literal("polish"),
    text: z.string().trim().min(1).max(12000),
    snippet: z.string().max(12000).optional(),
    style: z.enum(["concise", "vivid", "structured"]),
  }),
]);
export type BriefTask = z.infer<typeof briefTaskSchema>;
export const briefResults = {
  palette: z.object({
    name: z.string().optional(),
    colors: z.array(hexColor).min(3).max(8),
    lockColor: hexColor.optional(),
  }),
  organize: z.object({ title: z.string().optional(), summary: z.string().trim().min(1) }),
  polish: z.object({ text: z.string().trim().min(1) }),
};

export function briefPayload(input: BriefTask) {
  if (input.operation === "palette") {
    const targetCount = Math.max(3, Math.min(8, input.colors.length || 5));
    const lockedList = [...new Set(input.lockedColors.map((c) => c.toUpperCase()))];
    const primary = (input.lockColor || lockedList[0] || input.colors[2] || "#6247EF").toUpperCase();
    return {
      temperature: 0.7,
      max_tokens: 260,
      messages: [
        {
          role: "system",
          content:
            '你是资深色彩设计师。严格按照用户的配色要求输出合法 JSON，不要输出其他任何解释：{"name":"4字中文色系名","colors":["#HEX1","#HEX2","#HEX3","#HEX4","#HEX5"],"lockColor":"#HEX"}。如果用户要求「保留某色、其他更换」，则保留色必须原样留在 colors 中，其余色块必须换成明显不同的色相（严禁全部输出同色系渐变）。',
        },
        {
          role: "user",
          content: `当前色板（共 ${targetCount} 色）：${input.colors.join(", ")}\n当前主色：${primary}\n已锁定色（必须原样保留）：${lockedList.length ? lockedList.join(", ") : "无"}\n用户需求：${input.prompt || "请拉开色彩层次，生成一套更和谐且有对比度的新配色"}\n请输出 ${targetCount} 个 6 位大写 HEX 色值。`,
        },
      ],
    };
  }
  if (input.operation === "organize") {
    const lockedNote = input.lockedSnippets?.length
      ? `\n必须原样保留的锁定语句：${input.lockedSnippets.map((s) => `「${s}」`).join("、")}`
      : "";
    const docPart = input.docContent?.trim()
      ? `\n【附件文档：${input.docName || "需求文档"}】\n${input.docContent}`
      : "";
    const userPart = input.text?.trim() ? `\n【补充文字】\n${input.text.trim()}` : "";

    return {
      temperature: 0.35,
      max_tokens: 450,
      messages: [
        {
          role: "system",
          content:
            '你是资深设计总监。请把零散的设计关键词和需求文档整理为一段 40-120 字的简洁中文设计简报（保留关键事实、尺寸、禁忌与氛围，绝不编造未提及的日期、地点或品牌）。必须只输出 JSON：{"title":"简短标题","summary":"整理后的完整需求"}',
        },
        {
          role: "user",
          content: `请整理以下设计需求：${docPart}${userPart}${lockedNote}`,
        },
      ],
    };
  }
  const styleDesc =
    input.style === "vivid"
      ? "强化画面感、材质质感与视觉氛围"
      : input.style === "structured"
        ? "整理为清晰的分点结构"
        : "精简凝练，去掉冗余词";

  return {
    temperature: 0.4,
    max_tokens: 400,
    messages: [
      {
        role: "system",
        content:
          '你是中文设计文案编辑。请按要求润色需求文案，严禁篡改品牌名、时间、地点或禁忌条件。只输出 JSON：{"text":"润色后的完整文案"}',
      },
      {
        role: "user",
        content: input.snippet
          ? `原完整文案：${input.text}\n请重点润色选中片段「${input.snippet}」（方向：${styleDesc}），返回替换后的完整文案。`
          : `请润色以下设计需求（方向：${styleDesc}）：\n${input.text}`,
      },
    ],
  };
}

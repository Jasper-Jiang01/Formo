import { Type, type Static } from "typebox";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import {
  generatePaletteBranches,
  getContrastRatio,
  isLightHex,
  normalizeHex,
} from "../../src/core/paletteTools.ts";

export type HarnessMode = "visual" | "poster";
export type EditTarget = "icon" | "background" | "full";
export type LayoutKind = "hero" | "ticket" | "split" | "grid";

export interface CommittedDirection {
  concept: string;
  rationale: string;
  layout: LayoutKind;
  editTarget: EditTarget;
  palette: string[];
  prompt: string;
  title?: string;
  sub?: string;
  cta?: string;
  badge?: string;
}

export interface CommittedDesignPlan {
  summary: string;
  mode: HarnessMode;
  directions: CommittedDirection[];
}

export interface DesignToolRuntime {
  mode: HarnessMode;
  lockedFacts: string[];
  allowedLayouts?: LayoutKind[];
  paletteColors?: string[];
  paletteOverride?: boolean;
  directionCount?: number;
  onCommit: (plan: CommittedDesignPlan) => void;
}

const AnalyzeIntentParams = Type.Object({
  briefText: Type.String({ description: "用户的原始需求或修改指令" }),
  hasReferenceImage: Type.Boolean({ description: "是否连接了上游参考图" }),
});

const GeneratePaletteParams = Type.Object({
  baseColors: Type.Array(Type.String(), {
    minItems: 1,
    maxItems: 6,
    description: "当前色板的 HEX 颜色数组，例如 ['#7658F4', '#161615']",
  }),
  lockedIndices: Type.Optional(
    Type.Array(Type.Number(), {
      description: "需要锁定不变的颜色索引（从 0 开始）",
    }),
  ),
  prompt: Type.String({ description: "配色风格诉求，例如 '保留品牌紫，其它尝试暖色'" }),
  count: Type.Optional(Type.Number({ minimum: 1, maximum: 4 })),
});

const VerifyContrastParams = Type.Object({
  foreground: Type.String({ description: "前景/文字颜色 HEX" }),
  background: Type.String({ description: "背景颜色 HEX" }),
});

const DirectionItemSchema = Type.Object({
  concept: Type.String({ minLength: 1, maxLength: 80 }),
  rationale: Type.String({ minLength: 1, maxLength: 240 }),
  layout: Type.Union([
    Type.Literal("hero"),
    Type.Literal("ticket"),
    Type.Literal("split"),
    Type.Literal("grid"),
  ]),
  editTarget: Type.Union([
    Type.Literal("icon"),
    Type.Literal("background"),
    Type.Literal("full"),
  ]),
  palette: Type.Array(Type.String(), { minItems: 2, maxItems: 6 }),
  prompt: Type.String({ minLength: 1, maxLength: 600 }),
  title: Type.Optional(Type.String({ maxLength: 120 })),
  sub: Type.Optional(Type.String({ maxLength: 200 })),
  cta: Type.Optional(Type.String({ maxLength: 40 })),
  badge: Type.Optional(Type.String({ maxLength: 40 })),
});

const CommitPlanParams = Type.Object({
  summary: Type.String({ description: "一句话总结本次发散策略" }),
  directions: Type.Array(DirectionItemSchema, { minItems: 1, maxItems: 12 }),
});

function detectEditTarget(text: string): EditTarget {
  const lower = text.toLowerCase();
  const wantsIcon = /图标|icon|主体|logo|前景|符号/.test(lower);
  const wantsBg = /背景|底色|background|backdrop/.test(lower);
  if (wantsIcon && !wantsBg) return "icon";
  if (wantsBg && !wantsIcon) return "background";
  return "full";
}

export function createDesignTools(runtime: DesignToolRuntime): AgentTool<any>[] {
  const analyzeIntentTool: AgentTool<typeof AnalyzeIntentParams> = {
    name: "analyze_design_intent",
    label: "解析设计意图",
    description:
      "分析用户需求中的修改范围（仅改图标/仅改背景/整体发散）、模式边界（纯视觉禁止叠加海报文案）及锁定事实。",
    parameters: AnalyzeIntentParams,
    async execute(_toolCallId, params: Static<typeof AnalyzeIntentParams>) {
      const editTarget = detectEditTarget(params.briefText);
      const result = {
        mode: runtime.mode,
        editTarget,
        forbidTextOverlay: runtime.mode === "visual",
        lockedFacts: runtime.mode === "poster" ? runtime.lockedFacts : [],
        allowedLayouts: runtime.allowedLayouts?.length ? runtime.allowedLayouts : undefined,
        paletteOverride: Boolean(runtime.paletteOverride),
        lockedPalette:
          runtime.paletteOverride && runtime.paletteColors?.length
            ? runtime.paletteColors
            : undefined,
        hasReferenceImage: params.hasReferenceImage,
        guidance:
          runtime.mode === "visual"
            ? editTarget === "icon"
              ? "纯视觉模式且仅修改图标主体颜色/质感，必须保持背景中性克制，严禁叠加标题/副标题/按钮文案。"
              : "纯视觉模式，专注构图、材质、光影与色彩变化，严禁叠加任何海报文案。"
            : "版式海报模式，必须完整保留锁定事实文案，并保证文字与背景对比度 >= 4.5:1。",
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  };

  const generatePaletteTool: AgentTool<typeof GeneratePaletteParams> = {
    name: "generate_palette_options",
    label: "生成候选色板",
    description:
      "基于当前色板、锁定色与风格提示，调用 Altera 色彩引擎生成 1-4 组高辨识度配色方案。",
    parameters: GeneratePaletteParams,
    async execute(_toolCallId, params: Static<typeof GeneratePaletteParams>) {
      const validColors = params.baseColors
        .map((c) => normalizeHex(c))
        .filter((c): c is string => Boolean(c));
      if (!validColors.length) {
        throw new Error("未提供有效的 HEX 颜色");
      }
      const lockedColors = (params.lockedIndices ?? [])
        .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < validColors.length)
        .map((idx) => validColors[idx]!);
      const count = Math.min(3, Math.max(1, Math.round(params.count ?? 3)));
      const branches = generatePaletteBranches(
        validColors,
        lockedColors,
        lockedColors[0],
        params.prompt,
        count,
      );
      const payload = {
        count: branches.length,
        options: branches.map((b) => ({ name: b.name, colors: b.colors })),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        details: payload,
      };
    },
  };

  const verifyContrastTool: AgentTool<typeof VerifyContrastParams> = {
    name: "verify_wcag_contrast",
    label: "校验 WCAG 对比度",
    description:
      "计算前景色与背景色的 WCAG 2.1 对比度（要求 >= 4.5:1），若不达标给出安全替代文字色。",
    parameters: VerifyContrastParams,
    async execute(_toolCallId, params: Static<typeof VerifyContrastParams>) {
      const fg = normalizeHex(params.foreground);
      const bg = normalizeHex(params.background);
      if (!fg || !bg) {
        throw new Error("foreground 和 background 必须是有效 HEX 颜色");
      }
      const ratio = Number(getContrastRatio(fg, bg).toFixed(2));
      const passesAA = ratio >= 4.5;
      const suggestedForeground = passesAA ? fg : isLightHex(bg) ? "#111111" : "#F8FAFC";
      const result = {
        foreground: fg,
        background: bg,
        ratio,
        passesAA,
        suggestedForeground,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  };

  const commitPlanTool: AgentTool<typeof CommitPlanParams> = {
    name: "commit_design_plan",
    label: "提交探索方案",
    description:
      "提交最终的 1-12 个差异化设计探索方向并结束本轮规划。调用后将立即结束 Agent 循环。",
    parameters: CommitPlanParams,
    async execute(_toolCallId, params: Static<typeof CommitPlanParams>) {
      const allowedLayouts = runtime.allowedLayouts?.length ? runtime.allowedLayouts : undefined;
      const overridePalette =
        runtime.paletteOverride && runtime.paletteColors?.length
          ? runtime.paletteColors
              .map((c) => normalizeHex(c))
              .filter((c): c is string => Boolean(c))
          : [];
      const sanitized: CommittedDirection[] = params.directions.map((d, idx) => {
        const cleanPalette = d.palette
          .map((c) => normalizeHex(c))
          .filter((c): c is string => Boolean(c));
        const layout =
          allowedLayouts && !allowedLayouts.includes(d.layout)
            ? allowedLayouts[idx % allowedLayouts.length]!
            : d.layout;
        const palette =
          overridePalette.length >= 2
            ? overridePalette
            : cleanPalette.length >= 2
              ? cleanPalette
              : ["#161615", "#7658F4"];
        const base: CommittedDirection = {
          concept: d.concept.trim(),
          rationale: d.rationale.trim(),
          layout,
          editTarget: d.editTarget,
          palette,
          prompt: d.prompt.trim(),
        };
        // 模式隔离硬约束：visual 模式严禁附带任何海报文字字段
        if (runtime.mode === "poster") {
          if (d.title?.trim()) base.title = d.title.trim();
          if (d.sub?.trim()) base.sub = d.sub.trim();
          if (d.cta?.trim()) base.cta = d.cta.trim();
          if (d.badge?.trim()) base.badge = d.badge.trim();
        }
        return base;
      });
      const plan: CommittedDesignPlan = {
        summary: params.summary.trim(),
        mode: runtime.mode,
        directions: sanitized,
      };
      runtime.onCommit(plan);
      return {
        content: [{ type: "text", text: JSON.stringify({ committed: true, count: sanitized.length }) }],
        details: plan,
        terminate: true,
      };
    },
  };

  return [analyzeIntentTool, generatePaletteTool, verifyContrastTool, commitPlanTool];
}

import { Type, type Static } from "typebox";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import {
  generatePaletteBranches,
  getContrastRatio,
  isLightHex,
  normalizeHex,
} from "../../src/core/paletteTools.ts";

export type HarnessMode = "visual" | "poster";
export type HarnessStrategy = "product_swap" | "visual_remix";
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
  strategy?: HarnessStrategy;
  lockedFacts: string[];
  allowedLayouts?: LayoutKind[];
  paletteColors?: string[];
  lockedColorIndices?: number[];
  paletteOverride?: boolean;
  directionCount?: number;
  onCommit: (plan: CommittedDesignPlan) => void;
}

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

export function detectEditTarget(text: string): EditTarget {
  const lower = text.toLowerCase();
  if (
    /保留.*(?:主体|前景|产品|商品).*背景|(?:换掉?|替换|更换)背景|只换背景|商品替换|主体替换|product\s*swap|swap\s*subject|replace\s*(?:the\s*)?background/i.test(
      lower,
    )
  ) {
    return "background";
  }
  const wantsIcon = /图标|icon|主体|logo|前景|符号/.test(lower);
  const wantsBg = /背景|底色|background|backdrop/.test(lower);
  if (wantsIcon && !wantsBg) return "icon";
  if (wantsBg && !wantsIcon) return "background";
  return "full";
}

export function createDesignTools(runtime: DesignToolRuntime): AgentTool<any>[] {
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
      const count = Math.min(4, Math.max(1, Math.round(params.count ?? 3)));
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
      const violations: string[] = [];

      if (runtime.directionCount && sanitized.length !== runtime.directionCount) {
        violations.push(
          `方向数量不符：要求恰好 ${runtime.directionCount} 个方向，实际提交了 ${sanitized.length} 个。`,
        );
      }

      if (sanitized.length > 1) {
        const seenConcepts = new Set<string>();
        const duplicates: string[] = [];
        for (const d of sanitized) {
          const key = d.concept.toLowerCase().replace(/\s+/g, "");
          if (seenConcepts.has(key)) {
            duplicates.push(d.concept);
          } else {
            seenConcepts.add(key);
          }
        }
        if (duplicates.length) {
          violations.push(
            `存在重复的方向概念名（${duplicates.join("、")}），请为每个方向提供明显差异化的概念与视觉策略。`,
          );
        }
      }

      if (runtime.lockedColorIndices?.length && runtime.paletteColors?.length) {
        const requiredLockedHexes = [
          ...new Set(
            runtime.lockedColorIndices
              .filter(
                (i) => Number.isInteger(i) && i >= 0 && i < runtime.paletteColors!.length,
              )
              .map((i) => normalizeHex(runtime.paletteColors![i]!))
              .filter((c): c is string => Boolean(c)),
          ),
        ];
        if (requiredLockedHexes.length) {
          sanitized.forEach((d, idx) => {
            const upperSet = new Set(d.palette.map((c) => c.toUpperCase()));
            const missingHexes = requiredLockedHexes.filter(
              (hex) => !upperSet.has(hex.toUpperCase()),
            );
            if (missingHexes.length) {
              violations.push(
                `方向 ${idx + 1}「${d.concept}」遗漏了用户锁定的品牌色（${missingHexes.join("、")}），必须在 palette 中原样保留。`,
              );
            }
          });
        }
      }

      if (runtime.strategy === "product_swap") {
        const forbiddenProductEditRe =
          /(?:recolor|repaint|change\s+color\s+of).*(?:bottle|product|packaging)|(?:add|paint|invent).*(?:brand\s*label|fictional\s*label|logo)|虚构.*标签|添加.*品牌标签|重绘产品颜色/i;
        sanitized.forEach((d, idx) => {
          if (d.editTarget === "icon") {
            violations.push(
              `方向 ${idx + 1}「${d.concept}」处于商品替换保护模式，editTarget 不得设为 icon（禁止重绘商品主体），请改为 background。`,
            );
          }
          if (forbiddenProductEditRe.test(d.prompt)) {
            violations.push(
              `方向 ${idx + 1}「${d.concept}」的 prompt 违反商品替换保护约束（禁止重绘产品颜色或虚构品牌标签），请仅重绘背景与接触阴影。`,
            );
          }
        });
      }

      if (runtime.mode === "poster") {
        const requiredFacts = runtime.lockedFacts.map((f) => f.trim()).filter(Boolean);
        sanitized.forEach((d, idx) => {
          if (requiredFacts.length) {
            const copy = [d.title, d.sub, d.cta, d.badge]
              .filter(Boolean)
              .join(" ")
              .toLowerCase();
            const missing = requiredFacts.filter((f) => !copy.includes(f.toLowerCase()));
            if (missing.length) {
              violations.push(
                `方向 ${idx + 1}「${d.concept}」缺少锁定事实文案（${missing.join("、")}），必须完整写入 title/sub/cta/badge。`,
              );
            }
          }

          if (!runtime.paletteOverride && d.palette.length >= 2) {
            const bg = d.palette[0]!;
            const bestRatio = Math.max(
              ...d.palette.slice(1).map((fg) => getContrastRatio(fg, bg)),
            );
            if (bestRatio < 4.5) {
              const safeFg = isLightHex(bg) ? "#111111" : "#F8FAFC";
              violations.push(
                `方向 ${idx + 1}「${d.concept}」色板对比度不足（背景 ${bg} 与文字/前景色最高仅 ${bestRatio.toFixed(2)}:1，低于 WCAG AA 4.5:1），请加入高对比色（如 ${safeFg}）。`,
              );
            }
          }
        });
      }

      if (violations.length) {
        throw new Error(
          `提交校验未通过，请修正以下问题后重新调用 commit_design_plan：\n- ${violations.join("\n- ")}`,
        );
      }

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

  return [generatePaletteTool, verifyContrastTool, commitPlanTool];
}

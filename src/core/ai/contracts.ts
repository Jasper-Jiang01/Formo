import { z } from "zod";

const layout = z.enum(["hero", "ticket", "split", "grid"]);
const target = z.enum(["auto", "subject", "background", "both"]);
const facts = z.strictObject({
  title: z.string().max(512).optional(),
  sub: z.string().max(1024).optional(),
  badge: z.string().max(256).optional(),
  cta: z.string().max(256).optional(),
});
export const jpeg = z.string().max(1_400_000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/);
export const analysisTask = z.strictObject({ operation: z.literal("analyze"), image: jpeg });
export const styleDnaTask = z.strictObject({
  operation: z.literal("style_dna"),
  images: z.array(jpeg).min(1).max(3),
});
export const directionTask = z.strictObject({
  operation: z.literal("directions"),
  directionCount: z.number().int().min(1).max(12),
  mode: z.enum(["visual", "poster"]),
  visualTarget: target.optional(),
  allowedLayouts: z.array(layout).min(1).max(4).optional(),
  references: z.array(z.strictObject({ image: jpeg, scope: z.string().trim().min(1).max(128) })).max(11),
  briefTitle: z.string().max(1024),
  briefText: z.string().max(26000),
  idea: z.string().max(512),
  note: z.string().max(4000),
  moodTags: z.array(z.string().max(128)).max(32),
  paletteName: z.string().max(256),
  lockedFacts: facts.optional(),
}).refine((v) => (v.mode !== "visual" || !v.lockedFacts) &&
  !!(v.references.length || v.briefTitle.trim() || v.briefText.trim() || v.note.trim()) &&
  new Set(v.references.map((r) => r.image)).size === v.references.length);

export type DirectionTask = z.infer<typeof directionTask>;
export type AnalysisTask = z.infer<typeof analysisTask>;
export type StyleDnaTask = z.infer<typeof styleDnaTask>;

export const moodVocabulary = [
  "极简", "复古", "自然", "清新", "温暖", "冷静", "梦幻", "活力", "未来感", "科技感",
  "高对比", "低饱和", "明亮", "暗调", "柔光", "留白", "哑光", "金属", "玻璃", "颗粒", "纸感", "织物",
] as const;
export const layoutVocabulary = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"] as const;
export const analysisResult = z.object({
  paletteName: z.string().trim().min(1).max(16),
  layouts: z.array(z.enum(layoutVocabulary)).min(1).max(2),
  moodTags: z.array(z.enum(moodVocabulary)).min(1).max(4),
  focalPoint: z.string().trim().max(24).optional(),
  whitespace: z.string().trim().max(20).optional(),
  layoutSummary: z.string().trim().max(48).optional(),
  subjectLabel: z.string().trim().max(28).optional(),
  backgroundDesc: z.string().trim().max(32).optional(),
  typographyStyle: z.string().trim().max(28).optional(),
  typographyHierarchy: z.string().trim().max(32).optional(),
  lighting: z.string().trim().max(28).optional(),
  material: z.string().trim().max(28).optional(),
});

export const styleDnaResult = z.object({
  summary: z.string().trim().min(1).max(360),
  headerStyle: z.string().trim().max(120).optional(),
  cardStyle: z.string().trim().max(120).optional(),
  buttonStyle: z.string().trim().max(120).optional(),
  spacing: z.string().trim().max(120).optional(),
});

const common = {
  concept: z.string().trim().min(1).max(240),
  rationale: z.string().trim().min(1).max(512),
};
const poster = z.object({
  ...common, layout,
  title: z.string().max(512), sub: z.string().max(1024),
  badge: z.string().max(256), cta: z.string().max(256), idea: z.string().max(256),
});
const visual = z.object({
  ...common,
  visualTreatment: z.enum(["clean", "glass", "matte", "duotone"]),
  target: z.enum(["subject", "background", "both"]),
  imagePrompt: z.string().trim().min(1).max(1200),
});

export function directionResult(input: DirectionTask) {
  return input.mode === "visual"
    ? z.object({ directions: z.array(visual).length(input.directionCount) })
    : z.object({ directions: z.array(poster).length(input.directionCount) });
}

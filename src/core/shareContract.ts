import { z } from "zod";
import { layoutVocabulary, moodVocabulary } from "./ai/contracts.ts";
import { variants } from "../features/exploration/posterLayouts.ts";

// A public recipe has no free-text, URL, image, workspace ID or model fields.
// Both the publishing client and the API parse this exact wire format.
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const swatches = z.array(hex).max(8);
const reference = z.strictObject({
  dimensions: z.array(z.enum(["palette", "composition", "texture", "mood"])).min(1).max(4),
  colors: swatches,
  layouts: z.array(z.enum(layoutVocabulary)).max(4),
  moods: z.array(z.enum(moodVocabulary)).max(4),
}).refine((v) => (!v.colors.length || v.dimensions.includes("palette")) &&
  (!v.layouts.length || v.dimensions.includes("composition")) &&
  (!v.moods.length || v.dimensions.includes("mood")));
const direction = z.strictObject({
  layout: z.enum(["hero", "ticket", "split", "grid"]),
  layoutVariant: z.enum(variants),
  ratio: z.enum(["1:1", "3:4", "4:5", "16:9", "9:16"]),
  typography: z.enum(["balanced", "display", "compact"]),
  texture: z.enum(["dots", "linen", "lines", "mesh"]).optional(),
  bg: hex, fg: hex, accent: hex, colors: swatches,
  layerColors: z.strictObject({
    bg: hex.optional(), title: hex.optional(), sub: hex.optional(),
    badge: hex.optional(), cta: hex.optional(),
  }),
});
const trajectoryStep = z.strictObject({
  stage: z.enum(["reference", "palette", "mood", "diverge", "converge"]),
  dimensions: z.array(z.enum(["palette", "composition", "texture", "mood"])).max(4).optional(),
  colors: swatches.optional(),
  layouts: z.array(z.enum(["hero", "ticket", "split", "grid"])).max(4).optional(),
  moods: z.array(z.enum(moodVocabulary)).max(4).optional(),
  directionCount: z.number().int().min(1).max(100).optional(),
  ratio: z.enum(["1:1", "3:4", "4:5", "16:9", "9:16"]).optional(),
  exploreDimension: z.enum(["smart", "composition", "palette", "texture", "style", "concept", "breed"]).optional(),
  borrowedFrom: z.string().regex(/^[A-Z]{1,3}$/).optional(),
  keptFrom: z.string().regex(/^[A-Z]{1,3}$/).optional(),
});
export type TrajectoryStep = z.infer<typeof trajectoryStep>;
export const shareRecipe = z.strictObject({
  schema: z.literal("altera.share.v1"),
  mode: z.enum(["poster", "visual"]).optional(),
  directions: z.array(direction).min(1).max(4),
  references: z.array(reference).max(32),
  steps: z.array(trajectoryStep).max(8).optional(),
});
export type ShareRecipe = z.infer<typeof shareRecipe>;
export const shareRecord = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  expiresAt: z.number().int().positive(),
});
export type ShareRecord = z.infer<typeof shareRecord>;
export const sharedExample = shareRecord.extend({ recipe: shareRecipe });

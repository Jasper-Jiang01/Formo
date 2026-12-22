import { inputPalette } from "./designIr.ts";
import type { CanvasNode, LockedFacts } from "./types.ts";
import type { ExploreMode } from "./posterSvg.ts";
import {
  briefSummary,
  editableFacts,
  explorationBrief,
  posterFacts,
  resolvedBriefLocks,
} from "./briefFacts.ts";
import { withExplorationSettings } from "./explorationSettings.ts";
import { referencePlan } from "./references.ts";
import {
  classifyUserIntent,
  needsVisual,
  noText,
  visualPlan,
  type EditScope,
  type IntentCategory,
  type TaskChoice,
} from "./imageTask.ts";

export interface BriefPacket {
  /** Normalized upstream brief node (with ready document text merged into `text`). */
  brief?: CanvasNode;
  /** Lossless raw user directive assembled from brief.text / gen.note / fallback brief.title. */
  rawDirective: string;
  /** Resolved execution mode: pure visual vs. poster layout. */
  mode: ExploreMode;
  isVisual: boolean;
  /** High-level task and fine-grained intent category. */
  task: Exclude<TaskChoice, "auto">;
  intentCategory: IntentCategory;
  /** Visual edit target scope (background / subject / region / both). */
  scope: EditScope;
  /** Primary image node if a unique source/draft asset is connected. */
  main?: CanvasNode;
  /** Whether execution requires an upstream primary image. */
  requiresSource: boolean;
  /** Final visual instruction (with exploration settings applied and lossless fallback). */
  visualInstruction: string;
  /** True only when lockedFacts contains at least one non-empty string value. */
  hasLockedFacts: boolean;
  /** Resolved poster locked facts (undefined in visual mode). */
  lockedFacts?: LockedFacts;
  /** Resolved poster copy defaults (empty strings in visual mode). */
  posterCopy: {
    title: string;
    sub: string;
    badge: string;
    cta: string;
    idea: string;
  };
  /** Concise human-readable summary of how the system interpreted the brief (WYSIWYG preview). */
  intentSummary: string;
}

const GENERIC_VISUAL_PLACEHOLDER = "保持原图主体，探索无字画面";
const PLACEHOLDER_BRIEF_TITLE_RE = /^未命?名探索(?:\s*\d+)?$/;

function cleanBriefTitle(title?: string): string {
  const trimmed = title?.trim() || "";
  return PLACEHOLDER_BRIEF_TITLE_RE.test(trimmed) ? "" : trimmed;
}

const SCOPE_LABELS: Record<EditScope, string> = {
  background: "仅换背景",
  subject: "仅改主体",
  region: "局部修改",
  both: "整体重塑",
};

export function hasNonEmptyLockedFacts(locked?: LockedFacts): boolean {
  return Boolean(locked && Object.values(locked).some((v) => typeof v === "string" && v.trim()));
}

const EXPLICIT_POSTER_RE =
  /海报|封面|传单|banner|横幅|展架|易拉宝|门票|邀请函|宣传图|活动图|主视觉图|标题|副标题|文案|排版|按钮|cta|报名|购票|抢购|时间|地点|价格|折扣|优惠|市集|展览|音乐节|发布会|\d+月\d+日|poster|flyer|cover|typography/i;

export function resolvePacketMode(brief?: CanvasNode, gen?: CanvasNode): ExploreMode {
  const note = gen?.note ?? "";
  const briefText = brief?.text ?? "";
  const briefTitle = cleanBriefTitle(brief?.title);
  const content = [briefTitle, briefText].join(" ");
  if (gen?.imageTask === "visual" || gen?.imageTask === "style") return "visual";
  if (gen?.mode === "visual") return "visual";
  if (noText.test(note) || noText.test(content)) return "visual";
  if (gen?.imageTask === "poster" && gen.mode === "poster") return "poster";
  // Prioritize explicit visual-edit instructions in brief.text or gen.note even if an old template brief.title mentions "海报".
  if (needsVisual(note) || (briefText.trim() && needsVisual(briefText)) || needsVisual(content)) {
    return "visual";
  }
  const hasExplicitPosterIntent =
    hasNonEmptyLockedFacts(brief?.lockedFacts) ||
    EXPLICIT_POSTER_RE.test(content) ||
    EXPLICIT_POSTER_RE.test(note);
  if (hasExplicitPosterIntent) return "poster";
  return "visual";
}

/**
 * Single Source of Truth compiler for upstream `brief` + `generate` node intent.
 * Every exploration path (first run, single-slot retry, UI preview) consumes this packet
 * so brief descriptions are never dropped, hijacked, or inconsistently parsed across cases.
 */
export function compileBriefPacket(
  rawBrief: CanvasNode | undefined,
  gen: CanvasNode,
  upstream: CanvasNode[],
): BriefPacket {
  const brief = explorationBrief(rawBrief);
  const note = gen.note?.trim() || "";
  const briefText = brief?.text?.trim() || "";
  const briefTitle = cleanBriefTitle(brief?.title);
  const hasLockedFacts = hasNonEmptyLockedFacts(brief?.lockedFacts);

  // Lossless raw directive: always preserve what the user actually wrote.
  const rawParts = [briefText, note].filter(Boolean);
  const rawDirective = rawParts.length ? [...new Set(rawParts)].join("\n") : briefTitle;

  const mode = resolvePacketMode(brief, gen);
  const isVisual = mode === "visual";
  const intentSource = note || briefText || briefTitle;
  const plan = visualPlan(gen, brief, upstream);
  const classified = classifyUserIntent(intentSource, Boolean(plan.main));
  // Lossless Fallback Invariant: if clause cleaning ever stripped a real user directive
  // down to the generic placeholder while rawDirective is non-empty, preserve rawDirective.
  let baseInstruction =
    plan.instruction && plan.instruction !== GENERIC_VISUAL_PLACEHOLDER
      ? plan.instruction
      : rawDirective || plan.instruction;
  if (isVisual && !plan.requiresSource && gen.exploreDimension !== "breed") {
    // Text-to-image routes can use the selected features without uploading a source image.
    const active = upstream.filter((n) => !n.disabled);
    const { color, composition, moods } = referencePlan(active, gen.upstreamDirectionLabel);
    const palette = inputPalette(active);
    const colors = palette?.colors ?? color?.analyzedColors;
    const tags = [...new Set([...moods, ...active.flatMap((n) => n.kind === "style" ? n.tags ?? [] : [])])];
    const features = [
      colors?.length && "配色：" + colors.slice(0, 5).join("、"),
      composition?.analyzedLayouts?.length && "构图：" + composition.analyzedLayouts.join("、"),
      tags.length && "氛围：" + tags.slice(0, 6).join("、"),
    ].filter(Boolean);
    if (features.length) {
      baseInstruction = [baseInstruction || "根据以下特征创作原创无字画面", ...features].join("\n");
    }
  }
  const visualInstruction = baseInstruction ? withExplorationSettings(baseInstruction, gen) : "";

  const lockedFacts = isVisual ? undefined : resolvedBriefLocks(brief);
  const suggested = isVisual ? {} : posterFacts(editableFacts(briefText));
  const posterCopy = {
    title: isVisual
      ? ""
      : lockedFacts?.title || briefTitle || (briefText ? briefSummary(briefText) : ""),
    sub: isVisual ? "" : lockedFacts?.sub || suggested.sub || "",
    badge: isVisual ? "" : lockedFacts?.badge || suggested.badge || "",
    cta: isVisual ? "" : lockedFacts?.cta || suggested.cta || "",
    idea: isVisual ? "" : brief?.idea || "",
  };

  const directivePreview = rawDirective
    ? rawDirective.replace(/\s+/g, " ").slice(0, 18) + (rawDirective.length > 18 ? "…" : "")
    : "";
  const intentSummary = isVisual
    ? [
        "纯视觉",
        SCOPE_LABELS[plan.scope],
        directivePreview ? `「${directivePreview}」` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : [
        "版式海报",
        hasLockedFacts ? "含锁定文案" : "",
        directivePreview ? `「${directivePreview}」` : "",
      ]
        .filter(Boolean)
        .join(" · ");

  return {
    brief,
    rawDirective,
    mode,
    isVisual,
    task: isVisual ? (classified.task === "poster" ? "visual" : classified.task) : "poster",
    intentCategory: classified.category,
    scope: plan.scope,
    main: plan.main,
    requiresSource: plan.requiresSource,
    visualInstruction,
    hasLockedFacts,
    lockedFacts,
    posterCopy,
    intentSummary,
  };
}

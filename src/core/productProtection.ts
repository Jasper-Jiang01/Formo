/**
 * Unified Product Protection Policy (Formo P0.1).
 *
 * Single source of truth consumed by AssetNode, MixNode, buildMixGenerationSpec,
 * styleTransferJob (first run & single-slot retry), and future variation matrices.
 */

export type ProductProtectionMode =
  | "auto"
  | "preserve_original"
  | "ai_preserve"
  | "creative_redesign";

export type EffectiveProductProtectionMode =
  | "preserve_original"
  | "ai_preserve"
  | "creative_redesign";

export type ProductEditableScope =
  | "background_only"
  | "background_and_lighting"
  | "whole_subject";

export type ProductExecutionMethod =
  | "local_composite"
  | "ai_product_swap"
  | "ai_visual_remix";

export type ProductPolicyTask =
  | "asset_badge"
  | "explore"
  | "retry"
  | "mix"
  | "matrix";

export interface ProductAssetLike {
  id?: number;
  name?: string;
  role?: string;
  image?: string;
  subjectProtection?: boolean;
  productProtectionMode?: ProductProtectionMode;
  productMaskVersion?: string;
  isModel3d?: boolean;
}

export interface ProductPolicyInput {
  mainAsset?: ProductAssetLike;
  /** Explicit node-level override (e.g. on generate or mix node) */
  explicitMode?: ProductProtectionMode;
  /** Legacy node-level boolean override */
  explicitSubjectProtection?: boolean;
  task?: ProductPolicyTask;
  instruction?: string;
  scope?: "subject" | "background" | "region" | "both" | string;
  hasSceneReference?: boolean;
  hasExplicitPaletteNode?: boolean;
  hasConfirmedMask?: boolean;
  hasMultiplePrimaryAssets?: boolean;
}

export interface ResolvedProductPolicy {
  requestedMode: ProductProtectionMode;
  effectiveMode: EffectiveProductProtectionMode;
  isAuto: boolean;
  suggestedMode?: "ai_preserve" | "creative_redesign";
  editableScope: ProductEditableScope;
  executionMethod: ProductExecutionMethod;
  protectProductSubject: boolean;
  mixStrategy: "product_swap" | "visual_remix";
  badgeLabel: string;
  shortLabel: string;
  outboundSummary: string[];
  blockedReason?: string;
  signaturePart: string;
}

export const PRODUCT_SUBJECT_RE =
  /商品|产品|瓶身|精华|包装|化妆品|护肤|电商|实物|主体保护|保留产品|保留商品|bottle|product|packaging|skincare|cosmetic|hardware/i;

export const PRODUCT_SWAP_NOTE_RE =
  /替换.*(?:产品|商品|主体)|换成我的|商品替换|主体替换|换掉?背景|保留前景主体|只换背景|产品图|product\s*swap|swap\s*subject|replace\s*(?:the\s*)?(?:background|subject|product)/i;

/**
 * Migrates legacy boolean `subjectProtection` to the unified `ProductProtectionMode`:
 * - true -> "ai_preserve"
 * - false -> "creative_redesign"
 * - undefined -> "auto"
 */
export function migrateLegacyProductProtection(
  legacy?: boolean,
  explicit?: ProductProtectionMode,
): ProductProtectionMode {
  if (explicit) return explicit;
  if (legacy === true) return "ai_preserve";
  if (legacy === false) return "creative_redesign";
  return "auto";
}

/**
 * Converts a unified mode back to the legacy boolean field for backward-compatible storage.
 */
export function toLegacySubjectProtection(
  mode: ProductProtectionMode,
): boolean | undefined {
  if (mode === "creative_redesign") return false;
  if (mode === "ai_preserve" || mode === "preserve_original") return true;
  return undefined;
}

function resolveRequestedMode(input: ProductPolicyInput): ProductProtectionMode {
  const overrideMode = migrateLegacyProductProtection(
    input.explicitSubjectProtection,
    input.explicitMode,
  );
  if (overrideMode !== "auto") return overrideMode;
  if (input.mainAsset) {
    return migrateLegacyProductProtection(
      input.mainAsset.subjectProtection,
      input.mainAsset.productProtectionMode,
    );
  }
  return "auto";
}

function shouldSuggestAiPreserve(input: ProductPolicyInput): boolean {
  if (input.mainAsset?.isModel3d) return false;
  if (input.scope === "background") return true;
  if (
    input.task === "mix" &&
    input.hasExplicitPaletteNode &&
    !(input.instruction && PRODUCT_SWAP_NOTE_RE.test(input.instruction))
  ) {
    return false;
  }
  const text = `${input.instruction ?? ""} ${input.mainAsset?.name ?? ""}`.trim();
  if (text && (PRODUCT_SUBJECT_RE.test(text) || PRODUCT_SWAP_NOTE_RE.test(text))) {
    return true;
  }
  const isPrimaryRole =
    input.mainAsset?.role === "作为主图" || input.mainAsset?.role === "已有原稿";
  if (isPrimaryRole && input.hasSceneReference && !input.hasExplicitPaletteNode) {
    return true;
  }
  return false;
}

export function resolveProductPolicy(
  input: ProductPolicyInput,
): ResolvedProductPolicy {
  const requestedMode = resolveRequestedMode(input);
  const isModel3d = Boolean(input.mainAsset?.isModel3d);
  const hasConfirmedMask = Boolean(
    input.hasConfirmedMask ?? input.mainAsset?.productMaskVersion,
  );
  const maskVersion = input.mainAsset?.productMaskVersion ?? "";

  let effectiveMode: EffectiveProductProtectionMode;
  let suggestedMode: "ai_preserve" | "creative_redesign" | undefined;
  let blockedReason: string | undefined;
  let badgeLabel: string;
  let shortLabel: string;

  if (isModel3d) {
    if (requestedMode === "preserve_original") {
      blockedReason = "3D 白模需先渲染定稿为商品图后，才能启用「保留原图」";
      effectiveMode = "creative_redesign";
      badgeLabel = "3D 白模 · 创意改款";
      shortLabel = "3D 白模改款";
    } else if (requestedMode === "ai_preserve") {
      effectiveMode = "ai_preserve";
      badgeLabel = "AI 尽量保留 · 包装需人工复核";
      shortLabel = "AI 尽量保留";
    } else {
      effectiveMode = "creative_redesign";
      suggestedMode = requestedMode === "auto" ? "creative_redesign" : undefined;
      badgeLabel =
        requestedMode === "auto"
          ? "3D 白模 · 默认创意改款"
          : "创意改款 · 允许重绘材质与配色";
      shortLabel = "创意改款";
    }
  } else if (requestedMode === "preserve_original") {
    if (hasConfirmedMask) {
      effectiveMode = "preserve_original";
      badgeLabel = "保留原图 · 只生成背景与投影";
      shortLabel = "保留原图";
    } else {
      blockedReason =
        "尚未确认商品遮罩范围，无法以「保留原图」名义提交，当前按「AI 尽量保留」处理";
      effectiveMode = "ai_preserve";
      badgeLabel = "需先确认商品范围（当前按 AI 尽量保留）";
      shortLabel = "待确认范围";
    }
  } else if (requestedMode === "ai_preserve") {
    effectiveMode = "ai_preserve";
    badgeLabel = "AI 尽量保留 · 包装需人工复核";
    shortLabel = "AI 尽量保留";
  } else if (requestedMode === "creative_redesign") {
    effectiveMode = "creative_redesign";
    badgeLabel = "创意改款 · 允许重绘材质与配色";
    shortLabel = "创意改款";
  } else {
    // requestedMode === "auto"
    if (shouldSuggestAiPreserve(input)) {
      effectiveMode = "ai_preserve";
      suggestedMode = "ai_preserve";
      badgeLabel = "自动 · 建议 AI 尽量保留";
      shortLabel = "自动 · AI 保留";
    } else {
      effectiveMode = "creative_redesign";
      suggestedMode = "creative_redesign";
      badgeLabel = "自动 · 创意改款";
      shortLabel = "自动 · 创意改款";
    }
  }

  if (input.hasMultiplePrimaryAssets && effectiveMode !== "creative_redesign") {
    blockedReason =
      blockedReason ?? "检测到多个主图，请先指定唯一主图并明确其余参考用途";
  }

  const executionMethod: ProductExecutionMethod =
    effectiveMode === "preserve_original"
      ? "local_composite"
      : effectiveMode === "ai_preserve"
        ? "ai_product_swap"
        : "ai_visual_remix";

  const editableScope: ProductEditableScope =
    effectiveMode === "preserve_original"
      ? "background_only"
      : effectiveMode === "ai_preserve"
        ? "background_and_lighting"
        : "whole_subject";

  const protectProductSubject = effectiveMode !== "creative_redesign";
  const mixStrategy: "product_swap" | "visual_remix" = protectProductSubject
    ? "product_swap"
    : "visual_remix";

  const outboundSummary =
    executionMethod === "local_composite"
      ? ["仅发送场景参考与空间描述（原商品 RGB 留在本机）"]
      : executionMethod === "ai_product_swap"
        ? ["发送商品主图与场景参考（AI 尽量保留包装，出图需复核）"]
        : ["发送参考主图与风格参考（概念图，允许重绘材质与颜色）"];

  const signaturePart = [
    requestedMode,
    effectiveMode,
    executionMethod,
    maskVersion,
  ].join("|");

  return {
    requestedMode,
    effectiveMode,
    isAuto: requestedMode === "auto",
    suggestedMode,
    editableScope,
    executionMethod,
    protectProductSubject,
    mixStrategy,
    badgeLabel,
    shortLabel,
    outboundSummary,
    blockedReason,
    signaturePart,
  };
}

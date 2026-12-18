import {
  assignLayoutVariants,
  applyPosterThemes,
  constrainDirection,
  directionLabel,
  directionLocks,
  withExplorationSettings,
} from "../core/explorationSettings.ts";
import { quoteExploreRun, type CreditBreakdownItem, type EditIntent } from "../core/platform.ts";
import { supportsMultiImageModel } from "../core/ai/providerAdapters.ts";
import { imageRoute, type AiConfig } from "../core/aiConfig.ts";
import type { AiDirectionProposal } from "../core/aiClient.ts";
import type {
  ArtworkSpec,
  IconColorMode,
  ImageCropStrategy,
  VisualTarget,
  VisualTreatment,
} from "../core/posterSvg.ts";
import type { FontPersonality } from "../core/typography.ts";
import type { CanvasEdge, CanvasNode, DirectionItem, StyleDna } from "../core/types.ts";
import {
  collectUpstreamNodes,
  inputConflict,
  isIconColorRepairIntent,
  sourceImage,
} from "./graphHelpers.ts";
import { CONCEPT_INFO, ICON_COLOR_INFO, LAYOUT_MAP, VISUAL_TREATMENT_INFO } from "./initialGraph.ts";
import { referencePlan, type ReferencePhoto } from "../core/references.ts";
import { planLayouts } from "../core/directions.ts";
import { applyLockedPaletteToArtwork } from "../core/artworkQuality.ts";
import { buildDnaDimensionDirective, buildLocalDecomposition } from "../core/designDeconstruct.ts";
import { resolveProductPolicy } from "../core/productProtection.ts";
import {
  buildLocalDirectionMeta,
  inferSemanticLayoutOrder,
  inferSemanticMotifSequence,
  inferSemanticPalette,
  inferSemanticTexture,
  type SemanticPaletteResult,
} from "../core/localSemantics.ts";
import {
  visualRequest,
  imageInstruction,
  isPageRedesignRequest,
  requestedColor,
} from "../core/imageTask.ts";
import { hexToHsv } from "../core/paletteTools.ts";
import { compileBriefPacket, type BriefPacket } from "../core/briefPacket.ts";
import type { SmartCompositionAnalysis } from "../core/smartLayout.ts";
import { hasUpstreamContent } from "../core/nodeRegistry.ts";
import { compileDesignIR } from "../core/designIr.ts";
import { buildModel3dRenderDirective } from "../core/model3d.ts";
import { buildSwatchReference, SWATCH_SCOPE } from "../core/paletteSwatch.ts";
import type { QualityReport } from "../core/imageQuality.ts";
import type { ModelClient } from "./loadModelClient.ts";

export function formatStyleDna(dna?: StyleDna): string | undefined {
  if (!dna?.summary) return undefined;
  return [
    dna.summary,
    dna.headerStyle ? `Header: ${dna.headerStyle}` : "",
    dna.cardStyle ? `Cards: ${dna.cardStyle}` : "",
    dna.buttonStyle ? `Buttons/Tags: ${dna.buttonStyle}` : "",
    dna.spacing ? `Spacing: ${dna.spacing}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}

export function inferEditIntent(
  instruction: string,
  styleRefCount: number,
  scope: string,
  brief?: CanvasNode,
  gen?: CanvasNode,
): EditIntent {
  if (isPageRedesignRequest(instruction) || styleRefCount > 0) return "page_style";
  if (isIconColorRepairIntent(brief, gen) || scope === "subject" || scope === "background")
    return "icon_recolor";
  return "photo_edit";
}

// Shared image-job setup for first runs and single-slot retries, so both paths
// send identical style context, framing and routing intent.
export function styleTransferJob(input: {
  photos: ReferencePhoto[];
  img?: string;
  instruction: string;
  scope: string;
  brief?: CanvasNode;
  gen: CanvasNode;
  pal?: CanvasNode;
  style?: CanvasNode;
  colorRef?: { analyzedPaletteName?: string; analyzedColors?: string[] };
  moodTags: string[];
  styleDna?: StyleDna;
  multiImageSupported: boolean;
  isModel3dSource?: boolean;
  mainAssetNode?: CanvasNode;
}) {
  const { img, instruction, scope, gen, pal, style, colorRef, mainAssetNode } = input;
  const ir = compileDesignIR(
    [...(pal ? [pal] : []), ...(style ? [style] : []), ...(mainAssetNode ? [mainAssetNode] : [])],
    {
      isVisual: true,
      brief: input.brief,
      styleDnaSummary: formatStyleDna(input.styleDna),
      geneBindings: gen.geneBindings,
    },
  );
  const baseStyleRefs = input.photos.filter((p) => p.image !== img);
  const swatchRef =
    input.multiImageSupported &&
    ir.palette?.explicitOverride &&
    baseStyleRefs.length < 3
      ? buildSwatchReference(ir.palette.colors, ir.palette.accent)
      : undefined;
  const styleRefs = swatchRef ? [...baseStyleRefs, swatchRef] : baseStyleRefs;
  const productPolicy = resolveProductPolicy({
    mainAsset: mainAssetNode
      ? {
          id: mainAssetNode.id,
          name: mainAssetNode.name,
          role: mainAssetNode.role,
          image: mainAssetNode.image,
          subjectProtection: mainAssetNode.subjectProtection,
          productProtectionMode: mainAssetNode.productProtectionMode,
          productMaskVersion: mainAssetNode.productMaskVersion,
          isModel3d: input.isModel3dSource || mainAssetNode.kind === "model3d",
        }
      : input.isModel3dSource
        ? { isModel3d: true }
        : undefined,
    explicitMode: gen.productProtectionMode,
    explicitSubjectProtection: gen.subjectProtection,
    task: "explore",
    instruction,
    scope: scope as "subject" | "background" | "region" | "both",
    hasSceneReference: baseStyleRefs.length > 0,
    hasExplicitPaletteNode: Boolean(ir.palette?.explicitOverride),
  });
  const protectProductSubject = productPolicy.protectProductSubject;
  return {
    designIr: ir,
    productPolicy,
    styleRefs,
    styleContext: {
      styleRefCount: styleRefs.length,
      styleRefScopes: styleRefs.map((r) => r.scope),
      paletteName: ir.palette?.name || colorRef?.analyzedPaletteName,
      paletteColors: ir.palette?.colors?.length ? ir.palette.colors : colorRef?.analyzedColors,
      paletteAccent: ir.palette?.accent,
      paletteOverride: ir.palette?.explicitOverride,
      moodTags: input.moodTags,
      styleStrength: ir.style.strength ?? style?.strength,
      styleDna: formatStyleDna(input.styleDna),
      multiImageSupported: input.multiImageSupported,
      isModel3dSource: input.isModel3dSource,
      protectProductSubject,
    },
    frame: img
      ? (gen.frameMode ??
        (isPageRedesignRequest(instruction) || baseStyleRefs.length > 0
          ? ("original" as const)
          : undefined))
      : ("crop" as const),
    intent: inferEditIntent(instruction, baseStyleRefs.length, scope, input.brief, gen),
    qualityOptions: {
      skipOcr: isPageRedesignRequest(instruction),
      isPage: !input.isModel3dSource && isPageRedesignRequest(instruction),
      isModel3dSource: input.isModel3dSource,
      scope,
      styleImages: baseStyleRefs.filter((r) => r.scope !== SWATCH_SCOPE).map((r) => r.image),
      targetPalette: ir.palette?.explicitOverride ? ir.palette.colors : undefined,
    },
  };
}

// User constraints limit the set. Image analysis only ranks the available layouts.
export function allowedLayouts(gen: CanvasNode, layout?: CanvasNode, suggested?: string[]) {
  const locked = gen.layouts?.length ? gen.layouts : layout?.layouts;
  const keys = (locked?.length ? locked : (suggested ?? []))
    .map((name) => LAYOUT_MAP[name])
    .filter((key): key is ArtworkSpec["layout"] => !!key);
  if (!locked?.length || !keys.length) keys.push(...Object.values(LAYOUT_MAP));
  return [...new Set(keys)];
}

// Freeze the task, model and upper bound before asking for consent.
// Managed visual runs send just the source, without a separate text planning call.
export function canvasRequest(
  base: AiConfig,
  refs: ReferencePhoto[],
  visual: boolean,
  img?: string,
  extend = false,
  count = 1,
) {
  const p = base.platform;
  if (!p || !base.enabled)
    return { cfg: base, photos: refs, label: "", directImage: false, breakdown: [] as CreditBreakdownItem[] };
  const quoted = quoteExploreRun(p, {
    isVisual: visual,
    hasMainImage: Boolean(img),
    extend,
    refCount: refs.length,
    count,
  });
  if (!quoted) {
    return {
      cfg: { ...base, enabled: false },
      photos: [],
      label: "",
      directImage: false,
      breakdown: [] as CreditBreakdownItem[],
    };
  }
  if (visual) {
    const { offer, label, cost, breakdown } = quoted;
    const canMultiImage =
      Boolean(img && !extend) &&
      ((offer.provider === "火山方舟" &&
        supportsMultiImageModel("https://ark.cn-beijing.volces.com/api/v3", offer.model)) ||
        (offer.provider === "OpenRouter" &&
          supportsMultiImageModel("https://openrouter.ai/api/v1", offer.model)));
    const styleRefs = canMultiImage
      ? refs
          .filter((r) => r.image !== img)
          .slice(0, 3)
          .map((r) => ({ ...r, required: false }))
      : [];
    const photos = img ? [{ image: img, scope: "编辑主图", required: true }, ...styleRefs] : [];
    return {
      cost,
      breakdown,
      cfg: { ...base, model: offer.model },
      photos,
      label,
      directImage: true,
    };
  }
  const { offer, label, cost, breakdown, task } = quoted;
  const planTask = task === "vision" ? ("vision" as const) : ("plan" as const);
  return {
    cost,
    breakdown,
    cfg: { ...base, model: offer.model, platform: { ...p, planTask } },
    photos: planTask === "vision" ? refs : [],
    label,
    directImage: false,
  };
}

export function resolveVisualModel(
  aiConfig: AiConfig,
  gen: CanvasNode,
  isVisual: boolean,
  img: string | undefined,
  instruction: string,
  options: { requireInstruction?: boolean } = {},
): { ok: true; model: string } | { ok: false; error: string } {
  let model = aiConfig.imageModel;
  if (isVisual && aiConfig.enabled) {
    if (options.requireInstruction && !instruction.trim()) {
      return { ok: false, error: "请补充要生成的画面内容" };
    }
    if (!img && gen.frameMode === "extend") {
      return { ok: false, error: "扩图需要主图" };
    }
    const hasImageModel = Boolean(
      (aiConfig.platform &&
        (gen.frameMode === "extend"
          ? aiConfig.platform.routes.extend
          : img
            ? aiConfig.platform.routes.edit
            : aiConfig.platform.routes.generate)) ||
        (!aiConfig.platform &&
          (gen.frameMode === "extend"
            ? aiConfig.maskModel?.trim()
            : (!img && aiConfig.textImageModel?.trim()) || aiConfig.imageModel?.trim())),
    );
    if (hasImageModel || !img || gen.frameMode === "extend") {
      try {
        model = imageRoute(aiConfig, !!img, false, gen.frameMode === "extend").model;
      } catch (e) {
        const msg = (e as Error).message;
        return {
          ok: false,
          error:
            options.requireInstruction && msg === "请先设置图片模型" && !img
              ? "未连接主图，请先上传参考图（设为「作为主图」），或在右上角「模型」中配置文生图模型"
              : msg,
        };
      }
    } else {
      model = "";
    }
  }
  if (isVisual && isPageRedesignRequest(instruction) && (!aiConfig.enabled || !model)) {
    return {
      ok: false,
      error:
        "页面结构与风格改版需要配置图片编辑模型（如火山方舟 Seedream 4.0、硅基流动 Qwen-Image-Edit 或 OpenAI gpt-image-1），请在右上角「模型」中开启并填写图片模型",
    };
  }
  return { ok: true, model };
}

export function shouldSkipVisualPlanner(
  directImage: boolean,
  isVisual: boolean,
  model: string,
  instruction: string,
  client: ModelClient | undefined,
  aiConfig: AiConfig,
): boolean {
  return (
    directImage ||
    (isVisual &&
      Boolean(model) &&
      (isPageRedesignRequest(instruction) || Boolean(client?.supportsMultiImageInput(aiConfig))))
  );
}

export interface ExploreInputs {
  upstream: CanvasNode[];
  brief?: CanvasNode;
  pal?: CanvasNode;
  lay?: CanvasNode;
  style?: CanvasNode;
  colorAsset?: ReturnType<typeof referencePlan>["color"];
  compAsset?: ReturnType<typeof referencePlan>["composition"];
  planRefs: ReturnType<typeof referencePlan>["refs"];
  photos: ReferencePhoto[];
  baseColors: string[];
  accent: string;
  semanticPalette?: SemanticPaletteResult;
  semanticQuery: string;
  ratio: string;
  layoutSequence: ArtworkSpec["layout"][];
  resolvedMode: "visual" | "poster";
  isVisual: boolean;
  briefPacket: BriefPacket;
  main?: BriefPacket["main"];
  scope: BriefPacket["scope"];
  instruction: string;
  requiresSource: boolean;
  isModel3dSource: boolean;
  img?: string;
  count: number;
  locked?: CanvasNode["lockedFacts"];
  title: string;
  sub: string;
  badgeDefault: string;
  ctaDefault: string;
  uniqueMoodTags: string[];
  idea: string;
  borrowSummaryParts: string[];
  fallbackNameFromUpstream?: string;
}

export function collectExploreInputs(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  gen: CanvasNode,
  fileReads: { has(id: number): boolean },
): { ok: true; data: ExploreInputs } | { ok: false; error: string } {
  const upstream = collectUpstreamNodes(nodes, edges, gen.id);
  const conflict = inputConflict(upstream, gen.upstreamDirectionLabel);
  if (conflict) return { ok: false, error: conflict };

  const rawBrief = upstream.find((n) => n.kind === "brief");
  if (rawBrief && fileReads.has(rawBrief.id)) return { ok: false, error: "文档读取中，请稍后再试" };
  const briefPacket = compileBriefPacket(rawBrief, gen, upstream);
  const brief = briefPacket.brief;
  const pal = upstream.find((n) => n.kind === "palette");
  const dnaNodes = upstream.filter((n) => n.kind === "dna");
  const primaryDna = dnaNodes[dnaNodes.length - 1];
  const lay = upstream.find((n) => n.kind === "layout");
  const style = upstream.find((n) => n.kind === "style");

  const { color: colorAsset, composition: compAsset, moods, photos, refs: planRefs } =
    referencePlan(upstream, gen.upstreamDirectionLabel);
  const dnaMoods = dnaNodes.flatMap((d) => d.tags || d.analyzedMoodTags || d.decomposition?.texture.moodTags || []);
  const semanticQuery = [
    brief?.title,
    brief?.text,
    gen.note,
    gen.avoid && "避免：" + gen.avoid,
    ...(style?.tags || []),
    ...dnaMoods,
    ...moods,
  ]
    .filter(Boolean)
    .join("\n");
  const inferredSemantic = inferSemanticPalette(semanticQuery);
  const dnaColors = primaryDna?.colors?.length
    ? primaryDna.colors
    : primaryDna?.analyzedColors?.length
      ? primaryDna.analyzedColors
      : undefined;
  const hasLockedPalette = Boolean(pal?.colors?.length || dnaColors?.length);
  const hasRefColor = Boolean(colorAsset?.analyzedColors?.length);
  // Priority: 1. Locked palette / DNA node > 2. Explicit user color/style constraint > 3. Reference image color > 4. Genre default > 5. Fallback
  const useExplicitSemantic = !hasLockedPalette && inferredSemantic.priority === "explicit";
  const semanticPalette =
    hasLockedPalette || (hasRefColor && !useExplicitSemantic) ? undefined : inferredSemantic;
  const baseColors = pal?.colors?.length
    ? pal.colors
    : dnaColors?.length
      ? dnaColors
      : useExplicitSemantic
        ? inferredSemantic.colors
        : colorAsset?.analyzedColors?.length
          ? colorAsset.analyzedColors
        : inferredSemantic.colors;
  const accent =
    pal?.lockColor ||
    (useExplicitSemantic ? inferredSemantic.accent : undefined) ||
    colorAsset?.analyzedLock ||
    semanticPalette?.accent ||
    baseColors[2] ||
    "#8B74FF";
  const ratio = gen.ratio || lay?.ratio || compAsset?.analyzedRatio || "3:4";
  const hasLockedOrAnalyzedLayouts = Boolean(
    gen.layouts?.length || lay?.layouts?.length || compAsset?.analyzedLayouts?.length,
  );
  const layoutSequence = hasLockedOrAnalyzedLayouts
    ? allowedLayouts(gen, lay, compAsset?.analyzedLayouts)
    : inferSemanticLayoutOrder(semanticQuery);

  if (
    !gen.note?.trim() &&
    !brief?.text?.trim() &&
    !brief?.title?.trim() &&
    !Object.values(brief?.lockedFacts ?? {}).some((value) => value?.trim()) &&
    !hasUpstreamContent(upstream)
  ) {
    return { ok: false, error: "请先输入探索要求或连接有效素材" };
  }

  const model3dNode = upstream.find((n) => n.kind === "model3d" && n.image);
  const hasExplicitPosterBrief = Boolean(
    Object.values(briefPacket.lockedFacts ?? {}).some((v) => v?.trim()) ||
      /海报|排版|邀请函|宣传单|报名卡|活动卡|宣传页|封面排版|标题|副标题|文案|按钮|角标|\b(?:poster|flyer|slogan)\b/i.test(
        [brief?.title, brief?.text, gen.note].filter(Boolean).join(" "),
      ),
  );
  const resolvedMode =
    model3dNode && !hasExplicitPosterBrief ? "visual" : briefPacket.mode;
  const isVisual = resolvedMode === "visual";
  const { main, scope, requiresSource } = briefPacket;
  const typedDnaDirectives: string[] = [];
  for (const edge of edges) {
    if (edge.to !== gen.id || !edge.dimension) continue;
    const src = nodes.find((n) => n.id === edge.from && !n.disabled && n.kind === "asset");
    if (!src) continue;
    const decomp = src.decomposition ?? buildLocalDecomposition(src);
    const directive = buildDnaDimensionDirective(decomp, edge.dimension, {
      isVisual,
      sourceLabel: src.name?.replace(/\.[^.]+$/, ""),
    });
    if (directive) typedDnaDirectives.push(directive);
  }
  const baseInstruction = briefPacket.visualInstruction;
  const instruction = [
    model3dNode ? buildModel3dRenderDirective(model3dNode.model3d) : "",
    ...typedDnaDirectives,
    baseInstruction,
  ]
    .filter(Boolean)
    .join("\n");
  const img = isVisual
    ? (main?.image ?? main?.artwork?.image ?? model3dNode?.image)
    : sourceImage(upstream, gen.upstreamDirectionLabel);
  if (isVisual && requiresSource && !img) {
    return {
      ok: false,
      error: "视觉处理需要主图，请将一张目标素材设为「作为主图」或「已有原稿」",
    };
  }
  const count = Math.max(1, Math.min(100, gen.directionCount || gen.directions?.length || 3));

  const locked = briefPacket.lockedFacts;
  const fallbackNameFromUpstream = gen.note?.slice(0, 12);
  const { title, sub, badge: badgeDefault, cta: ctaDefault, idea } = briefPacket.posterCopy;
  const uniqueMoodTags = [...new Set([...(style?.tags || []), ...moods])].slice(0, 6);

  const borrowSummaryParts: string[] = [];
  if (model3dNode) borrowSummaryParts.push(`3D:${model3dNode.model3d?.fileName || model3dNode.name || "白模视角"}`);
  if (pal) borrowSummaryParts.push(`配色:${pal.name || "自定"}`);
  else if (colorAsset) borrowSummaryParts.push(`借色:${colorAsset.name || "参考图"}`);
  if (compAsset) borrowSummaryParts.push(`借构图:${compAsset.name || "参考图"}`);
  if (style) borrowSummaryParts.push(`情绪板:${style.name || "风格"}`);

  return {
    ok: true,
    data: {
      upstream,
      brief,
      pal,
      lay,
      style,
      colorAsset,
      compAsset,
      planRefs,
      photos,
      baseColors,
      accent,
      semanticPalette,
      semanticQuery,
      ratio,
      layoutSequence,
      resolvedMode,
      isVisual,
      briefPacket,
      main,
      scope,
      instruction,
      requiresSource,
      isModel3dSource: Boolean(model3dNode),
      img,
      count,
      locked,
      title,
      sub,
      badgeDefault,
      ctaDefault,
      uniqueMoodTags,
      idea,
      borrowSummaryParts,
      fallbackNameFromUpstream,
    },
  };
}

export async function planDirectionsStage(params: {
  client: ModelClient;
  aiConfig: AiConfig;
  gen: CanvasNode;
  inputs: ExploreInputs;
  approvedPhotos: ReferencePhoto[];
  requestedTarget: VisualTarget;
  signal: AbortSignal;
  setRunStatus: (msg: string) => void;
}): Promise<{ aiDirs: AiDirectionProposal[] | null; aiError?: string }> {
  const { client, aiConfig, gen, inputs, approvedPhotos, requestedTarget, signal, setRunStatus } =
    params;
  const stageTimers: ReturnType<typeof setTimeout>[] = [
    setTimeout(() => {
      if (!signal.aborted) setRunStatus("正在搭配配色与视觉方向…");
    }, 1800),
    setTimeout(() => {
      if (!signal.aborted) setRunStatus("正在校验构图与细节…");
    }, 4200),
  ];
  try {
    const ir = compileDesignIR(inputs.upstream, {
      isVisual: inputs.isVisual,
      brief: inputs.brief,
    });
    const lockedColorIndices =
      ir.palette?.accent && ir.palette.colors.length
        ? [ir.palette.colors.indexOf(ir.palette.accent)].filter((idx) => idx >= 0)
        : undefined;
    const designIrSummary = ir.overrides.length
      ? ir.overrides
          .map((o) => `${o.winner} 覆盖 ${o.overridden.join("、")}（${o.reason}）`)
          .join("；")
      : undefined;
    const aiOutcome = await client.generateDirectionsWithAi(
      {
        mode: inputs.resolvedMode,
        visualTarget: requestedTarget,
        references: approvedPhotos,
        allowedLayouts:
          gen.exploreDimension === "palette" || gen.exploreDimension === "texture"
            ? inputs.layoutSequence.slice(0, 1)
            : inputs.layoutSequence,
        briefTitle: inputs.isVisual
          ? "无字视觉探索"
          : inputs.brief?.title || inputs.fallbackNameFromUpstream || "图标视觉探索",
        briefText: inputs.isVisual
          ? inputs.instruction
          : inputs.brief?.text || gen.note || "保持主体清晰，输出差异化视觉方案",
        idea: inputs.idea,
        note: inputs.isVisual ? "禁止新增文字" : withExplorationSettings(gen.note || "", gen),
        moodTags: inputs.style?.strength
          ? [inputs.style.strength, ...inputs.uniqueMoodTags]
          : inputs.uniqueMoodTags,
        paletteName: ir.palette?.name || inputs.pal?.name || inputs.colorAsset?.analyzedPaletteName || "定制色系",
        paletteColors: ir.palette?.colors,
        lockedColorIndices: lockedColorIndices?.length ? lockedColorIndices : undefined,
        paletteOverride: ir.palette?.explicitOverride,
        designIrSummary,
        lockedFacts: inputs.locked,
      },
      inputs.count,
      aiConfig,
      signal,
    );
    if (aiConfig.platform && aiOutcome.actualModel) aiConfig.model = aiOutcome.actualModel;
    return { aiDirs: aiOutcome.data, aiError: aiOutcome.error };
  } finally {
    for (const timer of stageTimers) clearTimeout(timer);
  }
}

export interface RenderImagesResult {
  aborted: boolean;
  failedError?: string;
  model: string;
  generatedImages: Array<string | null>;
  sizes: ([number, number] | undefined)[];
  imageErrors: (string | undefined)[];
  reports: (QualityReport | undefined)[];
  aiError?: string;
}

export async function renderAndInspectImagesStage(params: {
  client: ModelClient;
  aiConfig: AiConfig;
  gen: CanvasNode;
  inputs: ExploreInputs;
  approvedPhotos: ReferencePhoto[];
  directImage: boolean;
  model: string;
  styles: VisualTreatment[];
  signal: AbortSignal;
  setRunStatus: (msg: string) => void;
  onStyleDnaUpdate: (styleId: number, dna: StyleDna) => void;
  onImageReady?: (index: number, dataUrl: string) => void;
}): Promise<RenderImagesResult> {
  const {
    client,
    aiConfig,
    gen,
    inputs,
    approvedPhotos,
    directImage,
    styles,
    signal,
    setRunStatus,
    onStyleDnaUpdate,
    onImageReady,
  } = params;
  let { model } = params;
  const { count, img, instruction, scope, brief, pal, style, planRefs, uniqueMoodTags, requiresSource } =
    inputs;

  setRunStatus(`正在绘制 ${count} 张视觉探索稿…`);
  const styleRefs = approvedPhotos.filter((p) => p.image !== img);
  let activeStyleDna = style?.styleDna;
  if (style && styleRefs.length > 0) {
    const hash = client.computeStyleSourceHash(styleRefs.map((r) => r.image));
    if (activeStyleDna?.sourceHash !== hash) {
      activeStyleDna = undefined;
      const canExtractDna =
        aiConfig.enabled &&
        Boolean(aiConfig.platform ? aiConfig.platform.routes.vision : aiConfig.apiKey);
      if (canExtractDna && (!directImage || !client.supportsMultiImageInput(aiConfig) || styleRefs.length > 0)) {
        setRunStatus("正在提炼情绪板风格 DNA（首次提炼后将自动缓存）…");
        const dnaRes = await client.extractStyleDnaWithVlm(
          styleRefs.map((r) => r.image),
          aiConfig,
          signal,
        );
        if (signal.aborted) {
          return {
            aborted: true,
            model,
            generatedImages: [],
            sizes: [],
            imageErrors: [],
            reports: [],
          };
        }
        if (dnaRes.data) {
          const nextDna: StyleDna = { ...dnaRes.data, sourceHash: hash };
          activeStyleDna = nextDna;
          onStyleDnaUpdate(style.id, nextDna);
        }
        setRunStatus(`正在绘制 ${count} 张视觉探索稿…`);
      }
    }
  }

  const job = styleTransferJob({
    photos: approvedPhotos,
    img,
    instruction,
    scope,
    brief,
    gen,
    pal,
    style,
    colorRef: planRefs.find((r) => r.image !== img && r.analyzedColors?.length),
    moodTags: uniqueMoodTags,
    styleDna: activeStyleDna,
    multiImageSupported: client.supportsMultiImageInput(aiConfig),
    isModel3dSource: inputs.isModel3dSource,
    mainAssetNode: inputs.main,
  });

  const imgResults = await client.generateImages(
    Array.from({ length: count }, (_, i) => {
      const request = visualRequest(
        instruction,
        i,
        styles[i],
        (gen.directions?.find((d) => d.label === directionLabel(i))?.version ?? 0) + 1,
        {
          dimension: gen.exploreDimension,
          divergence: gen.divergence,
          scope,
          paletteLocked: Boolean(job.designIr.palette?.explicitOverride),
          isModel3dSource: inputs.isModel3dSource,
        },
      );
      return imageInstruction(request, scope, !!img, i, job.styleContext);
    }),
    aiConfig,
    img,
    signal,
    {
      requireSource: requiresSource,
      ratio: gen.ratio,
      frame: job.frame,
      styleImages: job.styleRefs,
      intent: job.intent,
      onProgress: (done, total) => {
        if (!signal.aborted) {
          setRunStatus(`正在调用 ${model} 生成图片（已完成 ${done}/${total}）…`);
        }
      },
      onImageReady: (index, result) => {
        if (!signal.aborted && result.data && result.data !== img) {
          onImageReady?.(index, result.data);
        }
      },
    },
  );
  if (signal.aborted) {
    return {
      aborted: true,
      model,
      generatedImages: [],
      sizes: [],
      imageErrors: [],
      reports: [],
    };
  }

  model = imgResults.find((result) => result.actualModel)?.actualModel ?? model;
  if (directImage) aiConfig.model = model;
  const seen = new Set<string>();
  for (const result of imgResults) {
    if (!result.data) continue;
    if (seen.has(result.data) || result.data === img) {
      result.error = seen.has(result.data) ? "图片与其他方向重复" : "模型原样返回主图";
      result.data = null;
    } else seen.add(result.data);
  }

  const reports: (QualityReport | undefined)[] = [];
  if (typeof document !== "undefined") {
    // Never block direction reveal on slow local Tesseract OCR (serial CPU queue can stall 40–90s).
    // Fast local pixel checks (flatness, palette adherence, SSIM, subject/bg delta) complete in <50ms.
    setRunStatus("正在检查成图尺寸与画面变化…");
    const { checkQuality } = await import("@core/imageQuality.ts");
    const fastQualityOptions = { ...job.qualityOptions, skipOcr: true };
    await Promise.all(
      imgResults.map(async (imgResult, i) => {
        if (!imgResult.data) return;
        try {
          reports[i] = await checkQuality(imgResult.data, img, signal, fastQualityOptions);
        } catch (e) {
          if (signal.aborted) return;
          imgResult.data = null;
          imgResult.error = (e as Error).message;
        }
      }),
    );
    if (signal.aborted) {
      return {
        aborted: true,
        model,
        generatedImages: [],
        sizes: [],
        imageErrors: [],
        reports: [],
      };
    }
  }

  const generatedImages = imgResults.map((r) => r.data);
  const sizes: ([number, number] | undefined)[] = [];
  const imageErrors: (string | undefined)[] = [];
  imgResults.forEach((result, i) => {
    sizes[i] = result.size;
    if (!result.data) imageErrors[i] = `${directionLabel(i)} · ${result.error || "未返回图片"}`;
  });

  let aiError: string | undefined;
  if (imageErrors.length) {
    const first = imgResults[0]?.error;
    aiError =
      first && imgResults.every((r) => r.error === first)
        ? first
        : imageErrors.filter(Boolean).join("，");
  }

  return {
    aborted: false,
    failedError: !generatedImages.some(Boolean) ? aiError || "模型没有返回图片" : undefined,
    model,
    generatedImages,
    sizes,
    imageErrors,
    reports,
    aiError,
  };
}

export function buildExploreDirections(params: {
  nodeId: number;
  gen: CanvasNode;
  inputs: ExploreInputs;
  aiConfig: AiConfig;
  model: string;
  requestedTarget: VisualTarget;
  aiDirs: AiDirectionProposal[] | null;
  styles: VisualTreatment[];
  generatedImages: Array<string | null>;
  sizes: ([number, number] | undefined)[];
  reports: (QualityReport | undefined)[];
  imageErrors: (string | undefined)[];
  smartCompositions?: Array<SmartCompositionAnalysis | null>;
  aiError?: string;
  latencyMs: number;
}) {
  const {
    nodeId,
    gen,
    inputs,
    aiConfig,
    model,
    requestedTarget,
    aiDirs,
    styles,
    generatedImages,
    sizes,
    reports,
    imageErrors,
    smartCompositions,
    aiError,
    latencyMs,
  } = params;
  const {
    brief,
    pal,
    compAsset,
    main,
    baseColors,
    accent,
    semanticPalette,
    semanticQuery,
    ratio,
    layoutSequence,
    resolvedMode,
    isVisual,
    img,
    count,
    locked,
    title,
    sub,
    badgeDefault,
    ctaDefault,
    uniqueMoodTags,
    idea,
    borrowSummaryParts,
  } = inputs;

  const usedImageGen = generatedImages.some(Boolean);
  const themeSets: { bg: string; fg: string; accent: string; colors: string[] }[] =
    semanticPalette?.themes ?? [
      { bg: baseColors[0] || "#12162E", fg: "#F5F7FF", accent, colors: baseColors },
      {
        bg: baseColors[4] || "#FFF1DA",
        fg: baseColors[0] || "#18181B",
        accent,
        colors: baseColors,
      },
      {
        bg: baseColors[1] || "#102320",
        fg: "#F4F7FA",
        accent: pal?.lockColor || baseColors[3] || accent,
        colors: baseColors,
      },
      {
        bg: pal ? baseColors[2] || baseColors[0] || "#1A1724" : "#1A1724",
        fg: "#F8F7FC",
        accent,
        colors: baseColors,
      },
    ];

  const treatmentSequence: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
  const iconColorSequence: IconColorMode[] = ["vivid", "recolor", "warm", "cool"];
  const iconColorIntent =
    isVisual &&
    (requestedTarget === "subject" ||
      (requestedTarget === "auto" && isIconColorRepairIntent(brief, gen)));
  const briefColorQuery = `${brief?.title || ""} ${brief?.text || ""} ${gen.note || ""}`;
  const wantedIconHex = iconColorIntent ? requestedColor(briefColorQuery) : undefined;
  const sourceIconHex =
    main?.analyzedLock || main?.analyzedColors?.[2] || baseColors[2] || "#6247EF";
  const sourceHue = hexToHsv(sourceIconHex).h;
  const wantedBaseDeg = wantedIconHex
    ? Math.round((hexToHsv(wantedIconHex).h - sourceHue + 360) % 360)
    : undefined;
  const iconHueSteps =
    wantedBaseDeg !== undefined
      ? [
          wantedBaseDeg,
          (wantedBaseDeg + 346) % 360,
          (wantedBaseDeg + 14) % 360,
          (wantedBaseDeg + 28) % 360,
        ]
      : [75, 155, 225, 300];
  const iconHueLabels =
    wantedBaseDeg !== undefined
      ? [
          { name: "目标色 · 标准", rationale: "按需求将图标本体校准为目标色系，保持白色细节与背景不变" },
          { name: "目标色 · 柔暖", rationale: "在目标色系内微调偏暖色相，保持图标主体与背景独立" },
          { name: "目标色 · 清冷", rationale: "在目标色系内微调偏冷色相，增强清爽层次感" },
          { name: "目标色 · 鲜亮", rationale: "在目标色系内提升饱和明度，突出图标视觉识别度" },
        ]
      : [
          { name: "图标换色 · 玫红暖调", rationale: "仅改变图标本体色相为暖调玫红，背景保持中性不变" },
          { name: "图标换色 · 活力珊瑚", rationale: "仅改变图标本体色相为暖橙珊瑚，保留高光与透明通道" },
          { name: "图标换色 · 翠绿生态", rationale: "仅改变图标本体色相为清新翠绿，背景保持中性不变" },
          { name: "图标换色 · 晴空蔚蓝", rationale: "仅改变图标本体色相为通透蔚蓝，保留原有立体质感" },
        ];

  const sequence =
    gen.exploreDimension === "composition" && gen.divergence === "bold"
      ? [...layoutSequence].reverse()
      : layoutSequence;
  const assigned = planLayouts(sequence, count, aiDirs);
  const candidates = Array.from({ length: count }, (_, i): DirectionItem | null => {
    const ai = aiDirs?.[i];
    const layKey = assigned[i]!;
    const treat: VisualTreatment = styles[i] || treatmentSequence[i % treatmentSequence.length]!;
    const effectiveTarget: VisualTarget =
      requestedTarget !== "auto"
        ? requestedTarget
        : iconColorIntent && !usedImageGen
          ? "subject"
          : usedImageGen
            ? "both"
            : ai?.target || "both";
    const iconColorMode: IconColorMode | undefined =
      isVisual && (effectiveTarget === "subject" || effectiveTarget === "both")
        ? iconColorSequence[i % iconColorSequence.length]!
        : undefined;
    const iconHueRotate: number | undefined =
      iconColorIntent && !usedImageGen ? iconHueSteps[i % iconHueSteps.length] : undefined;
    const th = themeSets[i % themeSets.length]!;
    const aiImg = generatedImages[i];
    const previous = gen.directions?.find((d) => d.label === directionLabel(i));
    if (
      imageErrors[i] &&
      previous?.artwork.mode === resolvedMode &&
      previous.artwork.isAiGeneratedImage
    ) {
      return { ...previous, error: imageErrors[i] };
    }
    if (imageErrors[i]) return null;
    const finalImg = aiImg || img;
    const isColorOnlyExplore = gen.exploreDimension === "palette";
    const motifSequence = !isVisual && !finalImg ? inferSemanticMotifSequence(semanticQuery) : undefined;
    const inferredMotif = motifSequence
      ? isColorOnlyExplore
        ? motifSequence[0]
        : motifSequence[i % motifSequence.length]
      : undefined;
    const localPosterMeta = !isVisual
      ? buildLocalDirectionMeta(
          layKey,
          semanticQuery,
          pal?.name || semanticPalette?.name,
          uniqueMoodTags[0],
          inferredMotif,
          isColorOnlyExplore,
        )
      : undefined;
    const info =
      iconHueRotate !== undefined
        ? iconHueLabels[i % iconHueLabels.length]!
        : iconColorMode && !usedImageGen
          ? ICON_COLOR_INFO[iconColorMode]
          : isVisual
            ? VISUAL_TREATMENT_INFO[treat]
            : localPosterMeta
              ? { name: localPosterMeta.concept, rationale: localPosterMeta.rationale }
              : CONCEPT_INFO[layKey];
    const typographyCycle: ArtworkSpec["typography"][] = ["display", "balanced", "compact"];
    const personalityCycle: FontPersonality[] = ["geometric", "editorial", "mono", "grotesque"];
    const cropCycle: ImageCropStrategy[] = ["cover", "top", "right", "contain"];
    const resolvedTypography =
      gen.typography || (!isVisual && !isColorOnlyExplore ? typographyCycle[i % typographyCycle.length] : undefined);
    const resolvedPersonality = !isVisual && !isColorOnlyExplore
      ? personalityCycle[i % personalityCycle.length]
      : undefined;
    const smartComp = smartCompositions?.[i] ?? null;
    const assetCrop = !isVisual && finalImg && !aiImg ? main?.analyzedCrop : undefined;
    const assetQuietZone = !isVisual && finalImg && !aiImg ? main?.analyzedQuietZone : undefined;
    const resolvedCrop = !isVisual && !isColorOnlyExplore
      ? smartComp?.recommendedCrop ?? assetCrop ?? cropCycle[i % cropCycle.length]
      : undefined;
    const resolvedTextZone = !isVisual && finalImg
      ? smartComp?.quietZone ?? assetQuietZone
      : undefined;
    const rawArtwork: ArtworkSpec = {
      mode: resolvedMode,
      visualTreatment: treat,
      visualTarget: effectiveTarget,
      nativeSize: isVisual ? sizes[i] : undefined,
      quality: reports[i],
      // In poster mode, keep isAiGeneratedImage=false so AI hero photography stays 100% vector-editable!
      isAiGeneratedImage: isVisual ? Boolean(aiImg) : false,
      iconColorMode: aiImg ? undefined : iconColorMode,
      iconTint: !aiImg && iconColorMode ? wantedIconHex || accent : undefined,
      iconHueRotate: aiImg ? undefined : iconHueRotate,
      texture: inferredMotif ? inferSemanticTexture(inferredMotif) : undefined,
      visualMotif: inferredMotif,
      layout: layKey,
      typography: resolvedTypography,
      fontPersonality: resolvedPersonality,
      imageCrop: resolvedCrop,
      textZone: resolvedTextZone,
      ratio: isVisual ? gen.ratio || main?.analyzedRatio || compAsset?.analyzedRatio || "1:1" : ratio,
      bg: isVisual && effectiveTarget === "subject" ? "#161615" : th.bg,
      fg: th.fg,
      accent: th.accent,
      colors: th.colors,
      image: finalImg,
      title: isVisual ? "" : locked?.title || ai?.title || title,
      sub: isVisual ? "" : locked?.sub || ai?.sub || sub,
      badge: isVisual ? "" : locked?.badge || ai?.badge || badgeDefault,
      cta: isVisual ? "" : locked?.cta || ai?.cta || ctaDefault,
      idea: isVisual ? "" : ai?.idea || localPosterMeta?.idea || idea,
      layerColors: {},
    };
    const checkedArtwork = isVisual
      ? pal?.lockColor || pal?.lockedColors?.length
        ? {
            ...rawArtwork,
            accent: pal.lockColor || pal.lockedColors?.[0] || rawArtwork.accent,
            colors: [
              ...new Set([
                ...(pal.lockColor ? [pal.lockColor] : []),
                ...(pal.lockedColors ?? []),
                ...rawArtwork.colors,
              ]),
            ].slice(0, Math.max(5, rawArtwork.colors.length)),
          }
        : rawArtwork
      : applyLockedPaletteToArtwork(rawArtwork, {
          lockColor: pal?.lockColor,
          lockedColors: pal?.lockedColors,
          paletteColors: pal?.colors,
        });
    return {
      error: imageErrors[i],
      locks: {
        ...directionLocks(brief, pal),
        posterThemes: !isVisual && semanticPalette?.priority === "explicit" ? themeSets : undefined,
      },
      id: `exp-${nodeId}-${i}-${Date.now()}`,
      label: directionLabel(i),
      version: (previous?.version ?? (previous ? 1 : 0)) + 1,
      concept:
        ((isVisual || !ai?.layout || ai.layout === layKey) ? ai?.concept : undefined) || info.name,
      rationale:
        ((isVisual || ai?.layout === layKey) ? ai?.rationale : undefined) ||
        (localPosterMeta
          ? localPosterMeta.rationale
          : `${info.rationale}${uniqueMoodTags[0] ? ` · 融入「${uniqueMoodTags[0]}」` : ""}`),
      artwork: checkedArtwork,
    };
  }).filter((d): d is DirectionItem => d !== null);

  const newDirs = assignLayoutVariants(
    gen,
    candidates.map((dir, i) =>
      applyPosterThemes(gen, constrainDirection(gen, dir, candidates[0]!, i, !aiDirs), i)),
  );

  const sourceLabel =
    aiDirs || usedImageGen
      ? `AI 推演 ${newDirs.length} 方向${borrowSummaryParts.length ? ` · ${borrowSummaryParts.slice(0, 2).join(" / ")}` : ""}`
      : borrowSummaryParts.length
        ? `${borrowSummaryParts.slice(0, 2).join(" + ")} · ${count} 方向`
        : `已生成 ${count} 个差异方向`;

  const lastRunMeta: CanvasNode["lastRunMeta"] = aiConfig.enabled
    ? aiDirs || usedImageGen
      ? {
          engine: "ai",
          model: aiConfig.model,
          imageModel: isVisual ? model || undefined : undefined,
          usedImageGen,
          latencyMs,
          error: aiError,
        }
      : {
          engine: "fallback",
          model: aiConfig.model,
          latencyMs,
          error: aiError || "模型未返回有效结果",
        }
    : {
        engine: "local",
        latencyMs,
      };

  return { newDirs, usedImageGen, sourceLabel, lastRunMeta };
}

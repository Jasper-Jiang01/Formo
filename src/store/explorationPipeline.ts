import { workflowInputs, workflowMissingInput } from "@core/workflowPlan.ts";
import { DIRECTION_BATCH_SIZE, MAX_DIRECTIONS } from "../core/subscriptions.ts";
import { sceneDirection } from "../core/sceneDirections.ts";
import {
  assignLayoutVariants,
  applyPosterThemes,
  constrainDirection,
  directionLabel,
  directionLocks,
  withExplorationSettings,
} from "../core/explorationSettings.ts";
import { namedStyles, styleInstruction } from "../core/styleDirections.ts";
import { computeStyleSourceHash } from "../core/styleSourceHash.ts";
import { configForImageReferences, configForTask, multiImageEdit, quote, quoteExploreRun, type CreditBreakdownItem, type EditIntent } from "../core/platform.ts";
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
import { DNA_DIMENSION_ORDER, type DnaDimension, type CanvasEdge, type CanvasNode, type DirectionItem, type StyleDna } from "../core/types.ts";
import {
  collectUpstreamNodes,
  inputConflict,
  isIconColorRepairIntent,
  sourceImage,
} from "./graphHelpers.ts";
import { CONCEPT_INFO, ICON_COLOR_INFO, LAYOUT_MAP, VISUAL_TREATMENT_INFO } from "./initialGraph.ts";
import { hasDefaultDimensions, referencePlan, type ReferencePhoto } from "../core/references.ts";
import { planLayouts } from "../core/directions.ts";
import { applyLockedPaletteToArtwork } from "../core/artworkQuality.ts";
import { buildDnaDimensionDirective, buildLocalDecomposition, dnaFontPersonality, dnaInputError } from "../core/designDeconstruct.ts";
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
import { compileDesignIR, inputPalette } from "../core/designIr.ts";
import { buildModel3dRenderDirective } from "../core/model3d.ts";
import { buildSwatchReference, SWATCH_SCOPE } from "../core/paletteSwatch.ts";
import {
  buildBreedSlotDirective,
  buildInterpolatedTheme,
  collectBreedParents,
  computeBreedSpectrumRatios,
  divergenceToMutationRate,
  effectiveDimensionRatioB,
  formatBreedRatio,
  type BreedParent,
} from "../core/breedEngine.ts";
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
  references?: CanvasNode[];
  colorRef?: { image?: string; analyzedPaletteName?: string; analyzedColors?: string[] };
  moodTags: string[];
  styleDna?: StyleDna;
  multiImageSupported: boolean;
  isModel3dSource?: boolean;
  mainAssetNode?: CanvasNode;
}) {
  const { img, instruction, scope, gen, pal, style, colorRef, mainAssetNode } = input;
  const ir = compileDesignIR(
    [...(pal ? [pal] : []), ...(input.references ?? (style ? [style] : [])), ...(mainAssetNode ? [mainAssetNode] : [])],
    {
      isVisual: true,
      brief: input.brief,
      styleDnaSummary: formatStyleDna(input.styleDna),
      geneBindings: gen.geneBindings,
    },
  );
  // The quote already includes any generated palette card. Never attach a new image after consent.
  const styleRefs = img && input.multiImageSupported ? input.photos.filter((p) => p.image !== img) : [];
  const baseStyleRefs = styleRefs.filter((p) => p.scope !== SWATCH_SCOPE);
  // Source analysis describes the original. Only a separate palette or a reference
  // should turn an ordinary subject edit into a recoloring request.
  const palette = ir.palette?.explicitOverride || input.isModel3dSource ? ir.palette : undefined;
  const borrowedColor = colorRef?.image === img ? undefined : colorRef;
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
      paletteName: palette?.name || borrowedColor?.analyzedPaletteName,
      paletteColors: palette?.colors ?? borrowedColor?.analyzedColors,
      paletteAccent: palette?.accent,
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
      styleImages: baseStyleRefs.map((r) => r.image),
      targetPalette: ir.palette?.explicitOverride ? ir.palette.colors : undefined,
    },
  };
}

// Keep staging, style isolation and identity locks identical on single-slot retries.
export function explorationImagePrompt(
  inputs: ExploreInputs,
  gen: CanvasNode,
  job: ReturnType<typeof styleTransferJob>,
  slot: number,
  treatment: VisualTreatment | undefined,
  version: number,
) {
  const { instruction, scope, img, breed, isModel3dSource } = inputs;
  const scene = sceneDirection(inputs, gen, slot);
  const breedDirective = breed && buildBreedSlotDirective({
    parentA: breed.parentA,
    parentB: breed.parentB,
    slotRatioB: breed.ratios[slot] ?? 0.5,
    weights: gen.breedConfig?.weights,
    divergence: gen.divergence,
  });
  const name = inputs.styleDirections?.[slot];
  const request = name && !scene
    ? styleInstruction(instruction, inputs.styleDirections!, slot, version)
    : scene
    ? [instruction, version > 1 ? "New take " + version + ". Vary the backdrop details within this staging." : ""].filter(Boolean).join("\n")
    : visualRequest(instruction, slot, treatment, version, {
        dnaDimensions: inputs.dnaDimensions,
        dimension: gen.exploreDimension,
        divergence: gen.divergence,
        scope,
        paletteLocked: Boolean(job.designIr.palette?.explicitOverride),
        isModel3dSource,
        breedDirective,
      });
  return imageInstruction(request, scope, !!img, slot, {
    ...job.styleContext,
    ...(name && {
      styleRefCount: job.styleRefs.filter(p => p.styleIndex == null || p.styleIndex === slot).length,
      styleRefScopes: job.styleRefs.filter(p => p.styleIndex == null || p.styleIndex === slot).map(p => p.scope),
    }),
    dnaDimensions: inputs.dnaDimensions,
    scenePrompt: scene?.prompt,
  });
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
  extras?: { posterHero?: boolean; style?: CanvasNode; reserveSwatch?: boolean },
) {
  const task = visual ? (extend ? "extend" : img ? "edit" : "generate") : refs.length ? "vision" : "plan";
  const references = refs.filter((ref) => ref.image !== img);
  const capacity = extras?.reserveSwatch ? 2 : 3;
  if (task === "edit" && references.length > capacity) {
    references.sort((a, b) => Number(b.scope.startsWith("情绪板")) - Number(a.scope.startsWith("情绪板")));
  }
  base = configForTask(base, task);
  if (task === "edit" && references.length) base = configForImageReferences(base);
  // Bound attachments before confirmation. Keep the subject even when wired last.
  const planningPhotos = refs.length > 11
    ? [...refs].sort((a, b) => Number(b.required) - Number(a.required)).slice(0, 11)
    : refs;
  const p = base.platform;
  if (!p || !base.enabled) {
    const photos = !base.enabled ? refs : !visual ? planningPhotos
      : img ? [{ image: img, scope: "主图", required: true },
          ...(task === "edit" && supportsMultiImageModel(base.baseUrl, base.imageModel) ? references.slice(0, capacity) : [])]
      : [];
    const skipped = refs.filter((r) => !photos.some((sent) => sent.image === r.image)).length;
    return { cfg: base, photos, label: "", directImage: false, breakdown: [] as CreditBreakdownItem[],
      imageNotice: skipped ? `当前模型不会发送其中 ${skipped} 张参考图。` : undefined };
  }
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
  // Only a full exploration runs these stages. Matrix, mix and single-slot retries skip them.
  const include = (task: "generate" | "vision", quantity: number, label: string) => {
    const extra = quote(configForTask(base, task).platform!, task, quantity);
    quoted.cost += extra.cost;
    quoted.label += " + " + extra.label;
    quoted.breakdown.push({
      task, label, model: extra.offer.model, provider: extra.offer.provider,
      backup: extra.offer.backup, unitPrice: extra.offer.units, quantity, unitLabel: task === "vision" ? "次" : "张",
      maxCost: extra.cost,
    });
  };
  if (visual) {
    const { offer, breakdown } = quoted;
    const canMultiImage = task === "edit" && Boolean(multiImageEdit(offer));
    const styleRefs = canMultiImage
      ? references.slice(0, capacity).map((r) => ({ ...r, required: false }))
      : [];
    const photos = img ? [{ image: img, scope: "主图", required: true }, ...styleRefs] : [];
    const imageNotice = !references.length ? undefined
      : !img ? "未指定主图，本次仅按文字和提取的特征生成，不发送参考图。"
      : !canMultiImage ? "当前模型仅接收主图，风格参考图不会发送。"
      : references.length > styleRefs.length ? (extras?.reserveSwatch
        ? `为目标色卡保留一张，未发送第 ${capacity + 1} 张及之后的参考图（共 ${references.length - capacity} 张）。`
        : `最多发送 3 张风格参考图，另有 ${references.length - styleRefs.length} 张未选用。`)
      : undefined;
    if (extras?.style && styleRefs.length && configForTask(base, "vision").platform?.routes.vision &&
        extras.style.styleDna?.sourceHash !== computeStyleSourceHash(styleRefs.map((r) => r.image))) {
      include("vision", 1, "参考图风格提取");
    }
    return {
      cost: quoted.cost,
      breakdown,
      cfg: { ...base, model: offer.model },
      photos,
      imageNotice,
      label: quoted.label,
      directImage: true,
    };
  }
  if (extras?.posterHero && !img && configForTask(base, "generate").platform?.routes.generate)
    include("generate", count, "海报主视觉");
  const { offer, label, cost, breakdown } = quoted;
  const planTask = quoted.task === "vision" ? ("vision" as const) : ("plan" as const);
  return {
    cost,
    breakdown,
    cfg: { ...base, model: offer.model, platform: { ...p, planTask } },
    photos: planTask === "vision" ? planningPhotos : [],
    imageNotice: planTask === "vision" && refs.length > planningPhotos.length
      ? `本次规划最多发送 11 张图片，另有 ${refs.length - planningPhotos.length} 张未选用。` : undefined,
    label,
    directImage: false,
  };
}

/** Prepare optional derived images only for a real run, never while rendering a price preview. */
export function exploreRequest(base: AiConfig, inputs: ExploreInputs, gen: CanvasNode, retry = false) {
  const { isVisual, img, photos, swatchPalette } = inputs;
  const plan = directionPlan(gen, base);
  if (!retry && inputs.count > plan.limit) throw new Error(plan.error ?? "请调整探索方向数量");
  const run = canvasRequest(base, photos, isVisual, img, gen.frameMode === "extend",
    retry ? 1 : inputs.count, {
      reserveSwatch: Boolean(swatchPalette),
      ...(!retry && { posterHero: !isVisual && !img, style: inputs.styleCache }),
    });
  if (!isVisual || !img || gen.frameMode === "extend" || run.photos.length >= 4) return run;
  const multi = run.cfg.platform ? multiImageEdit(run.cfg.platform.routes.edit)
    : supportsMultiImageModel(run.cfg.baseUrl, run.cfg.imageModel);
  if (!multi || !swatchPalette) return run;
  const card = buildSwatchReference(swatchPalette.colors, swatchPalette.accent);
  return card ? { ...run, photos: [...run.photos, { ...card, required: true }] } : run;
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
              ? "平台文生图服务暂不可用，请稍后重试"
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
        "平台图片编辑服务暂不可用，无法进行页面改版，请稍后重试",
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
  styleDirections?: string[];
  upstream: CanvasNode[];
  brief?: CanvasNode;
  pal?: CanvasNode;
  lay?: CanvasNode;
  style?: CanvasNode;
  references: CanvasNode[];
  /** Cache a composite analysis on this exploration, never on an independent input. */
  styleCache?: CanvasNode;
  swatchPalette?: { colors: string[]; accent?: string };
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
  dnaInstruction?: string;
  visualDnaInstruction?: string;
  dnaDimensions?: DnaDimension[];
  dnaFont?: FontPersonality;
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
  breed?: {
    parentA: BreedParent;
    parentB: BreedParent;
    ratios: number[];
  };
}

/** Shared by the card and every launch path. Keep saved counts intact across tier changes. */
export function directionPlan(gen: CanvasNode, config?: AiConfig) {
  const count = Math.max(1, Math.min(MAX_DIRECTIONS,
    Math.round(gen.directionCount || gen.directions?.length || 3)));
  const limit = config?.enabled
    ? Math.min(DIRECTION_BATCH_SIZE, config.platform?.tier?.maxDirections ?? MAX_DIRECTIONS)
    : MAX_DIRECTIONS;
  return { count, limit, error: count > limit ? `当前最多 ${limit} 个方向，请调整数量后再探索` : undefined };
}

export function collectExploreInputs(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  gen: CanvasNode,
  fileReads: { has(id: number): boolean },
): { ok: true; data: ExploreInputs } | { ok: false; error: string } {
  let upstream = collectUpstreamNodes(nodes, edges, gen.id);
  const pending = workflowMissingInput(nodes, edges, gen.id);
  if (pending) return { ok: false, error: pending };
  // Empty optional uploads cannot force an edit. A style-specific photo must not
  // influence the shared palette, semantic hints or composite DNA of other outputs.
  const connected = workflowInputs(nodes, edges, gen.id).filter(e => e.to === gen.id);
  const scopedPhotos: ReferencePhoto[] = [];
  const styleDirections = gen.styleDirections && gen.exploreDimension === "style" && gen.mode !== "poster"
    ? namedStyles(upstream.find(n => n.kind === "brief")?.text ?? "", gen.styleDirections) : undefined;
  if (connected.length) upstream = upstream.filter(n => {
    const edge = connected.find(e => e.from === n.id);
    if (edge?.optionalInput && !n.image) return false;
    if (edge?.imageRole !== "reference" || edge.styleIndex == null || !n.image) return true;
    const index = edge.styleIndex;
    const name = styleDirections?.[index];
    if (name && index < directionPlan(gen).count)
      scopedPhotos.push({image:n.image, required:false, styleIndex:index, scope:directionLabel(index) + " · " + name + "风格参考"});
    return false;
  });
  const breedPair = gen.exploreDimension === "breed"
    ? collectBreedParents(upstream, gen.breedConfig, gen.upstreamDirectionLabel) : undefined;
  if (breedPair) {
    const { parentA, parentB } = breedPair;
    if (!parentA || !parentB) return { ok: false, error: "双源融合需要两份不同的可用图片或作品" };
    const ids = [parentA.nodeId, parentB.nodeId];
    // Apply selection before computing the brief, palette, main image and outbound media.
    const pair = ids.flatMap((id) => upstream.filter((n) => n.id === id));
    upstream = [...pair, ...upstream.filter((n) =>
      !ids.includes(n.id) && (n.kind === "brief" || n.kind === "palette" || n.kind === "layout" ||
        n.kind === "dna" || n.dnaActiveDims?.length || (n.groupId && ids.includes(n.groupId))))];
  }
  // Old drops used the default borrow dimensions even for a standalone main image.
  // Infer the role only for this connection, never for a board member or a scoped wire.
  const directIds = new Set(edges.filter((e) => e.to === gen.id && !e.dimension).map((e) => e.from));
  const boards = upstream.filter((n) => n.kind === "style");
  const rawBrief = upstream.find((n) => n.kind === "brief");
  if (boards.length && !rawBrief && gen.exploreDimension !== "breed") {
    const direct = upstream.filter((n) => n.kind === "asset" && n.image && directIds.has(n.id));
    const asset = direct.length === 1 ? direct[0] : undefined;
    if (asset && asset.role === "只作参考" && !asset.referenceOnly && hasDefaultDimensions(asset) &&
        (boards.some((board) => board.images?.some((image) => image !== asset.image)) ||
          upstream.some((n) => n.kind === "asset" && !directIds.has(n.id) && n.image && n.image !== asset.image)) &&
        !upstream.some((n) => ["edit", "generate", "model3d", "mix"].includes(n.kind)) &&
        !edges.some((edge) => edge.to === gen.id && edge.from === asset.id && edge.dimension)) {
      upstream = upstream.map((n) => n === asset ? { ...n, role: "作为主图" } : n);
    }
  }
  const conflict = inputConflict(
    upstream,
    gen.upstreamDirectionLabel,
    gen.exploreDimension === "breed",
  );
  if (conflict) return { ok: false, error: conflict };

  if (rawBrief && fileReads.has(rawBrief.id)) return { ok: false, error: "文档读取中，请稍后再试" };
  const briefPacket = compileBriefPacket(rawBrief, gen, upstream);
  const brief = briefPacket.brief;
  const dnaError = dnaInputError(upstream, edges, gen.id, briefPacket.isVisual);
  if (dnaError) return { ok: false, error: dnaError };
  const pal = inputPalette(upstream);
  const dnaNodes = upstream.filter((n) => n.kind === "dna");
  const compositionCard = dnaNodes.find((n) => n.analyzedLayouts?.length);
  const lay = upstream.find((n) => n.kind === "layout");
  const style = boards.length === 1 ? boards[0] : undefined;
  const boardTags = boards.flatMap((board) => board.tags ?? []);

  const { color: colorAsset, composition: compAsset, moods, photos, refs: planRefs } =
    referencePlan(upstream, gen.upstreamDirectionLabel);
  const dnaMoods = dnaNodes.flatMap((d) => d.tags || d.analyzedMoodTags || d.decomposition?.texture.moodTags || []);
  const semanticQuery = [
    brief?.title,
    brief?.text,
    gen.note,
    gen.avoid && "避免：" + gen.avoid,
    ...boardTags,
    ...dnaMoods,
    ...moods,
  ]
    .filter(Boolean)
    .join("\n");
  const inferredSemantic = inferSemanticPalette(semanticQuery);
  const hasLockedPalette = Boolean(pal?.colors?.length);
  const hasRefColor = Boolean(colorAsset?.analyzedColors?.length);
  // Priority: 1. Locked palette / DNA node > 2. Explicit user color/style constraint > 3. Reference image color > 4. Genre default > 5. Fallback
  const useExplicitSemantic = !hasLockedPalette && inferredSemantic.priority === "explicit";
  const semanticPalette =
    hasLockedPalette || (hasRefColor && !useExplicitSemantic) ? undefined : inferredSemantic;
  const baseColors = pal?.colors?.length
    ? pal.colors
    : useExplicitSemantic
      ? inferredSemantic.colors
      : colorAsset?.analyzedColors?.length
        ? colorAsset.analyzedColors
        : inferredSemantic.colors;
  const accent =
    pal?.lockColor || (pal?.colors?.length ? pal.colors[2] || pal.colors[0] : undefined) ||
    (useExplicitSemantic ? inferredSemantic.accent : undefined) ||
    colorAsset?.analyzedLock ||
    semanticPalette?.accent ||
    baseColors[2] ||
    "#8B74FF";
  const ratio = gen.ratio || lay?.ratio || compAsset?.analyzedRatio || "3:4";
  const suggestedLayouts = compositionCard?.analyzedLayouts ?? compAsset?.analyzedLayouts;
  const hasLockedOrAnalyzedLayouts = Boolean(
    gen.layouts?.length || lay?.layouts?.length || suggestedLayouts?.length,
  );
  const layoutSequence = hasLockedOrAnalyzedLayouts
    ? allowedLayouts(gen, lay, suggestedLayouts)
    : inferSemanticLayoutOrder(semanticQuery);

  if (
    !gen.note?.trim() &&
    !brief?.text?.trim() &&
    !brief?.title?.trim() &&
    !Object.values(brief?.lockedFacts ?? {}).some((value) => value?.trim()) &&
    !upstream.some((src) => src.kind === "dna" && src.dnaActiveDims?.some((dim) => dim !== "typography" || !briefPacket.isVisual)) &&
    !hasUpstreamContent(upstream)
  ) {
    return { ok: false, error: "请先输入探索要求或连接有效素材" };
  }

  const model3dNode = upstream.find((n) => n.kind === "model3d" && n.image);
  const resolvedMode = briefPacket.mode;
  const isVisual = resolvedMode === "visual";
  const { main, scope, requiresSource } = briefPacket;
  const directives: { dim: DnaDimension; text: string }[] = [];
  let dnaFont: FontPersonality | undefined;
  const addDirective = (decomp: NonNullable<CanvasNode["decomposition"]>, dim: DnaDimension, sourceLabel?: string) => {
    const text = buildDnaDimensionDirective(decomp, dim, { isVisual, sourceLabel });
    if (!text) return;
    directives.push({ dim, text });
    if (dim === "typography") dnaFont = dnaFontPersonality(decomp);
  };
  for (const card of dnaNodes) {
    if (!directIds.has(card.id) || !card.decomposition) continue;
    for (const dim of card.dnaActiveDims ?? DNA_DIMENSION_ORDER) {
      if (dim === "palette" && pal && pal.id !== card.id) continue;
      if (edges.some((edge) => edge.to === gen.id && edge.dimension === dim &&
          upstream.some((n) => n.id === edge.from))) continue;
      addDirective(card.decomposition, dim);
    }
  }
  for (const edge of edges) {
    if (edge.to !== gen.id || !edge.dimension) continue;
    // The original trait is needed only for this explicit wire, after membership and pause filtering.
    if (!upstream.some((n) => n.id === edge.from)) continue;
    const src = dnaNodes.find((n) => n.id === edge.from) ??
      nodes.find((n) => n.id === edge.from && ["asset", "style"].includes(n.kind));
    if (!src) continue;
    if (edge.dimension === "palette" && pal && pal.id !== src.id) continue;
    if (src.kind === "dna" && (!src.decomposition || (src.dnaActiveDims && !src.dnaActiveDims.includes(edge.dimension)))) continue;
    const decomp = src.decomposition ?? buildLocalDecomposition(src);
    // A card name can be auto-derived from the palette, even on a non-color port.
    addDirective(decomp, edge.dimension, src.kind === "dna" ? undefined : src.name?.replace(/\.[^.]+$/, ""));
  }
  const typedDnaDirectives = directives.map((d) => d.text);
  const baseInstruction = briefPacket.visualInstruction;
  const instruction = [
    model3dNode ? buildModel3dRenderDirective(model3dNode.model3d) : "",
    ...typedDnaDirectives,
    baseInstruction,
  ]
    .filter(Boolean)
    .join("\n");
  const { count } = directionPlan(gen);
  const breed =
    breedPair?.ready && breedPair.parentA && breedPair.parentB
      ? {
          parentA: breedPair.parentA,
          parentB: breedPair.parentB,
          ratios: computeBreedSpectrumRatios(count),
        }
      : undefined;
  const img = isVisual
    ? (main?.image ?? main?.artwork?.image ?? model3dNode?.image)
    : sourceImage(upstream, gen.upstreamDirectionLabel);
  // Fallback: when a user wires a single `主图` (asset) node directly into Explore with no brief text
  // (e.g. legacy saved node with role="只作参考" and no borrow-only dimensions), treat it as the primary
  // image instead of silently dropping it into 0-image text-to-image generation.
  const directAssetFallback =
    isVisual && !img && !requiresSource && !briefPacket.rawDirective && !breed
      ? (() => {
          const candidates = upstream.filter(
            (n) =>
              n.kind === "asset" &&
              n.image &&
              !n.disabled &&
              n.role !== "Logo" &&
              !n.referenceOnly &&
              directIds.has(n.id) &&
              !(n.role === "只作参考" && n.dimensions?.length),
          );
          return candidates.length === 1 ? candidates[0] : undefined;
        })()
      : undefined;
  const effectiveMain = main ?? directAssetFallback;
  const effectiveImg =
    img ??
    directAssetFallback?.image ??
    (breed && isVisual
      ? photos[0]?.image
      : undefined);
  if (scopedPhotos.length && !effectiveImg)
    return {ok:false, error:"已添加分方向参考图，请先上传共享主图，或移除参考图后按文字探索"};
  const effectiveRequiresSource = breed || directAssetFallback ? Boolean(effectiveImg) : requiresSource;
  if (isVisual && effectiveRequiresSource && !effectiveImg) {
    return {
      ok: false,
      error: "这项操作需要主图。请连接一张图片，并将用途设为「作为主图」或「已有原稿」。",
    };
  }
  const effectiveInstruction = directAssetFallback
    ? [...typedDnaDirectives, withExplorationSettings("保持原图主体，探索无字画面", gen)].join("\n")
    : instruction.trim() ||
      (breed
        ? `双源视觉繁衍：按设计控制权重融合「${breed.parentA.label}」与「${breed.parentB.label}」的视觉基因，生成无字视觉方案`
        : instruction);
  const effectivePhotos = photos.filter((photo) => {
    if (!pal?.colors?.length || photo.required || photo.image === img) return true;
    const dims = planRefs.find((ref) => ref.image === photo.image)?.dimensions;
    return !dims?.length || dims.some((d) => d !== "palette" && d !== "composition");
  });
  // Reuse the scoped reference plan. Never add back a local-only colour reference.

  // An image switched to reference on this wire can contribute alongside a single board.
  const composite = boards.length > 1 || (style && effectivePhotos.some(
    (p) => p.image !== effectiveImg && !style.images?.includes(p.image),
  ));
  const styleCache = scopedPhotos.length ? undefined : composite ? gen : style;
  const palette = isVisual && effectiveImg && gen.frameMode !== "extend" && (pal || gen.geneBindings)
    ? compileDesignIR([...(pal ? [pal] : []), ...boards, ...(main ? [main] : [])],
        { isVisual: true, brief, geneBindings: gen.geneBindings }).palette
    : undefined;
  const locked = briefPacket.lockedFacts;
  const fallbackNameFromUpstream = gen.note?.slice(0, 12);
  const { title, sub, badge: badgeDefault, cta: ctaDefault, idea } = briefPacket.posterCopy;
  const uniqueMoodTags = [...new Set([...boardTags, ...dnaMoods, ...moods])].slice(0, 6);

  const borrowSummaryParts: string[] = [];
  if (breed) borrowSummaryParts.push(`繁衍:${breed.parentA.label}×${breed.parentB.label}`);
  if (model3dNode) borrowSummaryParts.push(`3D:${model3dNode.model3d?.fileName || model3dNode.name || "白模视角"}`);
  if (pal) borrowSummaryParts.push(`配色:${pal.name || "自定"}`);
  else if (colorAsset) borrowSummaryParts.push(`借色:${colorAsset.name || "参考图"}`);
  if (compAsset) borrowSummaryParts.push(`借构图:${compAsset.name || "参考图"}`);
  if (boards.length > 1) borrowSummaryParts.push(`参考:${boards.length} 个来源`);
  else if (style) borrowSummaryParts.push(`参考:${style.name || "风格"}`);

  return {
    ok: true,
    data: {
      upstream,
      brief,
      pal,
      lay,
      style,
      references: boards,
      styleCache,
      swatchPalette: palette?.explicitOverride ? palette : undefined,
      colorAsset,
      compAsset,
      planRefs,
      styleDirections,
      photos: [...scopedPhotos, ...effectivePhotos.map((photo) => {
        if (photo.image === effectiveImg) return photo;
        const board = boards.some((n) => n.images?.includes(photo.image));
        const member = upstream.some((n) => n.kind === "asset" && n.image === photo.image &&
          !directIds.has(n.id));
        return board || member
          ? { ...photo, scope: photo.scope.replace("只作参考", "情绪板") }
          : photo;
      })],
      baseColors,
      accent,
      semanticPalette,
      semanticQuery,
      ratio,
      layoutSequence,
      resolvedMode,
      isVisual,
      briefPacket,
      main: effectiveMain,
      scope,
      instruction: effectiveInstruction,
      dnaInstruction: typedDnaDirectives.join("\n"),
      visualDnaInstruction: directives.filter((d) => d.dim !== "typography").map((d) => d.text).join("\n"),
      dnaDimensions: directives.map((d) => d.dim),
      dnaFont,
      requiresSource: effectiveRequiresSource,
      isModel3dSource: Boolean(model3dNode),
      img: effectiveImg,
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
      breed,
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
        note: inputs.isVisual ? "禁止新增文字" : withExplorationSettings([gen.note, inputs.dnaInstruction].filter(Boolean).join("\n"), gen),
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
  onWarning?: (message: string) => void;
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
  const { count, img, instruction, scope, brief, pal, style, uniqueMoodTags, requiresSource } =
    inputs;

  setRunStatus(`正在绘制 ${count} 张视觉探索稿…`);
  const styleRefs = approvedPhotos.filter((p) => p.image !== img && p.scope !== SWATCH_SCOPE);
  const cache = inputs.styleCache;
  let activeStyleDna = styleRefs.length ? cache?.styleDna : undefined;
  if (cache && styleRefs.length > 0) {
    const hash = client.computeStyleSourceHash(styleRefs.map((r) => r.image));
    if (activeStyleDna?.sourceHash !== hash) {
      activeStyleDna = undefined;
      const vision = configForTask(aiConfig, "vision");
      const canExtractDna = vision.enabled &&
        Boolean(vision.platform ? vision.platform.routes.vision : vision.apiKey);
      if (canExtractDna && (!directImage || !client.supportsMultiImageInput(aiConfig) || styleRefs.length > 0)) {
        setRunStatus("正在提炼参考图风格 DNA（首次提炼后将自动缓存）…");
        const dnaRes = await client.extractStyleDnaWithVlm(
          styleRefs.map((r) => r.image),
          vision,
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
          onStyleDnaUpdate(cache.id, nextDna);
        } else if (dnaRes.error) {
          params.onWarning?.("风格提取失败，已沿用参考图生成：" + dnaRes.error);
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
    references: inputs.references,
    colorRef: inputs.colorAsset,
    moodTags: uniqueMoodTags,
    styleDna: activeStyleDna,
    multiImageSupported: client.supportsMultiImageInput(aiConfig),
    isModel3dSource: inputs.isModel3dSource,
    mainAssetNode: inputs.main,
  });

  const imgResults = await client.generateImages(
    Array.from({ length: count }, (_, i) => {
      const version = (gen.directions?.find((d) => d.label === directionLabel(i))?.version ?? 0) + 1;
      return explorationImagePrompt(inputs, gen, job, i, styles[i], version);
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
    const breedSlotRatio = inputs.breed ? (inputs.breed.ratios[i] ?? 0.5) : undefined;
    const breedPaletteRatio =
      breedSlotRatio !== undefined
        ? effectiveDimensionRatioB(breedSlotRatio, gen.breedConfig?.weights, "palette")
        : undefined;
    const breedCompRatio =
      breedSlotRatio !== undefined
        ? effectiveDimensionRatioB(breedSlotRatio, gen.breedConfig?.weights, "composition")
        : undefined;
    const breedTheme =
      inputs.breed && breedPaletteRatio !== undefined
        ? buildInterpolatedTheme(inputs.breed.parentA, inputs.breed.parentB, breedPaletteRatio)
        : undefined;
    const th = breedTheme ?? themeSets[i % themeSets.length]!;
    const effectiveLayKey =
      inputs.breed && breedCompRatio !== undefined
        ? (breedCompRatio < 0.5 ? inputs.breed.parentA.layout : inputs.breed.parentB.layout) ?? layKey
        : layKey;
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
    const finalImg =
      aiImg ||
      (inputs.breed && breedSlotRatio !== undefined
        ? (breedSlotRatio <= 0.5 ? inputs.breed.parentA.image : inputs.breed.parentB.image) ?? img
        : img);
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
      gen.typography ||
      (inputs.breed && breedCompRatio !== undefined
        ? (breedCompRatio < 0.5 ? inputs.breed.parentA.typography : inputs.breed.parentB.typography) ??
          (!isVisual ? typographyCycle[i % typographyCycle.length] : undefined)
        : !isVisual && !isColorOnlyExplore
          ? typographyCycle[i % typographyCycle.length]
          : undefined);
    const resolvedPersonality = isVisual ? undefined : inputs.dnaFont ??
      (isColorOnlyExplore ? undefined : personalityCycle[i % personalityCycle.length]);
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
      layout: effectiveLayKey,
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
    const scene = usedImageGen ? sceneDirection(inputs, gen, i) : undefined;
    const breedMeta =
      inputs.breed && breedSlotRatio !== undefined
        ? {
            concept: `繁衍 · ${formatBreedRatio(breedSlotRatio)}`,
            rationale: `继承权重 ${formatBreedRatio(breedSlotRatio)}（${inputs.breed.parentA.label} ↔ ${inputs.breed.parentB.label}）· 配色 OKLab 插值，构图与风格按权重切换（突变率 ${divergenceToMutationRate(gen.divergence).percent}%）`,
          }
        : undefined;
    return {
      error: imageErrors[i],
      locks: {
        ...directionLocks(brief, pal),
        posterThemes: !isVisual && !inputs.breed && semanticPalette?.priority === "explicit" ? themeSets : undefined,
      },
      id: `exp-${nodeId}-${i}-${Date.now()}`,
      label: directionLabel(i),
      version: (previous?.version ?? (previous ? 1 : 0)) + 1,
      concept:
        breedMeta?.concept || scene?.name ||
        ((isVisual || !ai?.layout || ai.layout === effectiveLayKey) ? ai?.concept : undefined) ||
        (isVisual && usedImageGen ? "" : info.name),
      rationale:
        breedMeta?.rationale || scene?.rationale ||
        ((isVisual || ai?.layout === effectiveLayKey) ? ai?.rationale : undefined) ||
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
          ...(imageErrors.length && { missingSlots: imageErrors.flatMap((err,i) =>
            err && !newDirs.some(d => d.label === directionLabel(i)) ? [i] : []) }),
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

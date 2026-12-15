import type { ActionContext, CanvasState } from "./canvasState.ts";
import {
  branchVariants,
  assignLayoutVariants,
  constrainDirection,
  directionLocks,
  withExplorationSettings,
} from "@core/explorationSettings.ts";
import { quote } from "@core/platform.ts";
import { supportsMultiImageModel } from "@core/ai/providerAdapters.ts";
import { imageRoute, type AiConfig } from "@core/aiConfig.ts";
import { loadedModelClient, loadModelClient } from "./loadModelClient.ts";
import {
  type ArtworkSpec,
  type IconColorMode,
  type VisualTarget,
  type VisualTreatment,
} from "@core/posterSvg.ts";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import {
  collectUpstreamNodes,
  inputConflict,
  inferExploreMode,
  isIconColorRepairIntent,
  sourceImage,
} from "./graphHelpers.ts";
import { CONCEPT_INFO, ICON_COLOR_INFO, LAYOUT_MAP, VISUAL_TREATMENT_INFO } from "./initialGraph.ts";
import { referencePlan, type ReferencePhoto } from "@core/references.ts";
import { planLayouts } from "@core/directions.ts";
import { visualPlan, visualRequest, treatments, imageInstruction, isPageRedesignRequest, requestedColor } from "@core/imageTask.ts";
import { hexToHsv } from "@core/paletteTools.ts";
import { recordVersion } from "@core/versions.ts";
import { explorationBrief, briefSummary, extractBriefFacts } from "@core/briefFacts.ts";
import type { QualityReport } from "@core/imageQuality.ts";

// User constraints limit the set. Image analysis only ranks the available layouts.
function allowedLayouts(gen: CanvasNode, layout?: CanvasNode, suggested?: string[]) {
  const locked = gen.layouts?.length ? gen.layouts : layout?.layouts;
  const keys = (locked?.length ? locked : (suggested ?? []))
    .map((name) => LAYOUT_MAP[name])
    .filter((key): key is ArtworkSpec["layout"] => !!key);
  if (!locked?.length || !keys.length) keys.push(...Object.values(LAYOUT_MAP));
  return [...new Set(keys)];
}

// Freeze the task, model and upper bound before asking for consent.
// Managed visual runs send just the source, without a separate text planning call.
function canvasRequest(
  base: AiConfig,
  refs: ReferencePhoto[],
  visual: boolean,
  img?: string,
  extend = false,
  count = 1,
) {
  const p = base.platform;
  if (!p || !base.enabled) return { cfg: base, photos: refs, label: "", directImage: false };
  if (visual) {
    const { offer, label, cost } = quote(p, extend ? "extend" : img ? "edit" : "generate", count);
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
    const photos = img
      ? [{ image: img, scope: "编辑主图", required: true }, ...styleRefs]
      : [];
    return {
      cost,
      cfg: { ...base, model: offer.model },
      photos,
      label: label + " · " + count + " 张",
      directImage: true,
    };
  }
  if (!p.routes.vision && !p.routes.plan)
    return { cfg: { ...base, enabled: false }, photos: [], label: "", directImage: false };
  const planTask =
    p.routes.vision && (refs.length || !p.routes.plan) ? ("vision" as const) : ("plan" as const);
  const { offer, label, cost } = quote(p, planTask);
  return {
    cost,
    cfg: { ...base, model: offer.model, platform: { ...p, planTask } },
    photos: planTask === "vision" ? refs : [],
    label,
    directImage: false,
  };
}

type Actions = Pick<CanvasState,
  | "updateGenerateConstraint"
  | "cancelExplore"
  | "retryDirectionSlot"
  | "runExplore"
>;

export function createExplorationActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, begin, cancel,
    jobs, fileReads, approve,
  } = context;
  const refreshBranch = (gen: CanvasNode, automatic: boolean, retry?: number) => {
    cancel(gen.id);
    const directions = branchVariants(gen, retry);
    set((s) => ({
      ...(automatic ? {} : pushHistory()),
      nodes: s.nodes.map((n) => n.id !== gen.id ? n : recordVersion(n, {
        ...n, directions, status: "ready", stale: false, lastRunMeta: { engine: "local" },
        keepIdx: Math.min(n.keepIdx ?? 0, directions.length - 1),
        borrowIdx: Math.min(n.borrowIdx ?? 0, directions.length - 1),
      }, retry === undefined ? "本机分支" : "换版 " + directions[retry]?.label, automatic)),
    }));
    if (!automatic) notify("已在本机基于固定版本更新分支");
  };

  const failRun = (id: number, reason: string) => {
    jobs.delete(id);
    const gen = get().nodes.find((n) => n.id === id);
    const model = get().aiConfig.model;
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              status: "error",
              runMessage: undefined,
              lastRunMeta: { engine: "fallback", model, error: reason },
            }
          : n,
      ),
    }));
    notify(reason + (gen?.directions?.length ? "，已保留上次结果" : "，未生成新稿"));
  };

  return {
    updateGenerateConstraint: (nodeId, patch) => {
      get().updateNode(nodeId, patch.mode ? { ...patch, imageTask: patch.mode } : patch);
    },

    cancelExplore: (nodeId) => {
      cancel(nodeId);
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                status: n.directions?.length ? "ready" : "idle",
                runMessage: undefined,
              }
            : n,
        ),
      }));
      notify("已停止当前探索");
    },
    retryDirectionSlot: async (genNodeId, dirIdx) => {
      const { nodes, edges, aiConfig: base } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      const curDir = gen?.directions?.[dirIdx];
      if (!gen || !curDir || gen.status === "running") return;
      if (gen.disabled) return notify("请先启用该探索节点");
      if (curDir.artwork.mode !== "visual" && gen.mode === "visual")
        return notify("旧稿与当前模式不同，请先按新输入重跑");
      if (gen.stale) return notify("输入已变化，请先按新输入重跑");
      if (gen.branchBase) return refreshBranch(gen, false, dirIdx);
      if (gen.sourceRef?.kind === "generate")
        return failRun(gen.id, "原始版本不可用，请从具体方向重新创建分支");
      const signal = begin(genNodeId);
      const finishRetry = (message: string, failed = true) => {
        jobs.delete(genNodeId);
        if (failed) {
          set((s) => ({
            nodes: s.nodes.map((n) => n.id !== genNodeId ? n : {
              ...n,
              directions: n.directions?.map((d, i) => i === dirIdx ? { ...d, error: message } : d),
              lastRunMeta: { engine: "fallback" as const, ...n.lastRunMeta, error: message },
            }),
          }));
        }
        notify(message);
      };

      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const conflict = inputConflict(upstream);
      if (conflict) return finishRetry(conflict);
      const brief = explorationBrief(upstream.find((n) => n.kind === "brief"));
      if (brief && fileReads.has(brief.id)) return finishRetry("文档读取中，请稍后再试");
      const pal = upstream.find((n) => n.kind === "palette");
      const style = upstream.find((n) => n.kind === "style");
      const isVisual = curDir.artwork.mode === "visual" || gen.mode === "visual";
      const locked = isVisual ? undefined : brief?.lockedFacts;

      const { main, scope, instruction: visualText, requiresSource } = visualPlan(
        gen,
        brief,
        upstream,
      );
      const instruction = visualText && withExplorationSettings(visualText, gen);
      const img = main?.image;
      if (isVisual && requiresSource && !img) return finishRetry("换版需要主图，请指定唯一的原稿");
      if (isVisual && gen.frameMode === "extend" && !img) return finishRetry("扩图需要主图");
      const retryPlan = referencePlan(upstream);
      let run;
      try {
        run = canvasRequest(base, retryPlan.photos, isVisual, img, gen.frameMode === "extend");
      } catch (e) {
        return finishRetry((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      let model = aiConfig.imageModel;
      if (isVisual && aiConfig.enabled) {
        const hasImageModel = Boolean(
          (aiConfig.platform && (gen.frameMode === "extend" ? aiConfig.platform.routes.extend : img ? aiConfig.platform.routes.edit : aiConfig.platform.routes.generate)) ||
            (!aiConfig.platform &&
              (gen.frameMode === "extend"
                ? aiConfig.maskModel?.trim()
                : (!img && aiConfig.textImageModel?.trim()) || aiConfig.imageModel?.trim())),
        );
        if (hasImageModel || !img || gen.frameMode === "extend") {
          try {
            model = imageRoute(aiConfig, !!img, false, gen.frameMode === "extend").model;
          } catch (e) {
            return finishRetry((e as Error).message);
          }
        } else {
          model = "";
        }
      }
      if (isVisual && isPageRedesignRequest(instruction) && (!aiConfig.enabled || !model)) {
        return finishRetry(
          "页面结构与风格改版需要配置图片编辑模型（如火山方舟 Seedream 4.0、硅基流动 Qwen-Image-Edit 或 OpenAI gpt-image-1），请在右上角「模型」中开启并填写图片模型",
        );
      }
      const allLayouts = allowedLayouts(
        gen,
        upstream.find((n) => n.kind === "layout"),
        retryPlan.composition?.analyzedLayouts,
      );
      const usedLayouts = new Set(
        (gen.directions || []).filter((_, i) => i !== dirIdx).map((d) => d.artwork.layout),
      );
      const free = allLayouts.filter((l) => !usedLayouts.has(l));
      const alternatives = free.filter((l) => l !== curDir.artwork.layout);
      const retryLayouts = alternatives.length ? alternatives : free.length ? free : allLayouts;

      const altThemes = [
        { bg: "#14192C", fg: "#F5F7FF", accent: "#8B74FF" },
        { bg: "#FFF2DF", fg: "#211B19", accent: "#FF7749" },
        { bg: "#102320", fg: "#E6FAF6", accent: "#14B8A6" },
        { bg: "#1D1622", fg: "#FBF5FF", accent: "#F472B6" },
      ];
      const nextTheme =
        altThemes.find((t) => t.bg.toLowerCase() !== curDir.artwork.bg.toLowerCase()) ||
        altThemes[0]!;

      const retryPhotos =
        aiConfig.enabled &&
        typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label || aiConfig.model + (isVisual && model ? " + " + model + " × 1" : ""),
              run.cost,
              directImage,
              brief?.document?.status === "ready" ? brief.document.name : undefined,
            )
          : run.photos;
      if (!retryPhotos) {
        if (!signal.aborted) finishRetry("已取消，保留上次结果", false);
        return;
      }
      if (signal.aborted) return;
      let client;
      if (aiConfig.enabled) {
        try {
          client = loadedModelClient ?? await loadModelClient();
        } catch (error) {
          if (!signal.aborted) return finishRetry((error as Error).message);
          return;
        }
        if (signal.aborted) return;
      }
      let aiPick = null;
      const skipRetryPlanner =
        directImage ||
        (isVisual &&
          Boolean(model) &&
          (isPageRedesignRequest(instruction) || client!.supportsMultiImageInput(aiConfig)));
      if (aiConfig.enabled && !skipRetryPlanner) {
        notify(`正在为方向 ${curDir.label} 单独换一版…`);
        const outcome = await client!.generateDirectionsWithAi(
          {
            mode: isVisual ? "visual" : "poster",
            visualTarget: gen.visualTarget,
            references: retryPhotos,
            allowedLayouts: gen.exploreDimension === "palette" || gen.exploreDimension === "texture"
              ? [curDir.artwork.layout] : retryLayouts,
            briefTitle: isVisual
              ? "无字视觉探索"
              : locked?.title || brief?.title || curDir.artwork.title,
            briefText: isVisual ? instruction : brief?.text || curDir.artwork.sub,
            idea: isVisual ? "" : brief?.idea || curDir.artwork.idea || "换个比喻",
            note: isVisual
              ? "探索另一种视觉处理，禁止新增文字"
              : withExplorationSettings(gen.exploreDimension && gen.exploreDimension !== "smart"
                  ? gen.note || ""
                  : `${gen.note || ""}（请给出与「${curDir.concept}」明显不同的新构思）`, gen),
            moodTags: [...(style?.tags || []), ...retryPlan.moods],
            paletteName: pal?.name || "定制色系",
            lockedFacts: locked,
          },
          1,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        if (aiConfig.platform && outcome.actualModel) aiConfig.model = outcome.actualModel;
        aiPick = outcome.data?.[0] ?? null;
        if (outcome.error) {
          return finishRetry(`模型调用失败（${outcome.error}），已保留原方向`);
        }
      }
      const choices: VisualTreatment[] = ["clean", "glass", "matte", "duotone"];
      const used = new Set(gen.directions?.map((d) => d.artwork.visualTreatment));
      const nextTreat =
        choices.find((t) => !used.has(t)) ??
        choices[(choices.indexOf(curDir.artwork.visualTreatment ?? "clean") + 1) % 4]!;
      let replacement: string | undefined;
      let quality: QualityReport | undefined;
      let replacementSize: [number, number] | undefined;
      if (isVisual && (curDir.artwork.isAiGeneratedImage || (model && aiConfig.enabled))) {
        if (!aiConfig.enabled || !model) return finishRetry("请先开启生图模型，已保留原图");
        const styleRefs = retryPhotos.filter((p) => p.image !== img);
        const styleColorRef = retryPlan.refs.find(
          (r) => r.image !== img && r.analyzedColors?.length,
        );
        const retryMoods = [...new Set([...(style?.tags || []), ...retryPlan.moods])].slice(0, 6);
        const styleContext = {
          styleRefCount: styleRefs.length,
          styleRefScopes: styleRefs.map((r) => r.scope),
          paletteName: pal?.name || styleColorRef?.analyzedPaletteName,
          paletteColors: pal?.colors?.length ? pal.colors : styleColorRef?.analyzedColors,
          moodTags: retryMoods,
          styleStrength: style?.strength,
          multiImageSupported: client!.supportsMultiImageInput(aiConfig),
        };
        const image = await client!.generateImageWithAi(
          imageInstruction(
            visualRequest(instruction, dirIdx, nextTreat, (curDir.version ?? 1) + 1),
            scope,
            !!img,
            dirIdx,
            styleContext,
          ),
          aiConfig,
          img,
          signal,
          {
            requireSource:
              requiresSource ||
              curDir.artwork.visualTarget === "subject" ||
              curDir.artwork.visualTarget === "background",
            ratio: gen.ratio,
            frame: img
              ? (gen.frameMode ??
                (isPageRedesignRequest(instruction) || styleRefs.length > 0
                  ? "original"
                  : undefined))
              : "crop",
            styleImages: styleRefs,
          },
        );
        replacementSize = image.size;
        if (image.actualModel) model = image.actualModel;
        if (signal.aborted) return;
        if (!image.data)
          return finishRetry(`重试失败（${image.error || "未返回图像"}），已保留原图`);
        if (gen.directions?.some((d) => d.artwork.image === image.data))
          return finishRetry("模型返回了重复图片，已保留原方向");
        replacement = image.data;
        if (typeof document !== "undefined") {
          try {
            quality = await (await import("@core/imageQuality.ts")).checkQuality(
              replacement,
              img,
              signal,
              { skipOcr: isPageRedesignRequest(instruction) },
            );
          } catch (e) {
            if (signal.aborted) return;
            return finishRetry((e as Error).message);
          }
          if (signal.aborted) return;
        }
      }
      const layKey = planLayouts(retryLayouts, 1, aiPick ? [aiPick] : null)[0]!;
      const info = isVisual ? VISUAL_TREATMENT_INFO[nextTreat] : CONCEPT_INFO[layKey];
      const baseColors = pal?.colors?.length ? pal.colors : curDir.artwork.colors;
      const proposed: DirectionItem = {
        locks: directionLocks(brief, pal),
        id: `retry-${genNodeId}-${dirIdx}-${Date.now()}`,
        label: curDir.label,
        concept:
          (!isVisual && (!aiPick?.layout || aiPick.layout === layKey)
            ? aiPick?.concept
            : undefined) || `${info.name} · 新版`,
        version: (curDir.version ?? 1) + 1,
        rationale:
          (!isVisual && aiPick?.layout === layKey ? aiPick?.rationale : undefined) ||
          `${info.rationale}（已单独替换 ${curDir.label}）`,
        artwork: {
          ...curDir.artwork,
          ...(replacement
            ? {
                image: replacement,
                nativeSize: replacementSize,
                quality,
                isAiGeneratedImage: true,
                iconColorMode: undefined,
              }
            : {}),
          mode: isVisual ? "visual" : "poster",
          visualTreatment: isVisual ? nextTreat : curDir.artwork.visualTreatment,
          layout: layKey,
          typography: gen.typography,
          bg: nextTheme.bg,
          fg: nextTheme.fg,
          accent: pal?.lockColor || nextTheme.accent,
          colors: baseColors,
          title: isVisual ? "" : locked?.title || aiPick?.title || curDir.artwork.title,
          sub: isVisual ? "" : locked?.sub || aiPick?.sub || curDir.artwork.sub,
          badge: isVisual ? "" : locked?.badge || aiPick?.badge || curDir.artwork.badge,
          cta: isVisual ? "" : locked?.cta || aiPick?.cta || curDir.artwork.cta,
          idea: isVisual ? "" : aiPick?.idea || curDir.artwork.idea,
          layerColors: {},
        },
      };

      const nextDir = constrainDirection(gen, proposed, curDir, dirIdx, !aiPick);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === genNodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  status: "ready",
                  directions: assignLayoutVariants(
                    n, (n.directions || []).map((d, i) => (i === dirIdx ? nextDir : d)), dirIdx,
                  ),
                  lastRunMeta: n.lastRunMeta && {
                    ...n.lastRunMeta,
                    ...(aiConfig.platform && aiConfig.enabled
                      ? { engine: "ai" as const, model: directImage ? model : aiConfig.model }
                      : {}),
                    error:
                      n.directions
                        ?.filter((_, i) => i !== dirIdx)
                        .map((d) => d.error)
                        .filter(Boolean)
                        .join("，") || undefined,
                    usedImageGen: !!replacement || n.lastRunMeta.usedImageGen,
                    imageModel: isVisual ? model : undefined,
                  },
                },
                "换版 " + curDir.label,
              )
            : n,
        ),
      }));
      finishRetry(`已单独替换方向 ${curDir.label}，其余方向保持不变（⌘Z 可撤销）`, false);
    },
    runExplore: async (nodeId, automatic = false, pending) => {
      const { nodes: currentNodes, edges: currentEdges, aiConfig: base } = get();
      const nodes = pending?.nodes ?? currentNodes;
      const edges = pending?.edges ?? currentEdges;
      const gen = nodes.find((n) => n.id === nodeId);
      if (!gen || gen.kind !== "generate" || (automatic && base.enabled)) return;
      if (gen.disabled) return notify("请先启用该探索节点");
      if (gen.status === "running") return;
      if (gen.branchBase) return refreshBranch(gen, automatic);
      if (gen.sourceRef?.kind === "generate")
        return failRun(gen.id, "原始版本不可用，请从具体方向重新创建分支");
      if (automatic && gen.directions?.some((d) => d.artwork.isAiGeneratedImage)) return;
      const signal = begin(nodeId);
      const rejectInput = (reason: string) => {
        if (!pending) return failRun(nodeId, reason);
        jobs.delete(nodeId);
        notify(reason);
      };

      // 与换版和输入标签使用相同的有效上游。
      const upstream = collectUpstreamNodes(nodes, edges, nodeId);
      const conflict = inputConflict(upstream);
      if (conflict) return rejectInput(conflict);

      const brief = explorationBrief(upstream.find((n) => n.kind === "brief"));
      if (brief && fileReads.has(brief.id)) return rejectInput("文档读取中，请稍后再试");
      const pal = upstream.find((n) => n.kind === "palette");
      const lay = upstream.find((n) => n.kind === "layout");
      const style = upstream.find((n) => n.kind === "style");

      const { color: colorAsset, composition: compAsset, moods, photos, refs: planRefs } =
        referencePlan(upstream);
      const baseColors = pal?.colors?.length
        ? pal.colors
        : colorAsset?.analyzedColors?.length
          ? colorAsset.analyzedColors
          : ["#12162E", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"];
      const accent = pal?.lockColor || colorAsset?.analyzedLock || baseColors[2] || "#8B74FF";
      const ratio = gen.ratio || lay?.ratio || compAsset?.analyzedRatio || "3:4";
      const layoutSequence = allowedLayouts(gen, lay, compAsset?.analyzedLayouts);

      if (!gen.note?.trim() && !brief?.text?.trim() && !brief?.title?.trim() &&
          !Object.values(brief?.lockedFacts ?? {}).some((value) => value?.trim()) &&
          !upstream.some((n) => n.image || n.images?.length || n.colors?.length || n.tags?.length))
        return rejectInput("请先输入探索要求或连接有效素材");
      const resolvedMode = inferExploreMode(brief, gen);
      const isVisual = resolvedMode === "visual";

      const { main, scope, instruction: visualText, requiresSource } = visualPlan(
        gen,
        brief,
        upstream,
      );
      const instruction = visualText && withExplorationSettings(visualText, gen);
      const img = isVisual ? main?.image : sourceImage(upstream);
      if (isVisual && requiresSource && !img)
        return rejectInput("视觉处理需要主图，请将一张目标素材设为「作为主图」或「已有原稿」");
      const count = Math.max(1, Math.min(4, gen.directionCount || gen.directions?.length || 3));
      let run;
      try {
        run = canvasRequest(base, photos, isVisual, img, gen.frameMode === "extend", count);
      } catch (e) {
        return rejectInput((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      if (isVisual && gen.frameMode === "extend" && !aiConfig.enabled)
        return rejectInput("扩图需要启用遮罩模型");
      let model = aiConfig.imageModel;
      if (isVisual && aiConfig.enabled) {
        if (!instruction.trim()) return rejectInput("请补充要生成的画面内容");
        if (!img && gen.frameMode === "extend") return rejectInput("扩图需要主图");
        const hasImageModel = Boolean(
          (aiConfig.platform && (gen.frameMode === "extend" ? aiConfig.platform.routes.extend : img ? aiConfig.platform.routes.edit : aiConfig.platform.routes.generate)) ||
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
            return rejectInput(
              msg === "请先设置图片模型" && !img
                ? "未连接主图，请先上传参考图（设为「作为主图」），或在右上角「模型」中配置文生图模型"
                : msg,
            );
          }
        } else {
          model = "";
        }
      }
      if (isVisual && isPageRedesignRequest(instruction) && (!aiConfig.enabled || !model)) {
        return rejectInput(
          "页面结构与风格改版需要配置图片编辑模型（如火山方舟 Seedream 4.0、硅基流动 Qwen-Image-Edit 或 OpenAI gpt-image-1），请在右上角「模型」中开启并填写图片模型",
        );
      }
      if (
        isVisual &&
        !aiConfig.enabled &&
        (!img || gen.directions?.some((d) => d.artwork.isAiGeneratedImage))
      )
        return rejectInput("当前仅支持本机原图调整，生成新图需要可用的图片模型");
      const locked = isVisual ? undefined : brief?.lockedFacts;
      const fallbackNameFromUpstream = gen.note?.slice(0, 12);
      const briefContent = brief?.text?.trim() || "";
      const suggested = isVisual ? {} : extractBriefFacts(briefContent);
      const title = isVisual
        ? ""
        : locked?.title || brief?.title || (briefContent ? briefSummary(briefContent) : "");
      const sub = isVisual ? "" : locked?.sub || suggested.sub || (briefContent ? briefContent.slice(0, 28) : "");
      const badgeDefault = locked?.badge || suggested.badge || "";
      const ctaDefault = locked?.cta || suggested.cta || "";
      const combinedMoodTags = [...(style?.tags || []), ...moods];
      const uniqueMoodTags = [...new Set(combinedMoodTags)].slice(0, 6);
      const idea = isVisual ? "" : brief?.idea || "";

      const borrowSummaryParts: string[] = [];
      if (pal) borrowSummaryParts.push(`配色:${pal.name || "自定"}`);
      else if (colorAsset) borrowSummaryParts.push(`借色:${colorAsset.name || "参考图"}`);
      if (compAsset) borrowSummaryParts.push(`借构图:${compAsset.name || "参考图"}`);
      if (style) borrowSummaryParts.push(`情绪板:${style.name || "风格"}`);

      const themeSets: { bg: string; fg: string; accent: string; colors: string[] }[] = [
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
          bg: "#1A1724",
          fg: "#F8F7FC",
          accent,
          colors: baseColors,
        },
      ];

      const approvedPhotos =
        aiConfig.enabled &&
        typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label ||
                aiConfig.model + (isVisual && model ? " + " + model + " × " + count : ""),
              run.cost,
              directImage,
              brief?.document?.status === "ready" ? brief.document.name : undefined,
            )
          : run.photos;
      if (!approvedPhotos) {
        if (!signal.aborted) jobs.delete(nodeId);
        return;
      }
      if (signal.aborted) return;
      if (pending) {
        // Do not publish unconfirmed input to the autosaved graph or undo history.
        if (get().nodes !== currentNodes || get().edges !== currentEdges)
          return rejectInput("画布已有变化，请重新确认生成内容");
        set({ ...pushHistory(), nodes, edges, selectedIds: pending.selectedIds });
        pending.onAccepted?.();
      }
      const t0 = performance.now();
      const setRunStatus = (msg: string) => {
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId ? { ...n, status: "running", mode: resolvedMode, runMessage: msg } : n,
          ),
        }));
      };
      setRunStatus(
        aiConfig.enabled
          ? `正在调用 ${aiConfig.model} 推演 ${Math.max(1, Math.min(4, gen.directionCount || gen.directions?.length || 3))} 个${isVisual ? "纯视觉/图标" : "版式"}方向…`
          : "正在使用本地引擎生成方向…",
      );

      let client;
      if (aiConfig.enabled) {
        try {
          client = loadedModelClient ?? await loadModelClient();
        } catch (error) {
          if (!signal.aborted) return failRun(nodeId, (error as Error).message);
          return;
        }
        if (signal.aborted) return;
      }
      const requestedTarget: VisualTarget = gen.visualTarget || "auto";
      let aiDirs = null;
      let aiError: string | undefined;
      const skipVisualPlanner =
        directImage ||
        (isVisual &&
          Boolean(model) &&
          (isPageRedesignRequest(instruction) || client!.supportsMultiImageInput(aiConfig)));
      if (aiConfig.enabled && !skipVisualPlanner) {
        notify(
          `正在调用 ${aiConfig.model} 看图推演 ${count} 个${isVisual ? "纯视觉/图标" : "版式"}方向…`,
        );
        const aiOutcome = await client!.generateDirectionsWithAi(
          {
            mode: resolvedMode,
            visualTarget: requestedTarget,
            references: approvedPhotos,
            allowedLayouts: gen.exploreDimension === "palette" || gen.exploreDimension === "texture"
              ? layoutSequence.slice(0, 1) : layoutSequence,
            briefTitle: isVisual
              ? "无字视觉探索"
              : brief?.title || fallbackNameFromUpstream || "图标视觉探索",
            briefText: isVisual
              ? instruction
              : brief?.text || gen.note || "保持主体清晰，输出差异化视觉方案",
            idea,
            note: isVisual ? "禁止新增文字" : withExplorationSettings(gen.note || "", gen),
            moodTags: style?.strength ? [style.strength, ...uniqueMoodTags] : uniqueMoodTags,
            paletteName: pal?.name || colorAsset?.analyzedPaletteName || "定制色系",
            lockedFacts: locked,
          },
          count,
          aiConfig,
          signal,
        );
        if (signal.aborted) return;
        if (aiConfig.platform && aiOutcome.actualModel) aiConfig.model = aiOutcome.actualModel;
        aiDirs = aiOutcome.data;
        aiError = aiOutcome.error;
      }

      if (aiError) return failRun(nodeId, aiError);
      const sizes: ([number, number] | undefined)[] = [];
      let generatedImages: Array<string | null> = Array.from({ length: count }, () => null);
      const imageErrors: (string | undefined)[] = [];
      const styles = treatments(count, aiDirs);
      const reports: (QualityReport | undefined)[] = [];
      if (isVisual && aiConfig.enabled && model && (aiDirs || skipVisualPlanner) && !aiError) {
        setRunStatus(`正在调用 ${model} 生成 ${count} 张图片…`);
        const styleRefs = approvedPhotos.filter((p) => p.image !== img);
        const styleColorRef = planRefs.find((r) => r.image !== img && r.analyzedColors?.length);
        const styleContext = {
          styleRefCount: styleRefs.length,
          styleRefScopes: styleRefs.map((r) => r.scope),
          paletteName: pal?.name || styleColorRef?.analyzedPaletteName,
          paletteColors: pal?.colors?.length ? pal.colors : styleColorRef?.analyzedColors,
          moodTags: uniqueMoodTags,
          styleStrength: style?.strength,
          multiImageSupported: client!.supportsMultiImageInput(aiConfig),
        };
        const imgResults = await client!.generateImages(
          Array.from({ length: count }, (_, i) => {
            const request = visualRequest(
              instruction,
              i,
              styles[i],
              (gen.directions?.find((d) => d.label === "ABCD"[i])?.version ?? 0) + 1,
            );
            return imageInstruction(request, scope, !!img, i, styleContext);
          }),
          aiConfig,
          img,
          signal,
          {
            requireSource: requiresSource,
            ratio: gen.ratio,
            frame: img
              ? (gen.frameMode ??
                (isPageRedesignRequest(instruction) || styleRefs.length > 0
                  ? "original"
                  : undefined))
              : "crop",
            styleImages: styleRefs,
            onProgress: (done, total) => {
              if (!signal.aborted) {
                setRunStatus(`正在调用 ${model} 生成图片（已完成 ${done}/${total}）…`);
              }
            },
          },
        );
        if (signal.aborted) return;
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
        if (typeof document !== "undefined") {
          const skipOcr = isPageRedesignRequest(instruction);
          setRunStatus(skipOcr ? "正在检查成图尺寸与画面变化…" : "正在检查成图文字与画面变化…");
          const { checkQuality } = await import("@core/imageQuality.ts");
          await Promise.all(
            imgResults.map(async (imgResult, i) => {
              if (!imgResult.data) return;
              try {
                reports[i] = await checkQuality(imgResult.data, img, signal, { skipOcr });
              } catch (e) {
                if (signal.aborted) return;
                imgResult.data = null;
                imgResult.error = (e as Error).message;
              }
            }),
          );
          if (signal.aborted) return;
        }
        generatedImages = imgResults.map((r) => r.data);
        imgResults.forEach((result, i) => {
          sizes[i] = result.size;
          if (!result.data) imageErrors[i] = `${"ABCD"[i]} · ${result.error || "未返回图片"}`;
        });
        if (imageErrors.length) {
          const first = imgResults[0]?.error;
          aiError =
            first && imgResults.every((r) => r.error === first)
              ? first
              : imageErrors.filter(Boolean).join("，");
        }
        if (!generatedImages.some(Boolean)) return failRun(nodeId, aiError || "模型没有返回图片");
      }
      const latencyMs = Math.round(performance.now() - t0);
      const usedImageGen = generatedImages.some(Boolean);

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
      const iconHueSteps = wantedBaseDeg !== undefined
        ? [wantedBaseDeg, (wantedBaseDeg + 346) % 360, (wantedBaseDeg + 14) % 360, (wantedBaseDeg + 28) % 360]
        : [75, 155, 225, 300];
      const iconHueLabels = wantedBaseDeg !== undefined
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

      const sequence = gen.exploreDimension === "composition" && gen.divergence === "bold"
        ? [...layoutSequence].reverse() : layoutSequence;
      const assigned = planLayouts(sequence, count, aiDirs);
      const candidates = Array.from({ length: count }, (_, i): DirectionItem | null => {
        const ai = aiDirs?.[i];
        const layKey = assigned[i]!;
        const treat: VisualTreatment =
          styles[i] || treatmentSequence[i % treatmentSequence.length]!;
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
        const info =
          iconHueRotate !== undefined
            ? iconHueLabels[i % iconHueLabels.length]!
            : iconColorMode && !usedImageGen
              ? ICON_COLOR_INFO[iconColorMode]
              : isVisual
                ? VISUAL_TREATMENT_INFO[treat]
                : CONCEPT_INFO[layKey];
        const aiImg = generatedImages[i];
        const previous = gen.directions?.find((d) => d.label === "ABCD"[i]);
        if (
          imageErrors[i] &&
          previous?.artwork.mode === resolvedMode &&
          previous.artwork.isAiGeneratedImage
        ) {
          return { ...previous, error: imageErrors[i] };
        }
        if (imageErrors[i]) return null;
        const finalImg = aiImg || img;
        return {
          error: imageErrors[i],
          locks: directionLocks(brief, pal),
          id: `exp-${nodeId}-${i}-${Date.now()}`,
          label: "ABCD"[i] || "A",
          version: (previous?.version ?? (previous ? 1 : 0)) + 1,
          concept:
            (!isVisual && (!ai?.layout || ai.layout === layKey) ? ai?.concept : undefined) ||
            info.name,
          rationale:
            (!isVisual && ai?.layout === layKey ? ai?.rationale : undefined) ||
            `${info.rationale}${uniqueMoodTags[0] ? ` · 融入「${uniqueMoodTags[0]}」` : ""}`,
          artwork: {
            mode: resolvedMode,
            visualTreatment: treat,
            visualTarget: effectiveTarget,
            nativeSize: sizes[i],
            quality: reports[i],
            isAiGeneratedImage: Boolean(aiImg),
            iconColorMode: aiImg ? undefined : iconColorMode,
            iconTint: !aiImg && iconColorMode ? wantedIconHex || accent : undefined,
            iconHueRotate: aiImg ? undefined : iconHueRotate,
            layout: layKey,
            typography: gen.typography,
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
            idea: isVisual ? "" : ai?.idea || idea,
            layerColors: {},
          },
        };
      }).filter((d): d is DirectionItem => d !== null);

      const newDirs = assignLayoutVariants(gen, candidates.map((dir, i) =>
        constrainDirection(gen, dir, candidates[0]!, i, !aiDirs)));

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

      if (signal.aborted) return;
      jobs.delete(nodeId);
      set((s) => ({
        ...(automatic ? {} : pushHistory(gen)),
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? recordVersion(
                gen,
                {
                  ...n,
                  mode: resolvedMode,
                  ratio: newDirs[0]?.artwork.ratio,
                  directions: newDirs,
                  directionCount: gen.directionCount ?? count,
                  borrowIdx: 0,
                  keepIdx: Math.min(1, newDirs.length - 1),
                  stale: false,
                  status: "ready",
                  runMessage: undefined,
                  lastRunMeta,
                  source: isVisual && !usedImageGen ? "本机滤镜预览" : sourceLabel,
                },
                isVisual ? "视觉探索" : "海报设计",
                automatic,
              )
            : n,
        ),
      }));
      if (!automatic || imageErrors.length) {
        notify(
          imageErrors.length
            ? `部分方向未完成，未生成的方向保留可用旧稿（${aiError}）`
            : isVisual && !usedImageGen
              ? aiConfig.enabled
                ? "未配置图片模型，当前仅生成本机滤镜预览；如需改图请在右上角「模型」中设置图片模型"
                : "已生成本机滤镜预览，未调用图片模型"
              : aiDirs || usedImageGen
                ? `AI 模型（${aiConfig.model}）已生成 ${count} 个差异化方向`
                : `已结合上游参考与勾选基因卡，生成 ${count} 个差异方向`,
        );
      }
    },
  };
}

import { feedbackOptions } from "@core/agentAssist.ts";
import { sceneDirection } from "../core/sceneDirections.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import {
  branchVariants,
  assignLayoutVariants,
  applyPosterThemes,
  constrainDirection,
  directionLocks,
  directionLabel,
  withExplorationSettings,
} from "@core/explorationSettings.ts";
import { loadedModelClient, loadModelClient } from "./loadModelClient.ts";
import type { VisualTarget, VisualTreatment } from "@core/posterSvg.ts";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import { collectUpstreamNodes, focusNodePatch } from "./graphHelpers.ts";
import { CONCEPT_INFO, VISUAL_TREATMENT_INFO } from "./initialGraph.ts";
import { planLayouts } from "@core/directions.ts";
import {
  buildPosterHeroPrompt,
  isAmbiguousIntent,
  treatments,
} from "@core/imageTask.ts";
import { analyzeImageComposition, type SmartCompositionAnalysis } from "@core/smartLayout.ts";
import { classifyIntentWithPlatform, configForTask } from "@core/platform.ts";
import { recordVersion } from "@core/versions.ts";
import { explorationBrief } from "@core/briefFacts.ts";
import { buildMixGenerationSpec, collectMixCandidates } from "@core/mixEngine.ts";
import { dnaInputError } from "@core/designDeconstruct.ts";
import {
  buildEmptyScenePrompt,
  compositeProductOnCanvas,
  type ProductVerificationReport,
} from "@core/productComposite.ts";
import { inferSemanticPalette } from "@core/localSemantics.ts";
import { SWATCH_SCOPE } from "@core/paletteSwatch.ts";
import { compileDesignIR } from "@core/designIr.ts";
import type { QualityReport } from "@core/imageQuality.ts";
import { formatGenerationFailure } from "@core/userErrors.ts";
import { trackEvent } from "@core/telemetry.ts";
import {
  buildExploreDirections,
  explorationImagePrompt,
  canvasRequest,
  directionPlan,
  collectExploreInputs,
  exploreRequest,
  planDirectionsStage,
  renderAndInspectImagesStage,
  resolveVisualModel,
  shouldSkipVisualPlanner,
  styleTransferJob,
} from "./explorationPipeline.ts";

type Actions = Pick<
  CanvasState,
  "updateGenerateConstraint" | "cancelExplore" | "retryDirectionSlot" | "runExplore" | "runMix"
>;

export function createExplorationActions(context: ActionContext): Actions {
  const { get, set, pushHistory, notify, begin, cancel, jobs, fileReads, approve } = context;

  const refreshBranch = (gen: CanvasNode, automatic: boolean, retry?: number) => {
    cancel(gen.id);
    const directions = branchVariants(gen, retry);
    set((s) => ({
      ...(automatic ? {} : pushHistory()),
      nodes: s.nodes.map((n) =>
        n.id !== gen.id
          ? n
          : recordVersion(
              n,
              {
                ...n,
                directions,
                status: "ready",
                stale: false,
                lastRunMeta: { engine: "local" },
                keepIdx: Math.min(n.keepIdx ?? 0, directions.length - 1),
                borrowIdx: Math.min(n.borrowIdx ?? 0, directions.length - 1),
              },
              retry === undefined ? "本机分支" : "换版 " + directions[retry]?.label,
              automatic,
            ),
      ),
    }));
    if (!automatic) notify("已在本机基于固定版本更新分支");
  };

  const clearStreaming = (id: number) => {
    set((s) => {
      if (!s.streamingImages[id]) return s;
      const next = { ...s.streamingImages };
      delete next[id];
      return { streamingImages: next };
    });
  };

  const setStreamingImage = (id: number, index: number, dataUrl: string) => {
    set((s) => ({
      streamingImages: {
        ...s.streamingImages,
        [id]: { ...(s.streamingImages[id] ?? {}), [index]: dataUrl },
      },
    }));
  };

  const failRun = (id: number, reason: string) => {
    jobs.delete(id);
    clearStreaming(id);
    const state = get();
    const gen = state.nodes.find((n) => n.id === id);
    const model = state.aiConfig.model;
    const isCloud = Boolean(state.aiConfig.enabled);
    const friendly = formatGenerationFailure(reason, {
      isCloud,
      preservedPrevious: Boolean(gen?.directions?.length || gen?.artwork),
    });
    const message = gen?.kind === "mix"
      ? `${friendly.summary.replace(/。$/, "")}。已保留当前画面，请检查输入后重试。` +
        (isCloud ? "实际用量请查看积分记录。" : "未提交生图。")
      : friendly.message;
    if (isCloud && typeof window !== "undefined") {
      window.dispatchEvent(new Event("altera-usage"));
    }
    trackEvent("generate_fail", {
      reason: friendly.category,
      meta: { kind: gen?.kind ?? "unknown", cloud: isCloud },
    });
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              status: "error",
              runMessage: undefined,
              lastRunMeta: { engine: "fallback", model, error: message },
            }
          : n,
      ),
    }));
    notify(message);
  };

  return {
    updateGenerateConstraint: (nodeId, patch) => {
      get().updateNode(nodeId, patch.mode ? { ...patch, imageTask: patch.mode } : patch);
    },

    cancelExplore: (nodeId) => {
      const target = get().nodes.find((n) => n.id === nodeId);
      const imageTool =
        target && (target.kind === "material" || target.kind === "mutation") ? target : undefined;
      const isMix = target?.kind === "mix";
      cancel(nodeId);
      clearStreaming(nodeId);
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                status:
                  imageTool?.stale || (isMix && n.stale)
                    ? "stale"
                    : imageTool?.image || n.directions?.length || (isMix && n.artwork)
                      ? "ready"
                      : "idle",
                runMessage: undefined,
              }
            : n,
        ),
      }));
      notify(
        imageTool?.kind === "mutation"
          ? "已停止灵感突变"
          : imageTool
            ? "已取消材质转换"
            : isMix
              ? "已取消混搭融合"
              : "已停止当前探索",
      );
    },

    retryDirectionSlot: async (genNodeId, dirIdx, missing = false) => {
      if (typeof document !== "undefined" && !get().service && !get().aiConfig.enabled)
        await get().refreshPlatform();
      const { nodes, edges, aiConfig: base } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      // A first run can return A and C without a B artwork. Use a transient
      // scaffold for the prompt only. No placeholder is ever published to the graph.
      const label = directionLabel(dirIdx);
      if (missing && (gen?.mode !== "visual" || !gen.lastRunMeta?.missingSlots?.includes(dirIdx)
        || gen.directions?.some(d => d.label === label))) return;
      const curDir: DirectionItem | undefined = missing ? {
        id: "", label, version: 0, concept: "", rationale: "",
        artwork: { mode: "visual", layout: "hero", ratio: gen?.ratio ?? "1:1",
          bg: "", fg: "", accent: "", colors: [], title: "", sub: "", badge: "", cta: "" },
      } : gen?.directions?.[dirIdx];
      if (!gen || !curDir || gen.status === "running") return;
      // The rendered list is compact after partial failure (A, C). Keep C's
      // original staging even when its current position in that list is 1.
      const promptSlot = missing ? dirIdx : (gen.lastRunMeta?.missingSlots ?? [])
        .slice().sort((a, b) => a - b).reduce((slot, gap) => gap <= slot ? slot + 1 : slot, dirIdx);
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
            nodes: s.nodes.map((n) =>
              n.id !== genNodeId
                ? n
                : {
                    ...n,
                    directions: n.directions?.map((d, i) =>
                      !missing && i === dirIdx ? { ...d, error: message } : d,
                    ),
                    lastRunMeta: { engine: "fallback" as const, ...n.lastRunMeta, error: message },
                  },
            ),
          }));
        }
        notify(message);
      };

      const collected = collectExploreInputs(nodes, edges, gen, fileReads);
      if (!collected.ok) return finishRetry(collected.error, false);
      const rating = get().agentNotes?.feedback?.find(f => f.nodeId === genNodeId && f.directionId === curDir.id);
      const adjustment = rating && feedbackOptions[rating.reason]?.[1];
      const { upstream, brief, pal, style, isVisual, main, scope, instruction, requiresSource,
        img, uniqueMoodTags, colorAsset, layoutSequence: allLayouts, isModel3dSource } = collected.data;
      const locked = isVisual ? undefined : collected.data.locked;
      if (isVisual && gen.frameMode === "extend" && !img) return finishRetry("扩图需要主图", false);
      let run;
      try {
        run = exploreRequest(base, { ...collected.data,
          photos: collected.data.photos.filter(p => p.styleIndex == null || p.styleIndex === promptSlot),
        }, gen, true);
      } catch (e) {
        return finishRetry((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      if (!aiConfig.enabled && (missing || (isVisual && curDir.artwork.isAiGeneratedImage))) {
        const error = get().serviceMode === "smart" && get().serviceError;
        return finishRetry(error || (missing ? "平台生图暂不可用，请稍后重试" : "平台生图暂不可用，已保留原图"), false);
      }
      const modelRes = resolveVisualModel(aiConfig, gen, isVisual, img, instruction);
      if (!modelRes.ok) return finishRetry(modelRes.error);
      let model = modelRes.model;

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
        aiConfig.enabled && typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label || aiConfig.model + (isVisual && model ? " + " + model + " × 1" : ""),
              run.cost,
              {
                title: "方向换版",
                description: `重新生成方向 ${curDir.label}，保留其他方向` + (adjustment ? "。反馈要求：" + adjustment : ""),
                fullImage: directImage,
                attachment: brief?.document?.status === "ready" ? brief.document.name : undefined,
                breakdown: run.breakdown,
                imageNotice: run.imageNotice,
              },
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
          client = loadedModelClient ?? (await loadModelClient());
        } catch (error) {
          if (!signal.aborted) return finishRetry((error as Error).message);
          return;
        }
        if (signal.aborted) return;
      }

      let aiPick = null;
      const skipRetryPlanner = shouldSkipVisualPlanner(
        directImage,
        isVisual,
        model,
        instruction,
        client,
        aiConfig,
      );
      if (aiConfig.enabled && !skipRetryPlanner) {
        notify(`正在为方向 ${curDir.label} 单独换一版…`);
        const retryIr = compileDesignIR(upstream, { isVisual, brief });
        const retryLockedColorIndices =
          retryIr.palette?.accent && retryIr.palette.colors.length
            ? [retryIr.palette.colors.indexOf(retryIr.palette.accent)].filter((idx) => idx >= 0)
            : undefined;
        const retryDesignIrSummary = retryIr.overrides.length
          ? retryIr.overrides
              .map((o) => `${o.winner} 覆盖 ${o.overridden.join("、")}（${o.reason}）`)
              .join("；")
          : undefined;
        const outcome = await client!.generateDirectionsWithAi(
          {
            mode: isVisual ? "visual" : "poster",
            visualTarget: gen.visualTarget,
            references: retryPhotos,
            allowedLayouts:
              gen.exploreDimension === "palette" || gen.exploreDimension === "texture"
                ? [curDir.artwork.layout]
                : retryLayouts,
            briefTitle: isVisual
              ? "无字视觉探索"
              : locked?.title || brief?.title || curDir.artwork.title,
            briefText: [isVisual ? instruction : brief?.text || curDir.artwork.sub, adjustment].filter(Boolean).join("\n"),
            idea: isVisual ? "" : brief?.idea || curDir.artwork.idea || "换个比喻",
            note: isVisual
              ? "探索另一种视觉处理，禁止新增文字"
              : withExplorationSettings(
                  [gen.exploreDimension && gen.exploreDimension !== "smart"
                    ? gen.note || ""
                    : `${gen.note || ""}（请给出与「${curDir.concept}」明显不同的新构思）`,
                    collected.data.dnaInstruction].filter(Boolean).join("\n"),
                  gen,
                ),
            moodTags: uniqueMoodTags,
            paletteName: retryIr.palette?.name || pal?.name || "定制色系",
            paletteColors: retryIr.palette?.colors,
            lockedColorIndices: retryLockedColorIndices?.length ? retryLockedColorIndices : undefined,
            paletteOverride: retryIr.palette?.explicitOverride,
            designIrSummary: retryDesignIrSummary,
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
        if (!aiConfig.enabled || !model) return finishRetry("平台生图暂不可用，已保留原图");
        const retryRefs = retryPhotos.filter((p) => p.image !== img && p.scope !== SWATCH_SCOPE);
        const retryStyleHash = retryRefs.length
          ? client!.computeStyleSourceHash(retryRefs.map((r) => r.image))
          : "";
        const job = styleTransferJob({
          photos: retryPhotos,
          img,
          instruction,
          scope,
          brief,
          gen,
          pal,
          style,
          references: collected.data.references,
          colorRef: colorAsset,
          moodTags: uniqueMoodTags,
          styleDna: collected.data.styleCache?.styleDna?.sourceHash === retryStyleHash ? collected.data.styleCache.styleDna : undefined,
          multiImageSupported: client!.supportsMultiImageInput(aiConfig),
          isModel3dSource,
          mainAssetNode: main,
        });
        const image = await client!.generateImageWithAi(
          [explorationImagePrompt(collected.data, gen, job, promptSlot, nextTreat, (curDir.version ?? 1) + 1), adjustment].filter(Boolean).join("\n"),
          aiConfig,
          img,
          signal,
          {
            requireSource:
              requiresSource ||
              curDir.artwork.visualTarget === "subject" ||
              curDir.artwork.visualTarget === "background",
            ratio: gen.ratio,
            frame: job.frame,
            styleImages: job.styleRefs,
            intent: job.intent,
          },
        );
        replacementSize = image.size;
        if (image.actualModel) model = image.actualModel;
        if (signal.aborted) return;
        if (!image.data)
          return finishRetry(
            formatGenerationFailure(image.error || "未返回图像", {
              isCloud: Boolean(aiConfig.enabled),
              preservedPrevious: true,
            }).message,
          );
        if (image.data === img)
          return finishRetry("模型原样返回主图，已保留原方向");
        if (gen.directions?.some((d) => d.artwork.image === image.data))
          return finishRetry("模型返回了重复图片，已保留原方向");
        replacement = image.data;
        if (typeof document !== "undefined") {
          try {
            quality = await (await import("@core/imageQuality.ts")).checkQuality(
              replacement,
              img,
              signal,
              { ...job.qualityOptions, skipOcr: true },
            );
          } catch (e) {
            if (signal.aborted) return;
            return finishRetry((e as Error).message);
          }
          if (signal.aborted) return;
        }
      }

      const layKey = planLayouts(retryLayouts, 1, aiPick ? [aiPick] : null)[0]!;
      const scene = replacement ? sceneDirection(collected.data, gen, promptSlot) : undefined;
      const info = scene ?? (isVisual ? VISUAL_TREATMENT_INFO[nextTreat] : CONCEPT_INFO[layKey]);
      const baseColors = pal?.colors?.length ? pal.colors : curDir.artwork.colors;
      const proposed: DirectionItem = {
        locks: directionLocks(brief, pal),
        id: `retry-${genNodeId}-${dirIdx}-${Date.now()}`,
        label: curDir.label,
        concept:
          (!isVisual && (!aiPick?.layout || aiPick.layout === layKey)
            ? aiPick?.concept
            : isVisual
              ? aiPick?.concept
              : undefined) || (isVisual && replacement ? "" : `${info.name} · 新版`),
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
          typography: gen.typography ?? curDir.artwork.typography,
          fontPersonality: isVisual ? undefined : collected.data.dnaFont ?? curDir.artwork.fontPersonality,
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

      if (!isVisual && !pal?.colors?.length) {
        const scheme = inferSemanticPalette([brief?.title, brief?.text, gen.note, gen.avoid && "避免：" + gen.avoid]
          .filter(Boolean).join("\n"));
        if (scheme.priority === "explicit") proposed.locks = { ...proposed.locks, posterThemes: scheme.themes };
      }
      const nextDir = applyPosterThemes(gen, constrainDirection(gen, proposed, curDir, dirIdx, !aiPick), dirIdx);
      const remaining = (gen.lastRunMeta?.missingSlots ?? []).filter(i => !missing || i !== dirIdx);
      const insertAt = dirIdx - remaining.filter(i => i < dirIdx).length;
      const completed = [...(gen.directions ?? [])];
      if (missing) completed.splice(insertAt, 0, nextDir);
      else completed[dirIdx] = nextDir;
      const remap = (i?: number) => missing && i != null && i >= insertAt ? i + 1 : i;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === genNodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  status: "ready",
                  directions: assignLayoutVariants(n, completed, missing ? insertAt : dirIdx),
                  keepIdx: remap(n.keepIdx),
                  borrowIdx: remap(n.borrowIdx),
                  lastRunMeta: n.lastRunMeta && {
                    ...n.lastRunMeta,
                    ...(aiConfig.platform && aiConfig.enabled
                      ? { engine: "ai" as const, model: directImage ? model : aiConfig.model }
                      : {}),
                    missingSlots: remaining,
                    error: [...remaining.map(i => directionLabel(i) + " 未完成"),
                      ...completed.map(d => d.error).filter(Boolean)].join("，") || undefined,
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

    runExplore: async (nodeId, trigger = "request", pending) => {
      const automatic = trigger === "automatic";
      const localPreview = trigger === "local-preview";
      const { nodes: currentNodes, edges: currentEdges, aiConfig: initialBase } = get();
      const nodes = pending?.nodes ?? currentNodes;
      const edges = pending?.edges ?? currentEdges;
      const gen = nodes.find((n) => n.id === nodeId);
      if (!gen || gen.kind !== "generate" || (automatic && initialBase.enabled)) return;
      if (gen.disabled) return notify("请先启用该探索节点");
      if (gen.status === "running") return;
      if (gen.exploreView === "matrix") {
        if (!automatic) notify("请在变量矩阵中选择要生成的格子");
        return;
      }
      if (gen.branchBase) return refreshBranch(gen, automatic);
      if (gen.sourceRef?.kind === "generate")
        return failRun(gen.id, "原始版本不可用，请从具体方向重新创建分支");
      if (automatic && gen.directions?.some((d) => d.artwork.isAiGeneratedImage)) return;

      const signal = begin(nodeId);
      if (
        !automatic && !localPreview &&
        typeof document !== "undefined" &&
        get().serviceMode === "smart" &&
        !get().service &&
        !initialBase.enabled
      ) {
        await get().refreshPlatform();
        if (signal.aborted) return;
      }
      const base = localPreview
        ? { ...initialBase, enabled: false, platform: undefined }
        : get().aiConfig;
      // Validation happens before a run. Keep the last result and its metadata intact.
      const rejectInput = (reason: string, offerRetry = false) => {
        jobs.delete(nodeId);
        if (automatic) return;
        pending?.onRejected?.(reason);
        notify(reason, offerRetry
          ? { label: "重新连接平台", onClick: get().reconnectPlatform }
          : undefined);
      };

      const quantity = directionPlan(gen, base);
      if (quantity.error) return rejectInput(quantity.error);

      // Stage 1: L1 + L2 Hybrid Intent Resolution & Upstream Input Collection
      // Skip slow remote L2 intent classification when the node already has an explicit/resolved mode (e.g. re-explore).
      let effectiveGen = gen;
      if (base.enabled && base.platform?.agentPlan && !gen.imageTask && !gen.mode) {
        const preUpstream = collectUpstreamNodes(nodes, edges, gen.id);
        const preBrief = explorationBrief(preUpstream.find((n) => n.kind === "brief"));
        const rawIntentText = [preBrief?.title, preBrief?.text, gen.note].filter(Boolean).join(" ").trim();
        const hasLockedPosterFacts = Boolean(
          preBrief?.lockedFacts && Object.values(preBrief.lockedFacts).some((v) => v?.trim()),
        );
        if (rawIntentText && !hasLockedPosterFacts && isAmbiguousIntent(rawIntentText)) {
          const hasUpstreamImage = preUpstream.some(
            (n) => !n.disabled && ((n.kind === "asset" && n.image) || (n.kind === "style" && n.images?.length) ||
              (n.kind === "mix" && n.artwork?.image && !n.stale)),
          );
          const l2 = await classifyIntentWithPlatform(rawIntentText, hasUpstreamImage, signal);
          if (signal.aborted) return;
          if (!l2.fallback && l2.mode) {
            effectiveGen = {
              ...gen,
              mode: l2.mode,
              ...(l2.mode === "visual" &&
              l2.scope &&
              l2.scope !== "both" &&
              (!gen.visualTarget || gen.visualTarget === "auto")
                ? { visualTarget: l2.scope }
                : {}),
            };
          }
        }
      }
      const collected = collectExploreInputs(nodes, edges, effectiveGen, fileReads);
      if (!collected.ok) return rejectInput(collected.error);
      const inputs = collected.data;
      const { isVisual, img, instruction, count, resolvedMode, brief } = inputs;

      let run;
      try {
        run = exploreRequest(base, inputs, gen);
      } catch (e) {
        return rejectInput((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      const serviceError = !localPreview && get().serviceMode === "smart" && get().serviceError;
      if (isVisual && gen.frameMode === "extend" && !aiConfig.enabled)
        return rejectInput(serviceError || "平台扩图服务暂不可用，请稍后重试", true);

      const modelRes = resolveVisualModel(aiConfig, gen, isVisual, img, instruction, {
        requireInstruction: true,
      });
      if (!modelRes.ok) return rejectInput(serviceError || modelRes.error, true);
      let model = modelRes.model;

      if (
        isVisual &&
        !aiConfig.enabled &&
        (!img || gen.directions?.some((d) => d.artwork.isAiGeneratedImage))
      ) {
        if (serviceError && (img || /登录|令牌|验签|JWKS|内测邀请/.test(serviceError))) {
          return rejectInput(serviceError + (img ? "。已保留原图" : ""), true);
        }
        return rejectInput(
          !img
            ? "平台生图暂不可用，本机预览需要主图。"
            : "平台生图暂不可用，已保留原图。",
          true,
        );
      }

      // Stage 2: Budget & consent approval
      const approvedPhotos =
        aiConfig.enabled && typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label ||
                aiConfig.model + (isVisual && model ? " + " + model + " × " + count : ""),
              run.cost,
              {
                title: isVisual ? (gen.frameMode === "extend" ? "AI 扩图" : "视觉探索") : "海报设计",
                description: `生成 ${count} 个${isVisual ? "视觉" : "海报"}方向`,
                // A canvas click is consent for this run only. Still check login and credits.
                alreadyConfirmed: trigger === "start" && !pending && base === initialBase && effectiveGen === gen,
                fullImage: directImage,
                attachment: brief?.document?.status === "ready" ? brief.document.name : undefined,
                breakdown: run.breakdown,
                imageNotice: run.imageNotice,
              },
            )
          : run.photos;
      if (!approvedPhotos) {
        if (!signal.aborted) {
          jobs.delete(nodeId);
          pending?.onRejected?.("已取消本次生成。");
        }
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

      if (!automatic) trackEvent("generate_start", { meta: { mode: resolvedMode } });
      const t0 = performance.now();
      clearStreaming(nodeId);
      const setRunStatus = (msg: string) => {
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId ? { ...n, status: "running", mode: resolvedMode, runMessage: msg } : n,
          ),
        }));
      };
      setRunStatus(aiConfig.enabled ? "正在理解你的设计需求…" : "正在使用本地引擎生成方向…");

      let client;
      if (aiConfig.enabled) {
        try {
          client = loadedModelClient ?? (await loadModelClient());
        } catch (error) {
          if (!signal.aborted) return failRun(nodeId, (error as Error).message);
          return;
        }
        if (signal.aborted) return;
      }

      // Stage 3: Direction planning
      const requestedTarget: VisualTarget = effectiveGen.visualTarget || "auto";
      let aiDirs = null;
      let aiError: string | undefined;
      const skipVisualPlanner = shouldSkipVisualPlanner(
        directImage,
        isVisual,
        model,
        instruction,
        client,
        aiConfig,
      );
      if (aiConfig.enabled && !skipVisualPlanner) {
        const planRes = await planDirectionsStage({
          client: client!,
          aiConfig,
          gen: effectiveGen,
          inputs,
          approvedPhotos,
          requestedTarget,
          signal,
          setRunStatus,
        });
        if (signal.aborted) return;
        aiDirs = planRes.aiDirs;
        aiError = planRes.aiError;
      }
      if (aiError) return failRun(nodeId, aiError);

      // Stage 4 & 5: Image generation + Style DNA + Quality inspection
      const styles = treatments(count, aiDirs);
      let heroWarning: string | undefined;
      let styleWarning: string | undefined;
      let sizes: ([number, number] | undefined)[] = [];
      let generatedImages: Array<string | null> = Array.from({ length: count }, () => null);
      let imageErrors: (string | undefined)[] = [];
      let reports: (QualityReport | undefined)[] = [];
      let smartCompositions: Array<SmartCompositionAnalysis | null> = [];

      if (isVisual && aiConfig.enabled && model && (aiDirs || skipVisualPlanner) && !aiError) {
        const renderRes = await renderAndInspectImagesStage({
          client: client!,
          aiConfig,
          gen: effectiveGen,
          inputs,
          approvedPhotos,
          directImage,
          model,
          styles,
          signal,
          setRunStatus,
          onWarning: (message) => { styleWarning = message; },
          onStyleDnaUpdate: (styleId, dna) => {
            set((s) => ({
              nodes: s.nodes.map((n) => (n.id === styleId ? { ...n, styleDna: dna } : n)),
            }));
          },
          onImageReady: (index, dataUrl) => {
            if (!signal.aborted) setStreamingImage(nodeId, index, dataUrl);
          },
        });
        if (renderRes.aborted || signal.aborted) return;
        if (renderRes.failedError) return failRun(nodeId, renderRes.failedError);
        model = renderRes.model;
        generatedImages = renderRes.generatedImages;
        sizes = renderRes.sizes;
        imageErrors = renderRes.imageErrors;
        reports = renderRes.reports;
        aiError = renderRes.aiError;
      } else if (!isVisual && aiConfig.enabled && !img && !aiError && client) {
        // Bridge AI Hero Visual + Editable Poster Typography:
        // When cloud image generation is available and no photo was uploaded, generate text-free AI hero
        // visuals and compose crisp, editable poster typography on top using content-aware quiet-zone analysis.
        const heroConfig = configForTask(aiConfig, "generate");
        const canGenPosterHero = Boolean(
          heroConfig.platform?.routes.generate || (!aiConfig.platform && aiConfig.textImageModel?.trim()),
        );
        if (canGenPosterHero) {
          setRunStatus(`正在生成 ${count} 张 AI 海报主视觉并智能排版…`);
          const assignedLayouts = planLayouts(inputs.layoutSequence, count, aiDirs);
          const heroPrompts = Array.from({ length: count }, (_, i) =>
            buildPosterHeroPrompt({
              title: inputs.title,
              sub: inputs.sub,
              idea: aiDirs?.[i]?.idea || inputs.idea,
              concept: aiDirs?.[i]?.concept,
              paletteName: inputs.pal?.name || inputs.semanticPalette?.name,
              paletteColors: inputs.baseColors,
              moodTags: inputs.uniqueMoodTags,
              visualDnaInstruction: inputs.visualDnaInstruction,
              layout: assignedLayouts[i] ?? "hero",
              variantIndex: i,
            }),
          );
          try {
            const heroResults = await client.generateImages(heroPrompts, heroConfig, undefined, signal, {
              requireSource: false,
              ratio: inputs.ratio,
              frame: "crop",
              onImageReady: (index, res) => {
                if (!signal.aborted && res.data) setStreamingImage(nodeId, index, res.data);
              },
            });
            if (signal.aborted) return;
            generatedImages = Array.from({ length: count }, (_, i) => heroResults[i]?.data ?? null);
            const missing = generatedImages.flatMap((image, i) => image ? [] : [i]);
            if (missing.length) {
              const reasons = [...new Set(missing.map((i) => heroResults[i]?.error || "未返回图片"))];
              heroWarning = `AI 主视觉成功 ${count - missing.length}/${count} 张，方向 ${missing.map(directionLabel).join("、")} 已使用本机图形（${reasons.join("，")}）`;
            }
          } catch (error) {
            if (signal.aborted) return;
            heroWarning = `AI 主视觉成功 0/${count} 张，全部方向已使用本机图形（${error instanceof Error ? error.message : "生成失败"}）`;
          }
          if (heroWarning) aiError = heroWarning;
        }
      }

      // Content-aware smart layout & crop analysis for poster mode (both uploaded photos & AI hero visuals)
      if (!isVisual && typeof document !== "undefined") {
        const posterImgs = Array.from({ length: count }, (_, i) => generatedImages[i] || img || null);
        if (posterImgs.some(Boolean)) {
          smartCompositions = await Promise.all(
            posterImgs.map((src) => (src ? analyzeImageComposition(src) : Promise.resolve(null))),
          );
          if (signal.aborted) return;
        }
      }

      // Stage 6: Build directions & commit version
      const latencyMs = Math.round(performance.now() - t0);
      const { newDirs, usedImageGen, sourceLabel, lastRunMeta } = buildExploreDirections({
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
      });

      if (signal.aborted) return;
      jobs.delete(nodeId);
      clearStreaming(nodeId);
      set((s) => ({
        ...(automatic ? {} : pushHistory(gen)),
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  mode: resolvedMode,
                  ratio: n.ratio,
                  directions: newDirs,
                  directionCount: n.directionCount ?? count,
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
        ...(!automatic ? focusNodePatch(s.lastAddedNode, nodeId) : {}),
      }));

      if (!automatic) {
        trackEvent("generate_success", {
          meta: { mode: resolvedMode, count: newDirs.length, cloud: Boolean(aiDirs || usedImageGen) },
        });
      }
      if (styleWarning && !imageErrors.length) {
        notify(styleWarning);
      } else if (heroWarning) {
        notify(heroWarning);
      } else if (!isVisual && inputs.semanticPalette?.notice && !imageErrors.length) {
        notify(inputs.semanticPalette.notice);
      } else if (!automatic || imageErrors.length) {
        notify(
          imageErrors.length
            ? `部分方向未完成，未生成的方向保留可用旧稿（${aiError}）`
            : isVisual && !usedImageGen
              ? inputs.scope === "background"
                ? aiConfig.enabled
                  ? "平台图片编辑暂不可用，当前为本机预览"
                  : "平台生图暂不可用，当前仅为本机预览"
                : aiConfig.enabled
                  ? "平台生图暂不可用，当前为本机滤镜预览"
                  : "已生成本机滤镜预览，未调用图片模型"
              : aiDirs || usedImageGen
                ? `AI 模型（${usedImageGen ? model : aiConfig.model}）已生成 ${count} 个差异化方向${run.cost ? `（本次上限 ${run.cost} 积分，以用量明细为准）` : ""}`
                : `已生成 ${count} 个本地排版方向，未调用图片模型`,
        );
      }
    },

    runMix: async (nodeId) => {
      const project = get().projectId;
      if (
        typeof document !== "undefined" &&
        get().serviceMode === "smart" &&
        !get().aiConfig.enabled
      ) {
        await get().refreshPlatform();
        if (project !== get().projectId) return;
      }
      const { nodes, edges, aiConfig: base } = get();
      const mix = nodes.find((n) => n.id === nodeId);
      if (!mix || mix.kind !== "mix" || mix.status === "running" || jobs.has(nodeId)) return;
      if (mix.disabled) return notify("请先启用该混搭节点");

      const candidates = collectMixCandidates(nodes, edges, nodeId);
      const mixOptions = {
        explicitProtectionMode: mix.productProtectionMode,
        explicitSubjectProtection: mix.subjectProtection,
        geneBindings: mix.geneBindings,
        breedConfig: mix.breedConfig,
      };
      let spec;
      try {
        spec = buildMixGenerationSpec(candidates, mix.mixPicks, mix.note, mixOptions);
      } catch (error) {
        return failRun(nodeId, error instanceof Error ? error.message : "无法读取混搭来源");
      }
      const dnaError = dnaInputError(nodes, edges, nodeId, spec.isVisual);
      if (dnaError) return notify(dnaError);
      if (!spec.fallbackArtwork) return notify(spec.reason);
      trackEvent("mix_start", { meta: { cloud: Boolean(base.enabled) } });

      const primaryProductNode = nodes.find(
        (n) =>
          !n.disabled &&
          n.kind === "asset" &&
          (n.role === "作为主图" || n.role === "已有原稿") &&
          spec.resolved.image === `asset:${n.id}`,
      );
      const confirmedCutout =
        spec.productPolicy.executionMethod === "local_composite" &&
        primaryProductNode?.productMask?.confirmed &&
        primaryProductNode.productMask.foregroundCutout
          ? primaryProductNode.productMask.foregroundCutout
          : undefined;
      const useLocalComposite = Boolean(confirmedCutout);

      const signal = begin(nodeId);
      const photos = useLocalComposite
        ? [...spec.styleImages]
        : [
            ...(spec.sourceImage
              ? [{ image: spec.sourceImage, scope: "混搭构图主图", required: true }]
              : []),
            ...spec.styleImages,
          ];
      let run;
      try {
        run = canvasRequest(
          base,
          photos,
          true,
          useLocalComposite ? undefined : spec.sourceImage,
          false,
          1,
        );
      } catch (e) {
        return failRun(nodeId, (e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;

      if (!aiConfig.enabled) {
        return failRun(nodeId, get().serviceError || "平台生图暂不可用，未生成融合图");
      }

      const modelRes = resolveVisualModel(
        aiConfig, mix, true, useLocalComposite ? undefined : spec.sourceImage, spec.prompt,
      );
      if (!modelRes.ok) return failRun(nodeId, modelRes.error);
      const model = modelRes.model;
      if (!model) {
        return failRun(nodeId, "平台图片模型暂不可用，请稍后重试");
      }

      const approvedPhotos =
        typeof document !== "undefined"
          ? await approve(
              run.photos,
              signal,
              run.label || `${model} · 混搭融合 × 1`,
              run.cost,
              {
                title: "混搭融合",
                description: "融合所选素材，生成 1 张图片",
                fullImage: directImage,
                breakdown: run.breakdown,
                imageNotice: run.imageNotice,
              },
            )
          : run.photos;
      if (!approvedPhotos) {
        if (!signal.aborted) jobs.delete(nodeId);
        return;
      }
      if (signal.aborted) return;

      const t0 = performance.now();
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, status: "running", runMessage: "正在生成融合图…" }
            : n,
        ),
      }));

      let client;
      try {
        client = loadedModelClient ?? (await loadModelClient());
      } catch (error) {
        if (!signal.aborted) return failRun(nodeId, (error as Error).message);
        return;
      }
      if (signal.aborted) return;

      let finalImage: string;
      let finalSize: [number, number] | undefined;
      let actualModel: string | undefined;
      let productVerification: ProductVerificationReport | undefined;
      try {
        const multiImageSupported =
          !useLocalComposite && !!spec.sourceImage && client.supportsMultiImageInput(aiConfig);
        const styleRefs = multiImageSupported
          ? approvedPhotos.filter((p) => p.image !== spec.sourceImage)
          : [];
        // Re-index references after consent. An omitted photo must not leave a
        // dangling Image 2 or make a remaining swatch refer to the wrong input.
        const finalSpec = multiImageSupported && styleRefs.length === spec.styleImages.length
          ? spec
          : buildMixGenerationSpec(candidates, mix.mixPicks, mix.note, {
              ...mixOptions,
              multiImageSupported,
              approvedReferences: styleRefs.map((ref) => ref.image),
              backgroundOnly: useLocalComposite,
            });
        const promptToSend = useLocalComposite
          ? buildEmptyScenePrompt(finalSpec.prompt)
          : finalSpec.prompt;
        const imageRes = await client.generateImageWithAi(
          promptToSend,
          aiConfig,
          useLocalComposite ? undefined : spec.sourceImage,
          signal,
          {
            ratio: spec.ratio,
            acceptNewFrame: true,
            frame: !useLocalComposite && spec.sourceImage ? "original" : "crop",
            styleImages: styleRefs,
            intent: "page_style",
          },
        );
        if (signal.aborted) return;
        if (!imageRes.data) {
          return failRun(nodeId, imageRes.error || "混搭融合生图失败，请重试");
        }

        finalImage = imageRes.data;
        finalSize = imageRes.size;
        actualModel = imageRes.actualModel;
        if (useLocalComposite && confirmedCutout && typeof document !== "undefined") {
          const composited = await compositeProductOnCanvas(imageRes.data, confirmedCutout);
          if (signal.aborted) return;
          finalImage = composited.dataUrl;
          finalSize = [composited.width, composited.height];
          productVerification = composited.report;
        }
      } catch (error) {
        if (!signal.aborted) {
          return failRun(
            nodeId,
            error instanceof Error && error.message ? error.message : "混搭融合生图失败，请重试",
          );
        }
        return;
      }

      const latencyMs = Math.round(performance.now() - t0);
      const fusedArtwork = {
        ...spec.fallbackArtwork,
        image: finalImage,
        nativeSize: finalSize,
        isAiGeneratedImage: true,
        productVerification,
        iconColorMode: undefined,
        iconTint: undefined,
      };

      jobs.delete(nodeId);
      trackEvent("mix_complete", { meta: { cloud: true } });
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                artwork: fusedArtwork,
                reason: spec.reason,
                lastRunInputSignature: spec.inputSignature,
                status: "ready",
                stale: false,
                runMessage: undefined,
                lastRunMeta: {
                  engine: "ai",
                  model: actualModel || model,
                  imageModel: actualModel || model,
                  usedImageGen: true,
                  latencyMs,
                },
              }
            : n,
        ),
        ...focusNodePatch(s.lastAddedNode, nodeId),
      }));
      notify("混搭融合新图已生成！可直接导出 PNG 或转入精修编辑");
    },
  };
}

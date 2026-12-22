/**
 * Cloud Product-Scene Matrix Scheduler & Actions (Formo P1.1).
 *
 * - Users freely choose how many cells to run (1 cell, a row, a col, or all cells).
 * - Already-completed cells with matching `inputSignature` are reused at 0 cost.
 * - Single unified quote/consent dialog before any network call; cancelling sends 0 requests.
 * - Concurrency pool (1 in managed platform mode to respect personal concurrency=1, 2 in BYOK).
 * - Stopping aborts immediately and prevents queued cells from firing.
 * - Single-cell failures preserve all sibling results and allow quoting & retrying only that 1 cell.
 * - Race-safe commit (`runId + cellId + inputSignature`) prevents late responses overwriting edits.
 */

import type { ActionContext, CanvasState } from "./canvasState.ts";
import { dnaInputError } from "@core/designDeconstruct.ts";
import { buildMatrixFixedBase, collectUpstreamNodes, inputConflict } from "./graphHelpers.ts";
import { canvasRequest, resolveVisualModel } from "./explorationPipeline.ts";
import { loadModelClient } from "./loadModelClient.ts";
import { buildSwatchReference, describePalette } from "@core/paletteSwatch.ts";
import { supportsMultiImageModel } from "@core/ai/providerAdapters.ts";
import { fetchExplorationJobStatus, multiImageEdit } from "@core/platform.ts";
import {
  buildEmptyScenePrompt,
  compositeProductOnCanvas,
  type ProductVerificationReport,
} from "@core/productComposite.ts";
import {
  resolveProductPolicy,
  type ResolvedProductPolicy,
} from "@core/productProtection.ts";
import {
  commitMatrixCellResult,
  compileMatrixCells,
  type CompiledMatrixCell,
  type MatrixCellResultRef,
  type MatrixFixedBase,
  type VariationMatrixConfig,
} from "@core/variationMatrix.ts";
import { safeRandomUUID } from "@core/uuid.ts";
import { trackEvent } from "@core/telemetry.ts";

export interface MatrixRunPlan {
  selectedCells: CompiledMatrixCell[];
  reusedCells: CompiledMatrixCell[];
  runnableCells: CompiledMatrixCell[];
}

/**
 * Pure planner: partitions target cells into reused (done + matching signature) vs runnable.
 */
export function planMatrixRun(
  matrix: VariationMatrixConfig,
  fixedBase: MatrixFixedBase,
  targetCellIds?: string[],
  options?: { forceRegenerate?: boolean },
): MatrixRunPlan {
  const compiled = compileMatrixCells(matrix, fixedBase);
  const idSet = new Set(targetCellIds ?? matrix.selectedCellIds);
  const selectedCells = compiled.filter((c) => idSet.has(c.cellId));
  const reusedCells: CompiledMatrixCell[] = [];
  const runnableCells: CompiledMatrixCell[] = [];

  for (const cell of selectedCells) {
    const canReuse =
      !options?.forceRegenerate &&
      cell.status === "done" &&
      cell.result?.inputSignature === cell.inputSignature;
    if (canReuse) {
      reusedCells.push(cell);
    } else {
      runnableCells.push(cell);
    }
  }

  return { selectedCells, reusedCells, runnableCells };
}

/**
 * Builds the generation prompt for a single matrix cell, respecting product protection policy.
 */
export function buildMatrixCellPrompt(
  cell: CompiledMatrixCell,
  fixedBase: MatrixFixedBase,
  policy: ResolvedProductPolicy,
): string {
  const parts: string[] = [];
  const palVal =
    cell.rowValue.colors?.length || cell.rowValue.bg
      ? cell.rowValue
      : cell.colValue.colors?.length || cell.colValue.bg
        ? cell.colValue
        : undefined;
  const sceneVal =
    cell.colValue.scenePrompt || cell.colValue.scenePreset
      ? cell.colValue
      : cell.rowValue.scenePrompt || cell.rowValue.scenePreset
        ? cell.rowValue
        : undefined;
  const lightVal =
    cell.rowValue.lightingDesc
      ? cell.rowValue
      : cell.colValue.lightingDesc
        ? cell.colValue
        : undefined;

  if (sceneVal?.scenePrompt) {
    parts.push(`Scene environment (${sceneVal.label}): ${sceneVal.scenePrompt}.`);
  }
  if (palVal?.colors?.length) {
    const colorDesc = describePalette(palVal.colors).join(", ");
    parts.push(
      policy.protectProductSubject
        ? `Environment color palette (${palVal.label}): apply ${colorDesc} ONLY to backdrop, tabletop, and ambient light; never tint the product.`
        : `Color palette (${palVal.label}): ${colorDesc}.`,
    );
  }
  if (lightVal?.lightingDesc) {
    parts.push(`Lighting direction: ${lightVal.lightingDesc}.`);
  }
  if (fixedBase.dnaInstruction) {
    parts.push("Use the following constraints in preference to incidental scene styling.", fixedBase.dnaInstruction);
  }
  parts.push("High-craft commercial product photography. Do not add any text, letters, logos, or watermarks.");

  const basePrompt = parts.join(" ");
  if (policy.executionMethod === "local_composite") {
    return buildEmptyScenePrompt(basePrompt);
  }
  if (policy.executionMethod === "ai_product_swap" && fixedBase.baseImage) {
    return `STRICT PRODUCT PRESERVATION: Preserve the exact product from Image 1 pixel-faithfully (silhouette, proportions, packaging, label/blank surface, and original product colors). Redraw ONLY the surrounding scene and realistic contact shadows. ${basePrompt}`;
  }
  return basePrompt;
}

/**
 * Pure concurrency-limited queue runner with immediate abort handling and per-item fault isolation.
 */
export async function runMatrixQueue<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<{ started: number; aborted: boolean }> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  let cursor = 0;
  let started = 0;

  async function runWorker() {
    while (cursor < items.length) {
      if (signal?.aborted) return;
      const idx = cursor++;
      const item = items[idx]!;
      started++;
      await worker(item, idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return { started, aborted: Boolean(signal?.aborted) };
}

type MatrixActions = Pick<
  CanvasState,
  "runMatrixCells" | "retryMatrixCell" | "reconcileMatrixPendingCells"
>;

async function matrixArtwork(
  cell: CompiledMatrixCell,
  image: string,
  size?: [number, number],
  cutout?: string,
) {
  let verification: ProductVerificationReport | undefined;
  if (cutout && typeof document !== "undefined") {
    const comp = await compositeProductOnCanvas(image, cutout);
    image = comp.dataUrl;
    size = [comp.width, comp.height];
    verification = comp.report;
  }
  return {
    artwork: { ...cell.previewArtwork, image, nativeSize: size, isAiGeneratedImage: true, productVerification: verification },
    status: verification && verification.status !== "verified" ? ("review" as const) : ("done" as const),
  };
}

export function createMatrixActions(context: ActionContext): MatrixActions {
  const { get, set, pushHistory, notify, begin, jobs, approve } = context;

  const checking = new Set<string>();
  const patchCellState = (
    genNodeId: number,
    cellId: string,
    updater: (prev: MatrixCellResultRef | undefined) => MatrixCellResultRef,
  ) => {
    set((s) => ({
      nodes: s.nodes.map((n) => {
        if (n.id !== genNodeId || !n.matrix) return n;
        return {
          ...n,
          matrix: {
            ...n.matrix,
            results: {
              ...n.matrix.results,
              [cellId]: updater(n.matrix.results[cellId]),
            },
          },
        };
      }),
    }));
  };

  return {
    runMatrixCells: async (genNodeId, cellIds, options) => {
      const generation = context.getRevision();
      if (get().aiConfig.platform || (typeof document !== "undefined" && !get().aiConfig.enabled)) {
        await get().refreshPlatform();
      }
      if (context.getRevision() !== generation) return;
      const { nodes, edges, aiConfig: base } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      if (!gen?.matrix || gen.status === "running" || jobs.has(genNodeId)) return;
      if (gen.matrix.template !== "product_scene") return notify("海报排版使用本机预览，无需生成");
      if (gen.disabled) return notify("请先启用该探索节点");

      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const dnaError = dnaInputError(upstream, edges, genNodeId, true);
      if (dnaError) return notify(dnaError);
      const conflict = inputConflict(upstream, gen.upstreamDirectionLabel);
      if (conflict) return notify(conflict);
      const { fixedBase, mainAsset } = buildMatrixFixedBase(gen, upstream);
      if (!fixedBase.baseImage) return notify("请先连接一张商品主图或有底图的画稿");
      const plan = planMatrixRun(gen.matrix, fixedBase, cellIds, options);

      if (plan.selectedCells.some((cell) => cell.status === "running" || cell.status === "queued")) {
        notify("正在核对上次任务，请稍后查看结果，未重复提交");
        return get().reconcileMatrixPendingCells(genNodeId);
      }
      if (plan.selectedCells.length === 0) {
        return notify("请先勾选至少一个矩阵格");
      }
      if (plan.runnableCells.length === 0) {
        return notify(`选中的 ${plan.reusedCells.length} 格均已完成且配置未变，已直接复用（0 消耗）`);
      }

      const policy = resolveProductPolicy({
        mainAsset: mainAsset
          ? {
              id: mainAsset.id,
              name: mainAsset.name,
              role: mainAsset.role,
              image: mainAsset.image,
              subjectProtection: mainAsset.subjectProtection,
              productProtectionMode: mainAsset.productProtectionMode,
              productMaskVersion: mainAsset.productMaskVersion,
            }
          : undefined,
        explicitMode: gen.productProtectionMode,
        explicitSubjectProtection: gen.subjectProtection,
        task: "matrix",
        hasSceneReference: true,
      });

      const confirmedCutout =
        policy.executionMethod === "local_composite" &&
        mainAsset?.productMask?.confirmed &&
        mainAsset.productMask.foregroundCutout
          ? mainAsset.productMask.foregroundCutout
          : undefined;
      const useLocalComposite = Boolean(confirmedCutout);

      const outboundPhotos =
        !useLocalComposite && fixedBase.baseImage
          ? [{ image: fixedBase.baseImage, scope: "商品主图", required: true }]
          : [];

      let run;
      try {
        run = canvasRequest(
          base,
          outboundPhotos,
          true,
          useLocalComposite ? undefined : fixedBase.baseImage,
          false,
          plan.runnableCells.length,
        );
      } catch (e) {
        return notify((e as Error).message);
      }
      const { cfg: aiConfig, directImage } = run;
      if (!aiConfig.enabled) {
        return notify("平台生图暂不可用，仍可免费查看本机矩阵预览");
      }

      const modelRes = resolveVisualModel(
        aiConfig,
        gen,
        true,
        useLocalComposite ? undefined : fixedBase.baseImage,
        "商品场景矩阵生成",
      );
      if (!modelRes.ok || !modelRes.model) {
        return notify(modelRes.ok ? "平台图片模型暂不可用，请稍后重试" : modelRes.error);
      }

      const signal = begin(genNodeId);
      const codesLabel = plan.runnableCells.map((c) => c.displayCode).join("、");
      const reuseSuffix =
        plan.reusedCells.length > 0 ? `（复用 ${plan.reusedCells.length} 格）` : "";

      // Build each distinct swatch before consent. The cell worker reuses those exact cards.
      const swatches = new Map<string, NonNullable<ReturnType<typeof buildSwatchReference>>>();
      const previews = [...run.photos];
      const multiImageSupported = aiConfig.platform ? Boolean(multiImageEdit(aiConfig.platform.routes.edit))
        : supportsMultiImageModel(aiConfig.baseUrl, aiConfig.imageModel);
      if (multiImageSupported && !useLocalComposite && fixedBase.baseImage) {
        const seen = new Set<string>();
        for (const cell of plan.runnableCells) {
          const value = cell.rowValue.colors?.length ? cell.rowValue : cell.colValue;
          if (!value.colors?.length) continue;
          const swatch = buildSwatchReference(value.colors, value.accent);
          if (!swatch) continue;
          swatches.set(cell.cellId, swatch);
          if (!seen.has(swatch.image)) previews.push(swatch);
          seen.add(swatch.image);
        }
      }
      const approvedPhotos =
        typeof document !== "undefined"
          ? await approve(
              previews,
              signal,
              run.label || `${modelRes.model} · 矩阵 ${codesLabel}（共 ${plan.runnableCells.length} 张）${reuseSuffix}`,
              run.cost,
              {
                title: "商品场景矩阵",
                description: plan.runnableCells.some((cell) => cell.status === "review")
                  ? "所选任务可能已结算，请先核对积分记录。继续会产生新的生成费用。"
                  : `生成 ${plan.runnableCells.length} 张场景图${reuseSuffix}`,
                fullImage: directImage,
                breakdown: run.breakdown,
              },
            )
          : previews;

      if (!approvedPhotos || signal.aborted) {
        if (!signal.aborted) jobs.delete(genNodeId);
        return;
      }

      let client;
      try {
        client = await loadModelClient();
      } catch (err) {
        jobs.delete(genNodeId);
        return notify(err instanceof Error ? err.message : "无法加载模型客户端");
      }
      if (signal.aborted) return;

      const runId = safeRandomUUID();
      trackEvent("generate_start", {
        meta: { matrix: true, count: plan.runnableCells.length, reused: plan.reusedCells.length },
      });

      // Mark runnable cells as queued in one undoable snapshot
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.matrix) return n;
          const nextResults = { ...n.matrix.results };
          for (const cell of plan.runnableCells) {
            const prev = nextResults[cell.cellId];
            nextResults[cell.cellId] = {
              cellId: cell.cellId,
              version: (prev?.version ?? 0) + 1,
              inputSignature: cell.inputSignature,
              backgroundSignature: cell.backgroundSignature,
              status: "queued",
              artwork: prev?.artwork,
              runId,
              requestId: aiConfig.platform ? safeRandomUUID() : undefined,
              composite: useLocalComposite,
            };
          }
          return {
            ...n,
            status: "running",
            runMessage: `矩阵排队中（${plan.runnableCells.length} 格）…`,
            matrix: { ...n.matrix, results: nextResults },
          };
        }),
      }));

      // Managed platform enforces personal concurrency = 1; BYOK allows up to 2 in-flight
      const concurrency = aiConfig.platform ? 1 : 2;
      let succeeded = 0;
      let failed = 0;
      let needsRecovery = false;

      await runMatrixQueue(
        plan.runnableCells,
        concurrency,
        async (cell) => {
          if (signal.aborted) return;
          const queued = get().nodes.find((n) => n.id === genNodeId)?.matrix?.results[cell.cellId];
          if (!queued || queued.runId !== runId) return;
          patchCellState(genNodeId, cell.cellId, () => ({ ...queued, status: "running" }));

          const prompt = buildMatrixCellPrompt(cell, fixedBase, policy);
          const swatch = swatches.get(cell.cellId);
          try {
            if (queued.requestId) await context.flushWorkspace();
            if (signal.aborted) return;
            const res = await client.generateImageWithAi(
              prompt,
              aiConfig,
              useLocalComposite ? undefined : fixedBase.baseImage,
              signal,
              {
                requestId: queued.requestId,
                ratio: fixedBase.ratio || "1:1",
                frame: !useLocalComposite && fixedBase.baseImage ? "original" : "crop",
                styleImages: swatch ? [swatch] : [],
                intent: "page_style",
              },
            );
            if (signal.aborted) return;
            if (!res.data) {
              // A lost response may still have been billed. Resolve via GET before offering retry.
              if (queued.requestId) {
                needsRecovery = true;
                patchCellState(genNodeId, cell.cellId, () => ({ ...queued, status: "running", error: res.error }));
                return;
              }
              throw new Error(res.error || "该格生图失败");
            }

            const result = await matrixArtwork(cell, res.data, res.size, confirmedCutout);
            if (signal.aborted) return;

            // Race-safe commit: re-check current compiled signature before writing
            set((s) => ({
              nodes: s.nodes.map((n) => {
                if (n.id !== genNodeId || !n.matrix) return n;
                const latestUpstream = collectUpstreamNodes(s.nodes, s.edges, genNodeId);
                const { fixedBase: latestBase } = buildMatrixFixedBase(n, latestUpstream);
                const latestCell = compileMatrixCells(n.matrix, latestBase).find(
                  (c) => c.cellId === cell.cellId,
                );
                if (!latestCell) return n;
                const prev = n.matrix.results[cell.cellId];
                if (prev?.runId !== runId || prev.version !== queued.version) return n;
                const updatedMatrix = commitMatrixCellResult(
                  n.matrix,
                  {
                    cellId: cell.cellId,
                    version: prev?.version ?? 1,
                    inputSignature: cell.inputSignature,
                    backgroundSignature: cell.backgroundSignature,
                    ...result,
                    runId,
                    requestId: prev?.requestId,
                  },
                  latestCell.inputSignature,
                );
                return { ...n, matrix: updatedMatrix };
              }),
            }));
            succeeded++;
          } catch (err) {
            if (signal.aborted) return;
            failed++;
            const msg = err instanceof Error ? err.message : "生成失败，可单独重试该格";
            patchCellState(genNodeId, cell.cellId, (prev) => ({
              cellId: cell.cellId,
              version: prev?.version ?? 1,
              inputSignature: cell.inputSignature,
              backgroundSignature: cell.backgroundSignature,
              status: "failed",
              artwork: prev?.artwork,
              error: msg,
              runId,
              requestId: prev?.requestId,
            }));
          }
        },
        signal,
      );

      // A cancelled task must not release a newer run or update a different project.
      if (generation !== context.getRevision() ||
          (jobs.has(genNodeId) && jobs.get(genNodeId)?.signal !== signal)) return;
      jobs.delete(genNodeId);
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.matrix) return n;
          const nextResults = { ...n.matrix.results };
          if (!Object.values(nextResults).some((r) => r.runId === runId)) return n;
          if (signal.aborted) {
            for (const [cid, ref] of Object.entries(nextResults)) {
              if (ref.runId === runId && (ref.status === "queued" || ref.status === "running")) {
                if (ref.artwork) {
                  nextResults[cid] = { ...ref, status: "stale" };
                } else {
                  delete nextResults[cid];
                }
              }
            }
          }
          return {
            ...n,
            status: "ready",
            runMessage: undefined,
            matrix: { ...n.matrix, results: nextResults },
          };
        }),
      }));

      if (signal.aborted) {
        notify(`已停止矩阵生成：已完成 ${succeeded} 格，未提交的剩余格子未扣费`);
      } else if (needsRecovery) {
        await get().reconcileMatrixPendingCells(genNodeId);
      } else if (failed > 0) {
        notify(`矩阵完成 ${succeeded} 格，${failed} 格失败（成功结果已保留，可单格重试）`);
      } else {
        notify(`矩阵生成完成：共 ${succeeded} 格${reuseSuffix}`);
      }
    },

    retryMatrixCell: async (genNodeId, cellId) => {
      await get().runMatrixCells(genNodeId, [cellId], { forceRegenerate: true });
    },

    reconcileMatrixPendingCells: async (genNodeId) => {
      const { nodes, projectId, aiConfig, service } = get();
      const generation = context.getRevision();
      const matrix = nodes.find((n) => n.id === genNodeId && n.kind === "generate")?.matrix;
      if (!matrix || jobs.has(genNodeId)) return;
      for (const ref of Object.values(matrix.results)) {
        if (ref.status !== "running" && ref.status !== "queued") continue;
        const key = [generation, projectId, genNodeId, ref.cellId, ref.requestId].join("/");
        if (checking.has(key)) continue;
        // Re-read after every await. Reused node IDs and edited inputs invalidate a pending write.
        const current = () => {
          const state = get();
          if (generation !== context.getRevision() || state.projectId !== projectId || jobs.has(genNodeId)) return;
          const node = state.nodes.find((n) => n.id === genNodeId);
          if (!node?.matrix || node.matrix.id !== matrix.id) return;
          const prev = node.matrix.results[ref.cellId];
          if (!prev || prev.version !== ref.version || prev.requestId !== ref.requestId ||
              prev.runId !== ref.runId || prev.status !== ref.status || prev.inputSignature !== ref.inputSignature) return;
          const upstream = collectUpstreamNodes(state.nodes, state.edges, genNodeId);
          const { fixedBase, mainAsset } = buildMatrixFixedBase(node, upstream);
          const cell = compileMatrixCells(node.matrix, fixedBase).find((c) => c.cellId === ref.cellId);
          return { cell, fixedBase, mainAsset };
        };
        const finish = (patch: Partial<MatrixCellResultRef>) => {
          const live = current();
          if (!live) return;
          const next = live.cell?.inputSignature === ref.inputSignature
            ? { ...ref, error: undefined, ...patch }
            : { ...ref, status: "stale" as const, error: "输入已改变，未应用旧任务" };
          patchCellState(genNodeId, ref.cellId, () => next);
        };
        if (!current()) continue;
        if (ref.status === "queued" || !ref.requestId) {
          finish({ status: "failed", error: ref.status === "queued" ? "刷新前尚未提交" : "本机任务已中断" });
          continue;
        }
        if (!aiConfig.platform || (service?.authRequired && !service.authenticated)) continue;
        checking.add(key);
        try {
          const { job, error } = await fetchExplorationJobStatus(ref.requestId);
          const live = current();
          if (!live) continue;
          if (error && !/^[\da-f-]{36}$/i.test(ref.requestId)) {
            finish({ status: "review", error });
            continue;
          }
          if (error || job?.status === "running" || job?.status === "queued") {
            if (error && ref.error !== error) notify(error + "，稍后自动核对，未重新生成");
            if (ref.error !== error) finish({ status: "running", error });
            continue;
          }
          if (job?.status === "cancelled" || job?.status === "failed") {
            finish({ status: "failed", error: ref.error || "上次任务未完成，未自动重试" });
            continue;
          }
          const item = job?.result?.items?.[0];
          if (!job || !["ready", "partial"].includes(job.status) || !item ||
              (job.id && job.id !== ref.requestId) ||
              (job.result?.requestId && job.result.requestId !== ref.requestId) ||
              (job.task && job.task !== (ref.composite ? "generate" : "edit"))) {
            finish({ status: "review", error: ref.error || "未取到上次结果，请核对积分记录后再生成" });
            continue;
          }
          if (!live.cell || live.cell.inputSignature !== ref.inputSignature) {
            finish({ status: "stale" });
            continue;
          }
          const cutout = ref.composite ? live.mainAsset?.productMask?.foregroundCutout : undefined;
          if (ref.composite && (!cutout || !live.mainAsset?.productMask?.confirmed)) {
            finish({ status: "stale", error: "商品蒙版已改变，未套用旧背景" });
            continue;
          }
          const client = await loadModelClient();
          const image = await client.decodeImageItem(item, cutout ? undefined : live.fixedBase.baseImage,
            { frame: cutout ? "crop" : "original", ratio: live.fixedBase.ratio || "1:1" });
          if (!image.data) throw new Error(image.error || "无法读取任务结果");
          finish(await matrixArtwork(live.cell, image.data, image.size, cutout));
        } catch (err) {
          finish({ status: "review", error: err instanceof Error ? err.message : "结果恢复失败，请核对积分记录" });
        } finally {
          checking.delete(key);
        }
      }
    },
  };
}

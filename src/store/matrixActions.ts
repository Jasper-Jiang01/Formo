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
import { collectUpstreamNodes, inputConflict } from "./graphHelpers.ts";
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
import type { CanvasNode } from "@core/types.ts";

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

function buildMatrixFixedBase(
  gen: CanvasNode,
  upstream: CanvasNode[],
): { fixedBase: MatrixFixedBase; mainAsset?: CanvasNode } {
  const mainAsset = upstream.find(
    (n) => n.kind === "asset" && (n.role === "作为主图" || n.role === "已有原稿"),
  );
  const editSrc = upstream.find((n) => n.kind === "edit" && n.artwork);
  const brief = upstream.find((n) => n.kind === "brief");
  const template = gen.matrix?.template ?? "product_scene";

  return {
    mainAsset,
    fixedBase: {
      mode: template === "poster_layout" ? "poster" : "visual",
      ratio:
        gen.ratio ||
        editSrc?.artwork?.ratio ||
        (template === "poster_layout" ? "3:4" : "1:1"),
      baseImage: mainAsset?.image || editSrc?.artwork?.image,
      productName: mainAsset?.name || editSrc?.name,
      productProtectionMode: mainAsset?.productProtectionMode,
      productMaskVersion: mainAsset?.productMaskVersion,
      title: brief?.lockedFacts?.title || brief?.title || editSrc?.artwork?.title,
      sub: brief?.text || editSrc?.artwork?.sub,
      badge: brief?.lockedFacts?.badge || editSrc?.artwork?.badge,
      cta: brief?.lockedFacts?.cta || editSrc?.artwork?.cta,
    },
  };
}

type MatrixActions = Pick<
  CanvasState,
  "runMatrixCells" | "retryMatrixCell" | "reconcileMatrixPendingCells"
>;

export function createMatrixActions(context: ActionContext): MatrixActions {
  const { get, set, pushHistory, notify, begin, jobs, approve } = context;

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
      if (get().aiConfig.platform || (typeof document !== "undefined" && !get().aiConfig.enabled)) {
        await get().refreshPlatform();
      }
      const { nodes, edges, aiConfig: base } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      if (!gen?.matrix) return;
      if (gen.disabled) return notify("请先启用该探索节点");

      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const conflict = inputConflict(upstream, gen.upstreamDirectionLabel);
      if (conflict) return notify(conflict);
      const { fixedBase, mainAsset } = buildMatrixFixedBase(gen, upstream);
      const plan = planMatrixRun(gen.matrix, fixedBase, cellIds, options);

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
                description: `生成 ${plan.runnableCells.length} 张场景图${reuseSuffix}`,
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
              requestId: safeRandomUUID(),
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

      await runMatrixQueue(
        plan.runnableCells,
        concurrency,
        async (cell) => {
          if (signal.aborted) return;
          patchCellState(genNodeId, cell.cellId, (prev) => ({
            cellId: cell.cellId,
            version: prev?.version ?? 1,
            inputSignature: cell.inputSignature,
            backgroundSignature: cell.backgroundSignature,
            status: "running",
            artwork: prev?.artwork,
            runId,
            requestId: prev?.requestId,
          }));

          const prompt = buildMatrixCellPrompt(cell, fixedBase, policy);
          const swatch = swatches.get(cell.cellId);
          try {
            const res = await client.generateImageWithAi(
              prompt,
              aiConfig,
              useLocalComposite ? undefined : fixedBase.baseImage,
              signal,
              {
                ratio: fixedBase.ratio || "1:1",
                frame: !useLocalComposite && fixedBase.baseImage ? "original" : "crop",
                styleImages: swatch ? [swatch] : [],
                intent: "page_style",
              },
            );
            if (signal.aborted) return;
            if (!res.data) {
              throw new Error(res.error || "该格生图失败");
            }

            let finalImg = res.data;
            let finalSize = res.size;
            let verification: ProductVerificationReport | undefined;
            if (useLocalComposite && confirmedCutout && typeof document !== "undefined") {
              const comp = await compositeProductOnCanvas(res.data, confirmedCutout);
              finalImg = comp.dataUrl;
              finalSize = [comp.width, comp.height];
              verification = comp.report;
            }

            const nextArtwork = {
              ...cell.previewArtwork,
              image: finalImg,
              nativeSize: finalSize,
              isAiGeneratedImage: true,
              productVerification: verification,
            };

            const nextStatus =
              verification && verification.status !== "verified" ? ("review" as const) : ("done" as const);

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
                const updatedMatrix = commitMatrixCellResult(
                  n.matrix,
                  {
                    cellId: cell.cellId,
                    version: prev?.version ?? 1,
                    inputSignature: cell.inputSignature,
                    backgroundSignature: cell.backgroundSignature,
                    status: nextStatus,
                    artwork: nextArtwork,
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

      // Clean up queued cells if user aborted mid-run
      jobs.delete(genNodeId);
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.matrix) return n;
          const nextResults = { ...n.matrix.results };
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
      const { nodes, aiConfig } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      if (!gen?.matrix) return;
      const pending = Object.values(gen.matrix.results).filter(
        (r) => r.status === "running" || r.status === "queued",
      );
      if (pending.length === 0) return;

      for (const ref of pending) {
        if (aiConfig.platform && ref.requestId) {
          const check = await fetchExplorationJobStatus(ref.requestId);
          if (check.found && check.job?.status === "ok") {
            patchCellState(genNodeId, ref.cellId, (prev) => ({
              ...(prev ?? ref),
              status: "review",
              error: "服务端已结算，请核对用量记录后决定是否重新生成",
            }));
            continue;
          }
        }
        patchCellState(genNodeId, ref.cellId, (prev) => ({
          ...(prev ?? ref),
          status: "failed",
          error: "状态待确认（刷新前任务中断，未自动重试以避免重复扣费）",
        }));
      }
    },
  };
}

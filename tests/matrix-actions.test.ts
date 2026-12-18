import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import { resolveProductPolicy } from "../src/core/productProtection.ts";
import {
  commitMatrixCellResult,
  compileMatrixCells,
  createDefaultMatrix,
  type MatrixFixedBase,
} from "../src/core/variationMatrix.ts";

const { buildMatrixCellPrompt, planMatrixRun, runMatrixQueue } = await import(
  "../src/store/matrixActions.ts"
);

const BOTTLE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("P1.1 #1: planMatrixRun 自动复用已完成同签名格，只为待生成格报价，单格重试仅报价 1 格", () => {
  const fixedBase: MatrixFixedBase = {
    mode: "visual",
    ratio: "1:1",
    baseImage: BOTTLE_IMG,
    productName: "无字琥珀精华瓶",
    productProtectionMode: "preserve_original",
    productMaskVersion: "mask-v1",
  };
  let matrix = createDefaultMatrix("product_scene", "mtx-p1");
  const cells = compileMatrixCells(matrix, fixedBase);
  const a3 = cells.find((c) => c.displayCode === "A3")!;
  const b1 = cells.find((c) => c.displayCode === "B1")!;

  // Mark B1 as already completed with current signature
  matrix = commitMatrixCellResult(
    matrix,
    {
      cellId: b1.cellId,
      version: 1,
      inputSignature: b1.inputSignature,
      backgroundSignature: b1.backgroundSignature,
      status: "done",
      artwork: b1.previewArtwork,
      runId: "r0",
    },
    b1.inputSignature,
  );

  // User selects all 6 cells -> B1 is reused (0 cost), 5 cells runnable
  const allPlan = planMatrixRun(
    matrix,
    fixedBase,
    cells.map((c) => c.cellId),
  );
  assert.equal(allPlan.selectedCells.length, 6);
  assert.equal(allPlan.reusedCells.length, 1);
  assert.equal(allPlan.reusedCells[0]!.cellId, b1.cellId);
  assert.equal(allPlan.runnableCells.length, 5);

  // User selects A3 + B1 -> only A3 is runnable
  const pairPlan = planMatrixRun(matrix, fixedBase, [a3.cellId, b1.cellId]);
  assert.equal(pairPlan.reusedCells.length, 1);
  assert.equal(pairPlan.runnableCells.length, 1);
  assert.equal(pairPlan.runnableCells[0]!.cellId, a3.cellId);

  // Force single-cell retry on B1 -> quotes ONLY 1 cell
  const retryPlan = planMatrixRun(matrix, fixedBase, [b1.cellId], { forceRegenerate: true });
  assert.equal(retryPlan.reusedCells.length, 0);
  assert.equal(retryPlan.runnableCells.length, 1);
  assert.equal(retryPlan.runnableCells[0]!.cellId, b1.cellId);
});

test("P1.1 #2: runMatrixQueue 严控并发上限、停止后立即截断未发队列且局部失败不连坐", async () => {
  let active = 0;
  let peak = 0;
  const completed: number[] = [];
  const failed: number[] = [];

  // 1. Concurrency cap = 2, with cell #2 failing and others succeeding
  await runMatrixQueue([1, 2, 3, 4, 5], 2, async (id) => {
    active++;
    if (active > peak) peak = active;
    await new Promise((r) => setTimeout(r, 8));
    active--;
    if (id === 2) {
      failed.push(id);
      return;
    }
    completed.push(id);
  });
  assert.ok(peak <= 2, `peak concurrency ${peak} exceeded limit 2`);
  assert.deepEqual(failed, [2]);
  assert.deepEqual(completed.sort(), [1, 3, 4, 5]);

  // 2. Abort mid-queue stops remaining cells from ever starting
  const ctrl = new AbortController();
  const startedIds: number[] = [];
  const res = await runMatrixQueue(
    [1, 2, 3, 4, 5, 6],
    2,
    async (id) => {
      startedIds.push(id);
      await new Promise((r) => setTimeout(r, 5));
      if (id === 1) ctrl.abort();
    },
    ctrl.signal,
  );
  assert.equal(res.aborted, true);
  assert.ok(
    startedIds.length < 6,
    `aborting on first cell must prevent remaining queued cells from firing, started=${startedIds.length}`,
  );
});

test("P1.1 #3: buildMatrixCellPrompt 按统一保护策略切换空场景合成、AI 尽量保留与创意改款", () => {
  const fixedBase: MatrixFixedBase = {
    mode: "visual",
    ratio: "1:1",
    baseImage: BOTTLE_IMG,
    productName: "无字琥珀精华瓶",
  };
  const matrix = createDefaultMatrix("product_scene", "mtx-prompt");
  const cell = compileMatrixCells(matrix, fixedBase)[0]!;

  const localPolicy = resolveProductPolicy({
    mainAsset: {
      name: "无字琥珀精华瓶",
      productProtectionMode: "preserve_original",
      productMaskVersion: "mask-v1",
    },
    task: "matrix",
  });
  const localPrompt = buildMatrixCellPrompt(cell, fixedBase, localPolicy);
  assert.match(localPrompt, /EMPTY STUDIO SCENE ONLY/);
  assert.match(localPrompt, /ZERO products/);

  const aiPreservePolicy = resolveProductPolicy({
    mainAsset: { name: "无字琥珀精华瓶", productProtectionMode: "ai_preserve" },
    task: "matrix",
  });
  const aiPrompt = buildMatrixCellPrompt(cell, fixedBase, aiPreservePolicy);
  assert.match(aiPrompt, /STRICT PRODUCT PRESERVATION/);

  const redesignPolicy = resolveProductPolicy({
    mainAsset: { name: "无字琥珀精华瓶", productProtectionMode: "creative_redesign" },
    task: "matrix",
  });
  const redesignPrompt = buildMatrixCellPrompt(cell, fixedBase, redesignPolicy);
  assert.equal(redesignPrompt.includes("STRICT PRODUCT PRESERVATION"), false);
  assert.equal(redesignPrompt.includes("EMPTY STUDIO SCENE ONLY"), false);
});

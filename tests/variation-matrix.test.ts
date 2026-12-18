import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStableCellId,
  commitMatrixCellResult,
  compileMatrixCells,
  createDefaultMatrix,
  swapMatrixAxes,
  validateMatrixAxes,
  type MatrixFixedBase,
} from "../src/core/variationMatrix.ts";
import {
  generateSeriesFromArtwork,
  syncSeriesItems,
} from "../src/core/seriesEngine.ts";
import type { ArtworkSpec } from "../src/core/posterSvg.ts";

const BOTTLE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("P0.4 #1: 默认 2×3 矩阵不预选付费格，且校验同维度互斥与 3×3 上限", () => {
  const m = createDefaultMatrix("product_scene", "mtx-1");
  assert.equal(m.selectedCellIds.length, 0, "default matrix must never pre-select paid cells");
  assert.equal(m.rowAxis.values.length, 2);
  assert.equal(m.colAxis.values.length, 3);
  assert.equal(validateMatrixAxes(m.rowAxis, m.colAxis), null);

  // Duplicate axis kind rejected
  assert.ok(
    validateMatrixAxes(m.rowAxis, { ...m.colAxis, kind: m.rowAxis.kind }),
    "duplicate axis kind must be rejected",
  );

  // >3 items rejected
  assert.ok(
    validateMatrixAxes(m.rowAxis, {
      ...m.colAxis,
      values: [
        ...m.colAxis.values,
        { id: "scene-4", label: "第 4 个布景" },
      ],
    }),
    "v1 matrix must enforce max 3x3",
  );
});

test("P0.4 #2: A 行换色只让 A1–A3 标旧，B1–B3 仍有效；交换行列轴不触发任何失效", () => {
  const fixedBase: MatrixFixedBase = {
    mode: "visual",
    ratio: "1:1",
    baseImage: BOTTLE_IMG,
    productName: "无字琥珀精华瓶",
    productProtectionMode: "preserve_original",
    productMaskVersion: "mask-v1",
  };
  let m = createDefaultMatrix("product_scene", "mtx-2");
  const initialCells = compileMatrixCells(m, fixedBase);
  assert.equal(initialCells.length, 6);

  // Mark A3 and B1 as generated ("done")
  const cellA3 = initialCells.find((c) => c.displayCode === "A3")!;
  const cellB1 = initialCells.find((c) => c.displayCode === "B1")!;
  m = commitMatrixCellResult(
    m,
    {
      cellId: cellA3.cellId,
      version: 1,
      inputSignature: cellA3.inputSignature,
      backgroundSignature: cellA3.backgroundSignature,
      status: "done",
      artwork: cellA3.previewArtwork,
      runId: "run-1",
    },
    cellA3.inputSignature,
  );
  m = commitMatrixCellResult(
    m,
    {
      cellId: cellB1.cellId,
      version: 1,
      inputSignature: cellB1.inputSignature,
      backgroundSignature: cellB1.backgroundSignature,
      status: "done",
      artwork: cellB1.previewArtwork,
      runId: "run-1",
    },
    cellB1.inputSignature,
  );

  // Swap row & col axes -> both A3 and B1 keep EXACT same stable cellId and remain "done"
  const swapped = swapMatrixAxes(m);
  const swappedCells = compileMatrixCells(swapped, fixedBase);
  assert.equal(swappedCells.find((c) => c.cellId === cellA3.cellId)?.status, "done");
  assert.equal(swappedCells.find((c) => c.cellId === cellB1.cellId)?.status, "done");

  // Change Row A palette only -> A3 becomes "stale", B1 remains "done"!
  const editedRowA = {
    ...m,
    rowAxis: {
      ...m.rowAxis,
      values: m.rowAxis.values.map((v, idx) =>
        idx === 0 ? { ...v, label: "森林 · 青苔", bg: "#143C36", accent: "#8EAA81" } : v,
      ),
    },
  };
  const afterRowAEdit = compileMatrixCells(editedRowA, fixedBase);
  assert.equal(afterRowAEdit.find((c) => c.cellId === cellA3.cellId)?.status, "stale");
  assert.equal(afterRowAEdit.find((c) => c.cellId === cellB1.cellId)?.status, "done");

  // Changing mask version invalidates BOTH A3 and B1
  const afterMaskChange = compileMatrixCells(m, {
    ...fixedBase,
    productMaskVersion: "mask-v2",
  });
  assert.equal(afterMaskChange.find((c) => c.cellId === cellA3.cellId)?.status, "stale");
  assert.equal(afterMaskChange.find((c) => c.cellId === cellB1.cellId)?.status, "stale");
});

test("P0.4 #3: 海报只改文案不改变 backgroundSignature，且迟到响应不得覆盖新配置", () => {
  const m = createDefaultMatrix("poster_layout", "mtx-3");
  const base1: MatrixFixedBase = {
    mode: "poster",
    ratio: "3:4",
    baseImage: BOTTLE_IMG,
    title: "夏日新品",
    sub: "限时首发",
  };
  const base2: MatrixFixedBase = {
    ...base1,
    title: "秋日限定",
  };
  const c1 = compileMatrixCells(m, base1)[0]!;
  const c2 = compileMatrixCells(m, base2)[0]!;
  assert.equal(c1.cellId, c2.cellId);
  assert.equal(
    c1.backgroundSignature,
    c2.backgroundSignature,
    "copy-only edit must keep backgroundSignature identical so background is reused",
  );
  assert.notEqual(c1.inputSignature, c2.inputSignature, "copy edit must update inputSignature");

  // Late response carrying stale signature is rejected
  const updated = commitMatrixCellResult(
    m,
    {
      cellId: c1.cellId,
      version: 1,
      inputSignature: c1.inputSignature,
      backgroundSignature: c1.backgroundSignature,
      status: "done",
      runId: "old-run",
    },
    c2.inputSignature,
  );
  assert.equal(updated.results[c1.cellId], undefined, "late response with mismatched signature must not overwrite");

  // Stable cellId is independent of axis order
  const idNormal = buildStableCellId("mtx-3", m.rowAxis, m.rowAxis.values[0]!, m.colAxis, m.colAxis.values[0]!);
  const idReversed = buildStableCellId("mtx-3", m.colAxis, m.colAxis.values[0]!, m.rowAxis, m.rowAxis.values[0]!);
  assert.equal(idNormal, idReversed);
});

test("P0.4 #4: seriesEngine 支持纯视觉显式分流，绝不给 visual 模式隐式叠加海报文案", () => {
  const visualArt: ArtworkSpec = {
    mode: "visual",
    layout: "hero",
    ratio: "1:1",
    bg: "#243950",
    fg: "#E6FAFD",
    accent: "#86B3CE",
    colors: ["#243950", "#86B3CE", "#E6FAFD"],
    image: BOTTLE_IMG,
    title: "残留标题",
    sub: "残留副标题",
    badge: "NO.07",
    cta: "立即报名",
  };

  const visualSeries = generateSeriesFromArtwork(visualArt, { mode: "visual" });
  assert.equal(visualSeries.length, 4);
  for (const item of visualSeries) {
    assert.equal(item.artwork.mode, "visual");
    assert.equal(item.artwork.title, "");
    assert.equal(item.artwork.sub, "");
    assert.equal(item.artwork.badge, "");
    assert.equal(item.artwork.cta, "");
  }

  // Syncing copy onto a visual-only series must NOT inject poster copy
  const synced = syncSeriesItems(visualSeries, {
    title: "误入标题",
    cta: "误入按钮",
    palette: { bg: "#794331", fg: "#FFEDC4", accent: "#E1986E", colors: ["#794331", "#E1986E"] },
  });
  for (const item of synced) {
    assert.equal(item.artwork.mode, "visual");
    assert.equal(item.artwork.title, "");
    assert.equal(item.artwork.cta, "");
    assert.equal(item.artwork.bg, "#794331");
  }
});

/**
 * Variable Comparison Matrix Engine (Formo P0.4).
 *
 * Pure-TS compiler: Fixed Base + Row Axis × Col Axis -> Deterministic Cells.
 *
 * Key invariants:
 * - `cellId` and `inputSignature` are sorted by axis kind, so swapping axes
 *   or reordering values NEVER invalidates generated cells.
 * - Editing Row A's palette invalidates ONLY Row A cells (A1–A3), leaving Row B intact.
 * - Editing poster copy only updates `inputSignature` while keeping `backgroundSignature` intact.
 * - Default selection is ALWAYS empty (never pre-select paid cloud cells).
 * - Maximum v1 grid size is 3×3 (9 cells).
 */

import { ensureContrast } from "../features/exploration/colorUtils.ts";
import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
import type { ArtworkSpec } from "./posterSvg.ts";
import type { ProductProtectionMode } from "./productProtection.ts";

export type MatrixTemplateKind = "poster_layout" | "product_scene";
export type MatrixAxisKind = "palette" | "layout" | "scene" | "lighting";
export type MatrixCellStatus =
  | "preview"
  | "queued"
  | "running"
  | "review"
  | "done"
  | "failed"
  | "stale";

export interface MatrixAxisValue {
  id: string;
  label: string;
  colors?: string[];
  bg?: string;
  fg?: string;
  accent?: string;
  layout?: ArtworkSpec["layout"];
  scenePrompt?: string;
  scenePreset?: "softbox" | "sunset" | "lightbox" | "marble" | "botanical";
  lightingDesc?: string;
  sourceNodeId?: number;
}

export interface MatrixAxis {
  kind: MatrixAxisKind;
  label: string;
  values: MatrixAxisValue[];
}

export interface MatrixCellResultRef {
  cellId: string;
  directionId?: string;
  version: number;
  inputSignature: string;
  backgroundSignature: string;
  status: MatrixCellStatus;
  artwork?: ArtworkSpec;
  error?: string;
  runId?: string;
  requestId?: string;
  /** True when the returned background still needs the local product cutout. */
  composite?: boolean;
}

export interface VariationMatrixConfig {
  id: string;
  template: MatrixTemplateKind;
  rowAxis: MatrixAxis;
  colAxis: MatrixAxis;
  selectedCellIds: string[];
  results: Record<string, MatrixCellResultRef>;
  adoptedCellId?: string;
}

export interface MatrixFixedBase {
  mode: "visual" | "poster";
  dnaInstruction?: string;
  fontPersonality?: ArtworkSpec["fontPersonality"];
  ratio: string;
  baseImage?: string;
  productName?: string;
  productProtectionMode?: ProductProtectionMode;
  productMaskVersion?: string;
  title?: string;
  sub?: string;
  badge?: string;
  cta?: string;
  bg?: string;
  fg?: string;
  accent?: string;
  colors?: string[];
}

export interface CompiledMatrixCell {
  cellId: string;
  displayCode: string; // e.g. "A1", "A2", "B1"
  rowIndex: number;
  colIndex: number;
  rowLabel: string;
  colLabel: string;
  rowValue: MatrixAxisValue;
  colValue: MatrixAxisValue;
  inputSignature: string;
  backgroundSignature: string;
  status: MatrixCellStatus;
  selected: boolean;
  sharedSummary: string[];
  diffSummary: string[];
  previewArtwork: ArtworkSpec;
  result?: MatrixCellResultRef;
}

export const MAX_MATRIX_AXIS_LEN = 3;

export const MATRIX_CELL_STATUS_LABELS: Record<MatrixCellStatus, string> = {
  preview: "本机示意",
  queued: "排队中",
  running: "生成中",
  review: "待核对",
  done: "已完成",
  failed: "失败",
  stale: "旧结果 · 待更新",
};

const ROW_LETTERS = ["A", "B", "C"] as const;

export function createDefaultMatrix(
  template: MatrixTemplateKind,
  id = `mtx-${Date.now().toString(36)}`,
): VariationMatrixConfig {
  if (template === "poster_layout") {
    return {
      id,
      template,
      rowAxis: {
        kind: "palette",
        label: "配色方案",
        values: [
          {
            id: "pal-ice",
            label: "北海 · 冰蓝",
            bg: "#16263A",
            fg: "#EEF7FF",
            accent: "#86B3CE",
            colors: ["#16263A", "#243950", "#86B3CE", "#E6FAFD"],
          },
          {
            id: "pal-apricot",
            label: "海岸 · 杏橙",
            bg: "#2B1814",
            fg: "#FFF4E8",
            accent: "#E1986E",
            colors: ["#2B1814", "#794331", "#E1986E", "#FFEDC4"],
          },
        ],
      },
      colAxis: {
        kind: "layout",
        label: "海报版式",
        values: [
          { id: "lay-hero", label: "大图沉浸", layout: "hero" },
          { id: "lay-ticket", label: "票面分区", layout: "ticket" },
          { id: "lay-split", label: "杂志分栏", layout: "split" },
        ],
      },
      selectedCellIds: [],
      results: {},
    };
  }

  return {
    id,
    template: "product_scene",
    rowAxis: {
      kind: "palette",
      label: "环境配色",
      values: [
        {
          id: "pal-ice",
          label: "北海 · 冰蓝",
          bg: "#243950",
          fg: "#E6FAFD",
          accent: "#86B3CE",
          colors: ["#243950", "#86B3CE", "#E6FAFD"],
        },
        {
          id: "pal-apricot",
          label: "海岸 · 杏橙",
          bg: "#794331",
          fg: "#FFEDC4",
          accent: "#E1986E",
          colors: ["#794331", "#E1986E", "#FFEDC4"],
        },
      ],
    },
    colAxis: {
      kind: "scene",
      label: "布景环境",
      values: [
        {
          id: "scene-softbox",
          label: "柔光台",
          scenePreset: "softbox",
          scenePrompt: "clean architectural studio pedestal with soft diffused daylight",
        },
        {
          id: "scene-sunset",
          label: "日落",
          scenePreset: "sunset",
          scenePrompt: "warm sunset horizon studio backdrop with sculpted golden shadows",
        },
        {
          id: "scene-lightbox",
          label: "几何灯箱",
          scenePreset: "lightbox",
          scenePrompt: "minimalist translucent acrylic geometric lightboxes and crisp rim reflections",
        },
      ],
    },
    selectedCellIds: [],
    results: {},
  };
}

export function validateMatrixAxes(
  rowAxis: MatrixAxis,
  colAxis: MatrixAxis,
  options?: { lockedAxisKinds?: MatrixAxisKind[] },
): string | null {
  if (rowAxis.kind === colAxis.kind) {
    return "行轴与列轴不能使用相同维度，请更换其中一个维度";
  }
  if (
    rowAxis.values.length === 0 ||
    colAxis.values.length === 0 ||
    rowAxis.values.length > MAX_MATRIX_AXIS_LEN ||
    colAxis.values.length > MAX_MATRIX_AXIS_LEN
  ) {
    return `首版变量矩阵最多支持 ${MAX_MATRIX_AXIS_LEN}×${MAX_MATRIX_AXIS_LEN}，超出请拆成下一轮探索`;
  }
  const locked = new Set(options?.lockedAxisKinds ?? []);
  if (locked.has(rowAxis.kind)) return `「${rowAxis.label}」已被固定，不能作为变化轴`;
  if (locked.has(colAxis.kind)) return `「${colAxis.label}」已被固定，不能作为变化轴`;
  return null;
}

/**
 * Axis-order-independent stable cell ID.
 * Swapping rows and columns or reordering axis values yields the EXACT same cellId.
 */
export function buildStableCellId(
  matrixId: string,
  rowAxis: MatrixAxis,
  rowVal: MatrixAxisValue,
  colAxis: MatrixAxis,
  colVal: MatrixAxisValue,
): string {
  const pair = [
    `${rowAxis.kind}:${rowVal.id}`,
    `${colAxis.kind}:${colVal.id}`,
  ].sort();
  return `${matrixId}::${pair[0]}|${pair[1]}`;
}

function serializeAxisValue(kind: MatrixAxisKind, v: MatrixAxisValue): string {
  return [
    kind,
    v.id,
    v.bg ?? "",
    v.accent ?? "",
    v.colors?.join(",") ?? "",
    v.layout ?? "",
    v.scenePreset ?? "",
    v.scenePrompt ?? "",
    v.lightingDesc ?? "",
  ].join(":");
}

/**
 * Computes two separate signatures:
 * - `backgroundSignature`: depends on base image, mask, protection, ratio, and sorted axis values (excludes poster copy).
 * - `inputSignature`: includes `backgroundSignature` + poster copy (so copy edits re-render poster without regenerating background).
 */
export function computeMatrixCellSignatures(params: {
  template: MatrixTemplateKind;
  rowAxis: MatrixAxis;
  rowVal: MatrixAxisValue;
  colAxis: MatrixAxis;
  colVal: MatrixAxisValue;
  fixedBase: MatrixFixedBase;
}): { inputSignature: string; backgroundSignature: string } {
  const { template, rowAxis, rowVal, colAxis, colVal, fixedBase } = params;
  const sortedAxes = [
    serializeAxisValue(rowAxis.kind, rowVal),
    serializeAxisValue(colAxis.kind, colVal),
  ].sort();

  const backgroundSignature = fingerprintParts([
    "mtx-bg:v1",
    template,
    fixedBase.mode,
    fixedBase.ratio,
    imageFingerprint(fixedBase.baseImage),
    fixedBase.productProtectionMode ?? "auto",
    fixedBase.productMaskVersion ?? "",
    sortedAxes[0],
    sortedAxes[1],
    ...(fixedBase.dnaInstruction ? [fixedBase.dnaInstruction] : []),
  ]);

  const inputSignature = fingerprintParts([
    "mtx-in:v1",
    backgroundSignature,
    fixedBase.mode === "poster" ? fixedBase.title ?? "" : "",
    fixedBase.mode === "poster" ? fixedBase.sub ?? "" : "",
    fixedBase.mode === "poster" ? fixedBase.badge ?? "" : "",
    fixedBase.mode === "poster" ? fixedBase.cta ?? "" : "",
    ...(fixedBase.fontPersonality ? [fixedBase.fontPersonality] : []),
  ]);

  return { inputSignature, backgroundSignature };
}

function buildLocalCellArtwork(
  template: MatrixTemplateKind,
  rowAxis: MatrixAxis,
  rowVal: MatrixAxisValue,
  colAxis: MatrixAxis,
  colVal: MatrixAxisValue,
  fixedBase: MatrixFixedBase,
): ArtworkSpec {
  const palVal =
    rowAxis.kind === "palette" ? rowVal : colAxis.kind === "palette" ? colVal : undefined;
  const layoutVal =
    rowAxis.kind === "layout" ? rowVal : colAxis.kind === "layout" ? colVal : undefined;
  const sceneVal =
    rowAxis.kind === "scene" ? rowVal : colAxis.kind === "scene" ? colVal : undefined;

  const bg = palVal?.bg || fixedBase.bg || "#191918";
  const rawFg = palVal?.fg || fixedBase.fg || "#EEEEEC";
  const fg = ensureContrast(rawFg, bg, 4.5).hex;
  const accent = palVal?.accent || fixedBase.accent || "#1FD8A4";
  const colors = palVal?.colors?.length ? [...palVal.colors] : fixedBase.colors ?? [bg, accent, fg];

  if (template === "poster_layout") {
    return {
      mode: "poster",
      layout: layoutVal?.layout || "hero",
      fontPersonality: fixedBase.fontPersonality,
      ratio: fixedBase.ratio || "3:4",
      bg,
      fg,
      accent,
      colors,
      image: fixedBase.baseImage,
      title: fixedBase.title || "新品发布",
      sub: fixedBase.sub || "变量矩阵本机排版预览",
      badge: fixedBase.badge || "",
      cta: fixedBase.cta || "",
      idea: `${rowVal.label} × ${colVal.label}`,
    };
  }

  return {
    mode: "visual",
    layout: "hero",
    ratio: fixedBase.ratio || "1:1",
    bg,
    fg,
    accent,
    colors,
    image: fixedBase.baseImage,
    title: "",
    sub: "",
    badge: "",
    cta: "",
    idea: `${rowVal.label} × ${sceneVal?.label || colVal.label}`,
  };
}

export function compileMatrixCells(
  matrix: VariationMatrixConfig,
  fixedBase: MatrixFixedBase,
): CompiledMatrixCell[] {
  const selectedSet = new Set(matrix.selectedCellIds);
  const cells: CompiledMatrixCell[] = [];
  const rows = matrix.rowAxis.values.slice(0, MAX_MATRIX_AXIS_LEN);
  const cols = matrix.colAxis.values.slice(0, MAX_MATRIX_AXIS_LEN);

  const sharedSummary = [
    fixedBase.productName ? `主图：${fixedBase.productName}` : undefined,
    `画幅：${fixedBase.ratio || (matrix.template === "poster_layout" ? "3:4" : "1:1")}`,
    fixedBase.productProtectionMode
      ? `保护：${fixedBase.productProtectionMode}`
      : undefined,
  ].filter((x): x is string => Boolean(x));

  for (let r = 0; r < rows.length; r++) {
    const rowVal = rows[r]!;
    for (let c = 0; c < cols.length; c++) {
      const colVal = cols[c]!;
      const cellId = buildStableCellId(
        matrix.id,
        matrix.rowAxis,
        rowVal,
        matrix.colAxis,
        colVal,
      );
      const displayCode = `${ROW_LETTERS[r] ?? "X"}${c + 1}`;
      const { inputSignature, backgroundSignature } = computeMatrixCellSignatures({
        template: matrix.template,
        rowAxis: matrix.rowAxis,
        rowVal,
        colAxis: matrix.colAxis,
        colVal,
        fixedBase,
      });

      const stored = matrix.results[cellId];
      let status: MatrixCellStatus = "preview";
      if (stored) {
        if (stored.status === "queued" || stored.status === "running" || stored.status === "failed") {
          status = stored.status;
        } else if (stored.inputSignature !== inputSignature) {
          status = "stale";
        } else {
          status = stored.status;
        }
      }

      const previewArtwork =
        stored?.artwork && status !== "preview"
          ? stored.artwork
          : buildLocalCellArtwork(
              matrix.template,
              matrix.rowAxis,
              rowVal,
              matrix.colAxis,
              colVal,
              fixedBase,
            );

      cells.push({
        cellId,
        displayCode,
        rowIndex: r,
        colIndex: c,
        rowLabel: rowVal.label,
        colLabel: colVal.label,
        rowValue: rowVal,
        colValue: colVal,
        inputSignature,
        backgroundSignature,
        status,
        selected: selectedSet.has(cellId),
        sharedSummary,
        diffSummary: [
          `${matrix.rowAxis.label}：${rowVal.label}`,
          `${matrix.colAxis.label}：${colVal.label}`,
        ],
        previewArtwork,
        result: stored,
      });
    }
  }

  return cells;
}

/**
 * Swaps rowAxis and colAxis cleanly. Because `cellId` and `inputSignature` are
 * axis-order independent, zero existing results are invalidated.
 */
export function swapMatrixAxes(matrix: VariationMatrixConfig): VariationMatrixConfig {
  return {
    ...matrix,
    rowAxis: matrix.colAxis,
    colAxis: matrix.rowAxis,
  };
}

export function toggleMatrixCellSelection(
  matrix: VariationMatrixConfig,
  cellId: string,
): VariationMatrixConfig {
  const exists = matrix.selectedCellIds.includes(cellId);
  return {
    ...matrix,
    selectedCellIds: exists
      ? matrix.selectedCellIds.filter((id) => id !== cellId)
      : [...matrix.selectedCellIds, cellId],
  };
}

/**
 * Race-safe result writer: only commits if `runId`, `cellId`, and `inputSignature`
 * still match the expected cell state (late responses never overwrite newer versions).
 */
export function commitMatrixCellResult(
  matrix: VariationMatrixConfig,
  next: MatrixCellResultRef,
  expectedInputSignature: string,
): VariationMatrixConfig {
  if (next.inputSignature !== expectedInputSignature) {
    return matrix;
  }
  const prev = matrix.results[next.cellId];
  if (prev?.runId && next.runId && prev.runId !== next.runId && prev.version > next.version) {
    return matrix;
  }
  return {
    ...matrix,
    results: {
      ...matrix.results,
      [next.cellId]: next,
    },
  };
}

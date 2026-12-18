import { useMemo, useState } from "react";
import { ArrowLeftRight, Check, Columns2, Loader2, RefreshCw, Sparkles, Square, X } from "lucide-react";
import { PosterPreview } from "@/components/chrome/CanvasPanels.tsx";
import {
  compileMatrixCells,
  createDefaultMatrix,
  MATRIX_CELL_STATUS_LABELS,
  swapMatrixAxes,
  toggleMatrixCellSelection,
  type CompiledMatrixCell,
  type MatrixFixedBase,
  type MatrixTemplateKind,
  type VariationMatrixConfig,
} from "@core/variationMatrix.ts";
import type { CanvasNode } from "@core/types.ts";

interface VariationMatrixPanelProps {
  node: CanvasNode;
  upstreamNodes: CanvasNode[];
  isRunning?: boolean;
  onUpdateMatrix: (next: VariationMatrixConfig, toast?: string) => void;
  onAdoptCell: (cellId: string) => void;
  onRunSelectedCloud?: (cellIds: string[]) => void;
  onRetryCell?: (cellId: string) => void;
  onCancelRun?: () => void;
}

export function VariationMatrixPanel({
  node,
  upstreamNodes,
  isRunning = false,
  onUpdateMatrix,
  onAdoptCell,
  onRunSelectedCloud,
  onRetryCell,
  onCancelRun,
}: VariationMatrixPanelProps) {
  const [compareOpen, setCompareOpen] = useState(false);

  const matrix = useMemo(
    () =>
      node.matrix ??
      createDefaultMatrix(node.mode === "poster" ? "poster_layout" : "product_scene"),
    [node.matrix, node.mode],
  );

  const fixedBase: MatrixFixedBase = useMemo(() => {
    const mainAsset = upstreamNodes.find(
      (n) => n.kind === "asset" && (n.role === "作为主图" || n.role === "已有原稿"),
    );
    const editSrc = upstreamNodes.find((n) => n.kind === "edit" && n.artwork);
    const brief = upstreamNodes.find((n) => n.kind === "brief");
    return {
      mode: matrix.template === "poster_layout" ? "poster" : "visual",
      ratio:
        node.ratio ||
        editSrc?.artwork?.ratio ||
        (matrix.template === "poster_layout" ? "3:4" : "1:1"),
      baseImage: mainAsset?.image || editSrc?.artwork?.image,
      productName: mainAsset?.name || editSrc?.name,
      productProtectionMode: mainAsset?.productProtectionMode,
      productMaskVersion: mainAsset?.productMaskVersion,
      title: brief?.lockedFacts?.title || brief?.title || editSrc?.artwork?.title,
      sub: brief?.text || editSrc?.artwork?.sub,
      badge: brief?.lockedFacts?.badge || editSrc?.artwork?.badge,
      cta: brief?.lockedFacts?.cta || editSrc?.artwork?.cta,
    };
  }, [upstreamNodes, matrix.template, node.ratio]);

  const cells = useMemo(
    () => compileMatrixCells(matrix, fixedBase),
    [matrix, fixedBase],
  );

  const selectedCells = useMemo(
    () => cells.filter((c) => c.selected),
    [cells],
  );
  const reusableCount = useMemo(
    () =>
      selectedCells.filter(
        (c) => c.status === "done" && c.result?.inputSignature === c.inputSignature,
      ).length,
    [selectedCells],
  );
  const pendingRunCount = selectedCells.length - reusableCount;

  const handleSelectAll = () => {
    const allIds = cells.map((c) => c.cellId);
    const allSelected = allIds.every((id) => matrix.selectedCellIds.includes(id));
    onUpdateMatrix({
      ...matrix,
      selectedCellIds: allSelected ? [] : allIds,
    });
  };

  const handleToggleRow = (rowIndex: number) => {
    const rowIds = cells.filter((c) => c.rowIndex === rowIndex).map((c) => c.cellId);
    const allRowSelected = rowIds.every((id) => matrix.selectedCellIds.includes(id));
    const next = allRowSelected
      ? matrix.selectedCellIds.filter((id) => !rowIds.includes(id))
      : [...new Set([...matrix.selectedCellIds, ...rowIds])];
    onUpdateMatrix({ ...matrix, selectedCellIds: next });
  };

  const handleTemplateSwitch = (tpl: MatrixTemplateKind) => {
    if (tpl === matrix.template) return;
    onUpdateMatrix(
      createDefaultMatrix(tpl),
      tpl === "poster_layout" ? "已切换为「海报排版」2×3 本机矩阵" : "已切换为「商品场景」2×3 矩阵",
    );
  };

  const handleSwap = () => {
    onUpdateMatrix(swapMatrixAxes(matrix), "已交换行列轴（已有结果不失效）");
  };

  const handleToggleCell = (cellId: string) => {
    onUpdateMatrix(toggleMatrixCellSelection(matrix, cellId));
  };

  const colsCount = matrix.colAxis.values.length;

  return (
    <div
      className="nodrag nopan space-y-3"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Header controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/45 px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "poster_layout" as const, label: "海报排版 2×3" },
              { id: "product_scene" as const, label: "商品场景 2×3" },
            ] as const
          ).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => handleTemplateSwitch(tpl.id)}
              className={`rounded-md border px-2 py-0.5 font-medium transition ${
                matrix.template === tpl.id
                  ? "border-jade/50 bg-jade/15 text-jade"
                  : "border-line bg-surface text-ink-2 hover:text-ink"
              }`}
            >
              {tpl.label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleSwap}
            disabled={isRunning}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-40"
            title="交换行轴与列轴，不触发重算或失效"
          >
            <ArrowLeftRight className="h-3 w-3" />
            交换行列
          </button>
          <button
            type="button"
            onClick={handleSelectAll}
            disabled={isRunning}
            className="rounded-md border border-line bg-surface px-2 py-0.5 text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-40"
          >
            {selectedCells.length === cells.length ? "清空选择" : `全选 ${cells.length} 格`}
          </button>
          {matrix.rowAxis.values.map((rv, rIdx) => (
            <button
              key={rv.id}
              type="button"
              disabled={isRunning}
              onClick={() => handleToggleRow(rIdx)}
              className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-2 transition hover:text-ink disabled:opacity-40"
            >
              选 {String.fromCharCode(65 + rIdx)} 行
            </button>
          ))}
        </div>
        <span className="text-[10px] text-muted">
          {matrix.rowAxis.label} × {matrix.colAxis.label} · 本机预览零付费
        </span>
      </div>

      {/* Matrix Grid */}
      <div
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3"
        style={colsCount === 2 ? { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } : undefined}
      >
        {cells.map((cell: CompiledMatrixCell) => {
          const isAdopted = matrix.adoptedCellId === cell.cellId;
          return (
            <div
              key={cell.cellId}
              className={`group overflow-hidden rounded-xl border bg-surface transition ${
                cell.selected
                  ? "border-jade ring-1 ring-jade/40"
                  : isAdopted
                    ? "border-white/50"
                    : "border-line hover:border-line-strong"
              }`}
            >
              <div className="relative bg-well">
                <PosterPreview art={cell.previewArtwork} />
                {(cell.status === "running" || cell.status === "queued") && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/65 text-[10.5px] text-ink backdrop-blur-[2px]">
                    <Loader2 className="h-4 w-4 animate-spin text-jade" />
                    <span>{MATRIX_CELL_STATUS_LABELS[cell.status]}</span>
                  </div>
                )}
                <span
                  className={`absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[9.5px] font-medium backdrop-blur-md ${
                    cell.status === "stale"
                      ? "bg-amber-500/85 text-black"
                      : cell.status === "failed"
                        ? "bg-rose-500/85 text-white"
                        : cell.status === "done"
                          ? "bg-jade/85 text-black"
                          : "bg-black/70 text-white/90"
                  }`}
                >
                  {MATRIX_CELL_STATUS_LABELS[cell.status]}
                </span>
                {isAdopted && (
                  <span className="absolute top-1.5 right-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[9.5px] font-medium text-black">
                    已采用
                  </span>
                )}
              </div>
              <div className="space-y-1.5 p-2">
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="truncate font-medium text-ink">
                    <strong className="mr-1 font-mono text-jade">{cell.displayCode}</strong>
                    {cell.rowLabel} · {cell.colLabel}
                  </span>
                  <button
                    type="button"
                    aria-pressed={cell.selected}
                    onClick={() => handleToggleCell(cell.cellId)}
                    className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] transition ${
                      cell.selected
                        ? "border-jade/50 bg-jade/15 text-jade"
                        : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                    }`}
                  >
                    {cell.selected && <Check className="h-2.5 w-2.5" />}
                    {cell.selected ? "已选" : "选择"}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[9.5px] text-muted" title={cell.result?.error}>
                    {cell.status === "failed" && cell.result?.error
                      ? cell.result.error
                      : cell.diffSummary.join(" / ")}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {cell.status === "failed" && onRetryCell && !isRunning && (
                      <button
                        type="button"
                        onClick={() => onRetryCell(cell.cellId)}
                        className="inline-flex items-center gap-0.5 rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 transition hover:bg-amber-500/25"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        重试
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAdoptCell(cell.cellId)}
                      className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      采用
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sticky Footer Action Bar */}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/90 px-3 py-2 text-[11px] backdrop-blur-md">
        <span className="text-ink-2">
          已选 <strong className="text-ink">{selectedCells.length}</strong> / {cells.length}
          {reusableCount > 0 && (
            <span className="ml-1.5 text-[10px] text-jade">· 复用 {reusableCount} 格</span>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={selectedCells.length !== 2}
            onClick={() => setCompareOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2 transition hover:text-ink disabled:opacity-40"
          >
            <Columns2 className="h-3.5 w-3.5" />
            并排对比
          </button>
          {isRunning && onCancelRun ? (
            <button
              type="button"
              onClick={onCancelRun}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              停止队列
            </button>
          ) : (
            matrix.template === "product_scene" &&
            onRunSelectedCloud && (
              <button
                type="button"
                disabled={pendingRunCount === 0}
                onClick={() => onRunSelectedCloud(selectedCells.map((c) => c.cellId))}
                className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {pendingRunCount > 0
                  ? `查看用量并生成 ${pendingRunCount} 格`
                  : selectedCells.length > 0
                    ? "已全部复用"
                    : "生成选中格"}
              </button>
            )
          )}
        </div>
      </div>

      {/* Side-by-side comparison modal */}
      {compareOpen && selectedCells.length === 2 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-[780px] rounded-2xl border border-line bg-surface p-4 text-ink shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-sm font-semibold">
                并排对比 · {selectedCells[0]!.displayCode} vs {selectedCells[1]!.displayCode}
              </h4>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                className="rounded-lg p-1 text-ink-2 hover:bg-surface-2 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {selectedCells.map((cell) => (
                <div key={cell.cellId} className="space-y-2 rounded-xl border border-line bg-well p-2.5">
                  <PosterPreview art={cell.previewArtwork} />
                  <div className="flex items-center justify-between text-xs">
                    <span>
                      <strong className="mr-1 font-mono text-jade">{cell.displayCode}</strong>
                      {cell.rowLabel} × {cell.colLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onAdoptCell(cell.cellId);
                        setCompareOpen(false);
                      }}
                      className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                    >
                      采用 {cell.displayCode}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

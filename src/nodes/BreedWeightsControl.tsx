import { RotateCcw } from "lucide-react";
import {
  BREED_DIMENSION_META,
  BREED_DIMENSION_ORDER,
  BREED_STEPS,
  breedStepToRatioB,
  formatBreedRatio,
  hasActiveBreedWeights,
  interpolatePaletteOklab,
  type BreedDimension,
  type BreedParent,
  type BreedStep,
  type BreedWeights,
} from "@core/breedEngine.ts";

export function BreedWeightsControl({
  parentA,
  parentB,
  weights,
  onChange,
  compact = false,
}: {
  parentA: BreedParent;
  parentB: BreedParent;
  weights?: BreedWeights;
  onChange: (next: BreedWeights) => void;
  compact?: boolean;
}) {
  const paletteStep = weights?.palette ?? 2;
  const palettePreview =
    parentA.colors.length > 0 || parentB.colors.length > 0
      ? interpolatePaletteOklab(parentA.colors, parentB.colors, breedStepToRatioB(paletteStep), 5)
      : [];
  const hasOverrides = hasActiveBreedWeights(weights);

  const handleSet = (dim: BreedDimension, step: BreedStep) => {
    const next: BreedWeights = { ...(weights ?? {}) };
    if (step === 2) {
      delete next[dim];
    } else {
      next[dim] = step;
    }
    onChange(next);
  };

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted">
        <span className="truncate">
          A：{parentA.label} ↔ B：{parentB.label}
        </span>
        {hasOverrides && (
          <button
            type="button"
            onClick={() => onChange({})}
            title="重置为均衡 (50:50)"
            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            重置
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {BREED_DIMENSION_ORDER.map((dim) => {
          const meta = BREED_DIMENSION_META[dim];
          const activeStep: BreedStep = weights?.[dim] ?? 2;
          const ratioText = formatBreedRatio(breedStepToRatioB(activeStep));
          return (
            <div key={dim} className="flex items-center gap-2 text-[11px]">
              <span className="w-8 shrink-0 text-[10.5px] text-muted">{meta.label}</span>
              <span className="text-[10px] font-medium text-ink-2">A</span>
              <div
                role="radiogroup"
                aria-label={`${meta.label}继承权重`}
                className="relative flex flex-1 items-center justify-between rounded-lg border border-line bg-well px-1.5 py-1"
              >
                <div className="pointer-events-none absolute inset-x-3 top-1/2 h-[2px] -translate-y-1/2 bg-line-strong/70" />
                {BREED_STEPS.map((s) => {
                  const selected = activeStep === s.step;
                  return (
                    <button
                      key={s.step}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={`${meta.label}：${s.label} (${s.ratioLabel})`}
                      onClick={() => handleSet(dim, s.step)}
                      className={`relative z-10 grid h-4 w-4 place-items-center rounded-full transition ${
                        selected
                          ? "bg-primary text-primary-foreground shadow-[0_1px_6px_rgba(0,0,0,0.45)]"
                          : "bg-surface hover:bg-fill-hover"
                      }`}
                    >
                      <span
                        className={`rounded-full transition ${
                          selected
                            ? "h-1.5 w-1.5 bg-primary-foreground"
                            : "h-1.5 w-1.5 bg-muted/60"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] font-medium text-ink-2">B</span>
              <span
                className={`w-9 shrink-0 text-right font-mono text-[10px] ${
                  activeStep !== 2 ? "font-medium text-ink" : "text-muted"
                }`}
              >
                {ratioText}
              </span>
            </div>
          );
        })}
      </div>

      {palettePreview.length > 0 && (
        <div className="flex items-center gap-2 pt-0.5">
          <span className="shrink-0 text-[10px] text-muted">OKLab 插值色板</span>
          <div className="flex h-3 flex-1 overflow-hidden rounded border border-line">
            {palettePreview.map((hex, idx) => (
              <span
                key={`${hex}-${idx}`}
                title={hex}
                className="flex-1"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>
      )}

      <p className="text-[10px] leading-relaxed text-muted">
        配色按 OKLab 连续插值，其余维度代表设计控制权重，而非像素级精确百分比。
      </p>
    </div>
  );
}

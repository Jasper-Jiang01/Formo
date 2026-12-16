import { motion } from "motion/react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  className?: string;
  size?: "sm" | "md";
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  className,
  size = "md",
  ariaLabel,
}: SegmentedControlProps<T>) {
  const layoutId = useId();

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "relative grid gap-1 rounded-xl border border-line bg-well p-1",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={option.disabled}
            aria-pressed={active}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors select-none",
              size === "sm" ? "px-2 py-1.5 text-[11.5px]" : "px-2.5 py-2 text-xs",
              active ? "text-ink" : "text-muted hover:text-ink-2",
              option.disabled && "cursor-not-allowed opacity-45",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 460, damping: 34 }}
                className="absolute inset-0 -z-10 rounded-lg border border-line-strong/70 bg-surface-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_3px_rgba(0,0,0,0.22)]"
              />
            )}
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

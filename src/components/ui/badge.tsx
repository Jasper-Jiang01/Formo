import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils.ts";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 font-medium tracking-[-0.01em] whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "rounded-md border border-line bg-well px-1.5 py-0.5 text-[10.5px] text-ink-2",
        secondary: "rounded-md bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-muted",
        outline: "rounded-md border border-line-strong px-1.5 py-0.5 text-[10.5px] text-ink-2",
        accent:
          "rounded-full border border-line-strong bg-fill-selected px-2 py-0.5 text-[10.5px] text-ink",
        success:
          "rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] text-emerald-400",
        warning:
          "rounded-full border border-amber-500/25 bg-amber-500/12 px-2 py-0.5 text-[10.5px] text-amber-300",
        destructive:
          "rounded-full border border-rose-500/25 bg-rose-500/12 px-2 py-0.5 text-[10.5px] text-rose-400",
        kbd:
          "rounded border border-line bg-well px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted shadow-[inset_0_-1px_0_rgba(0,0,0,0.2)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />;
}

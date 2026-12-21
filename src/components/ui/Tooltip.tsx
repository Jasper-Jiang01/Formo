import * as RadixTooltip from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

interface TooltipProps {
  label: string;
  shortcut?: string;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
}

export function Tooltip({ label, shortcut, children, side = "bottom", className }: TooltipProps) {
  return (
    <RadixTooltip.Root delayDuration={240}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={8}
          className={cn(
            "altera-glass z-50 inline-flex items-center gap-1.5 rounded-full border border-node-border px-3 py-1 text-xs font-medium tracking-[-0.01em] text-node-ink",
            className,
          )}
        >
          <span>{label}</span>
          {shortcut && (
            <kbd className="rounded border border-line bg-well px-1 py-0.5 font-mono text-[10px] leading-none text-muted">
              {shortcut}
            </kbd>
          )}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

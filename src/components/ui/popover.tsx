import * as RadixPopover from "@radix-ui/react-popover";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils.ts";

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverAnchor = RadixPopover.Anchor;
export const PopoverClose = RadixPopover.Close;

export function PopoverContent({
  className,
  align = "center",
  sideOffset = 8,
  ...props
}: ComponentPropsWithoutRef<typeof RadixPopover.Content>) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "altera-glass z-50 w-72 rounded-[22px] border-[1.5px] border-node-border bg-node-bg/96 p-3.5 text-node-ink shadow-[0_18px_48px_rgba(0,0,0,0.52)] focus:outline-none",
          className,
        )}
        {...props}
      />
    </RadixPopover.Portal>
  );
}

import * as RadixDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentPropsWithoutRef, HTMLAttributes } from "react";
import { cn } from "@/lib/utils.ts";

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;
export const DialogPortal = RadixDialog.Portal;
export const DialogClose = RadixDialog.Close;

export function DialogOverlay({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Overlay>) {
  return (
    <RadixDialog.Overlay
      className={cn(
        "fixed inset-0 z-40 bg-black/70",
        className,
      )}
      {...props}
    />
  );
}

interface DialogContentProps
  extends ComponentPropsWithoutRef<typeof RadixDialog.Content> {
  size?: "sm" | "md" | "lg" | "xl";
  showClose?: boolean;
  overlayClassName?: string;
}

const sizeClasses: Record<NonNullable<DialogContentProps["size"]>, string> = {
  sm: "w-[min(92vw,400px)] rounded-[24px] p-5",
  md: "w-[min(94vw,600px)] rounded-[28px] p-6",
  lg: "w-[min(94vw,720px)] rounded-[28px] p-6",
  xl: "w-[min(94vw,960px)] rounded-[28px] p-6",
};

export function DialogContent({
  className,
  overlayClassName,
  size = "md",
  showClose = true,
  children,
  ...props
}: DialogContentProps) {
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} />
      <RadixDialog.Content
        className={cn(
          "altera-glass fixed top-1/2 left-1/2 z-50 flex max-h-[88dvh] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden border-[1.5px] border-node-border bg-node-bg/96 text-node-ink shadow-[0_24px_64px_rgba(0,0,0,0.62)] focus:outline-none",
          sizeClasses[size],
          className,
        )}
        {...props}
      >
        {children}
        {showClose && (
          <RadixDialog.Close
            aria-label="关闭"
            className="absolute top-4 right-4 grid h-9 w-9 place-items-center rounded-full bg-node-chip text-node-ink-2 transition hover:bg-node-chip-hover hover:text-node-ink focus-visible:ring-2 focus-visible:ring-node-selected/50 focus-visible:outline-none"
          >
            <X className="h-4 w-4" />
          </RadixDialog.Close>
        )}
      </RadixDialog.Content>
    </DialogPortal>
  );
}

export function DialogHeader({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "mb-4 flex shrink-0 items-start gap-3 border-b border-line pb-3.5 pr-9",
        className,
      )}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "mt-4 flex shrink-0 items-center justify-end gap-2 border-t border-line pt-3.5",
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Title>) {
  return (
    <RadixDialog.Title
      className={cn("text-[19px] font-medium tracking-[-0.01em] text-ink", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Description>) {
  return (
    <RadixDialog.Description
      className={cn("mt-1 text-[13px] leading-5 text-ink-2", className)}
      {...props}
    />
  );
}

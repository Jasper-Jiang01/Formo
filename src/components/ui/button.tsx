import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "@/lib/utils.ts";

export const buttonVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium select-none",
    "transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-180",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/40 focus-visible:ring-offset-1 focus-visible:ring-offset-canvas",
    "disabled:pointer-events-none disabled:opacity-45",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
  ].join(" "),
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.22)] hover:opacity-92",
        secondary:
          "bg-node-btn text-node-ink hover:bg-node-btn-hover",
        outline:
          "border border-node-border bg-transparent text-node-ink-2 hover:border-node-border-hover hover:bg-node-chip/60 hover:text-node-ink",
        ghost:
          "bg-transparent text-node-ink-2 hover:bg-node-chip/70 hover:text-node-ink",
        floating:
          "border border-node-border bg-node-bg/90 text-node-ink backdrop-blur-md hover:border-node-border-hover hover:bg-node-chip",
        destructive:
          "bg-rose-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-rose-600",
        "destructive-ghost":
          "bg-transparent text-rose-400 hover:bg-rose-500/12 hover:text-rose-300",
        link:
          "bg-transparent text-node-accent underline-offset-4 hover:underline",
      },
      size: {
        xs: "h-7 rounded-full px-3 text-[11.5px]",
        sm: "h-8 rounded-[12px] px-3 text-xs",
        md: "h-9 rounded-[14px] px-4 text-xs font-semibold",
        lg: "h-10 rounded-[14px] px-5 text-sm font-semibold",
        "icon-xs": "h-7 w-7 rounded-full p-0",
        "icon-sm": "h-8 w-8 rounded-full p-0",
        icon: "h-9 w-9 rounded-full p-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "sm",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ref,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

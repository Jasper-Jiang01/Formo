import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils.ts";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: Ref<HTMLInputElement>;
}

export function Input({ className, type = "text", ref, ...props }: InputProps) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-9 w-full rounded-xl border border-line bg-well px-3 py-1.5 text-xs text-ink",
        "placeholder:text-muted/80",
        "shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]",
        "transition-[border-color,box-shadow,background-color] duration-180",
        "hover:border-line-strong",
        "focus:border-accent-bright/70 focus:bg-surface focus:ring-2 focus:ring-accent-bright/15 focus:outline-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "read-only:bg-well/80 read-only:text-ink-2",
        className,
      )}
      {...props}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({ className, ref, ...props }: TextareaProps) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[72px] w-full rounded-xl border border-line bg-well px-3 py-2 text-xs leading-5 text-ink",
        "placeholder:text-muted/80",
        "shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]",
        "transition-[border-color,box-shadow,background-color] duration-180",
        "hover:border-line-strong",
        "focus:border-accent-bright/70 focus:bg-surface focus:ring-2 focus:ring-accent-bright/15 focus:outline-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

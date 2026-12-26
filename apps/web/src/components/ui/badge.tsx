import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums",
  {
    variants: {
      variant: {
        default: "bg-[#f5b700] text-[#0b1f3a]",
        primary: "bg-[#057a55] text-white",
        four: "bg-[#1d4ed8] text-white",
        six: "bg-[#057a55] text-white",
        wicket: "bg-[#c8102e] text-white",
        outline: "bg-muted text-foreground border border-border"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

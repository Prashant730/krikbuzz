import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full border-2 border-border px-2.5 py-0.5 text-xs font-bold tabular-nums",
  {
    variants: {
      variant: {
        default: "bg-[var(--lilac)] text-[#16121f]",
        primary: "bg-[var(--mint)] text-[#16121f]",
        four: "bg-[var(--lilac)] text-[#16121f]",
        six: "bg-[var(--lime)] text-[#16121f]",
        wicket: "bg-[var(--pink)] text-[#16121f]",
        outline: "bg-card text-foreground"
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

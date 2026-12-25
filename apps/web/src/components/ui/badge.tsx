import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
  {
    variants: {
      variant: {
        default: "bg-muted text-foreground",
        primary: "bg-accent text-accent-foreground",
        four: "bg-four text-white dark:text-slate-950",
        six: "bg-six text-white dark:text-slate-950",
        wicket: "bg-destructive text-destructive-foreground",
        outline: "border border-border bg-card text-foreground"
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

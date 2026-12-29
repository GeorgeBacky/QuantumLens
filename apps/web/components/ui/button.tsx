import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "btn inline-flex cursor-pointer items-center justify-center gap-2 font-medium transition disabled:pointer-events-none disabled:opacity-60",
  {
    variants: {
      variant: {
        default: "btn-primary w-full rounded-[10px]",
        outline: "btn-outline rounded-[9px]",
        ghost: "btn-ghost rounded-lg",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Button({
  className,
  variant,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant }), className)} {...props} />;
}

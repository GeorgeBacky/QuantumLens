import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  [
    "btn inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium tracking-[-0.012em]",
    "transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring",
    "disabled:pointer-events-none disabled:opacity-60 aria-invalid:outline-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0",
  ],
  {
    variants: {
      size: {
        default: "min-h-11 px-4 py-2",
        sm: "min-h-10 gap-1.5 rounded-md px-3 py-1.5",
        lg: "min-h-13 gap-4 px-5 py-3 text-base",
        icon: "size-11 shrink-0 p-0",
      },
      variant: {
        default:
          "btn-primary bg-primary bg-[image:var(--action-fill)] font-semibold text-primary-foreground shadow-[inset_0_1px_0_#ffffff60] hover:bg-primary-hover hover:bg-none",
        outline:
          "btn-outline border border-input bg-card text-secondary-foreground hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-input hover:text-foreground",
        ghost: "btn-ghost text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        link: "px-0 text-link underline-offset-4 hover:underline",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      data-slot="button"
      data-variant={variant}
      data-size={size}
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

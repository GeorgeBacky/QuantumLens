import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const fieldStyles = cn(
  "block w-full min-w-0 rounded-lg border border-input bg-field px-3.5 text-base text-foreground caret-ring",
  "transition-colors motion-reduce:transition-none placeholder:text-placeholder hover:border-placeholder",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
  "aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive disabled:cursor-not-allowed disabled:opacity-60",
);

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(fieldStyles, "h-13", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldStyles, "min-h-20 resize-y py-3", className)}
      {...props}
    />
  );
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      data-slot="native-select"
      className={cn(fieldStyles, "h-13 cursor-pointer", className)}
      {...props}
    />
  );
}

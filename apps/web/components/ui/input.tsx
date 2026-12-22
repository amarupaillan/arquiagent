import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

export function Input({ className, type, ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "border-input bg-sheet text-ink placeholder:text-ink-soft/80 flex min-h-12 w-full rounded-lg border px-3.5 py-2 text-lg shadow-xs focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-ring aria-invalid:border-redline disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

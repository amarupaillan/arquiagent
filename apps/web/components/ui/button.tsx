import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-base font-medium transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/88",
        outline:
          "border border-input bg-card text-ink hover:bg-accent hover:text-accent-foreground",
        ghost: "text-ink hover:bg-accent hover:text-accent-foreground",
        destructive: "bg-destructive text-on-ink hover:bg-destructive/90",
      },
      size: {
        // Para el iPad: todo botón mide al menos 48 px de alto (docs/PRODUCT.md).
        default: "min-h-12 px-5",
        sm: "min-h-12 px-3",
        lg: "min-h-14 px-6 text-lg",
        touch: "min-h-12 px-5",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { buttonVariants };

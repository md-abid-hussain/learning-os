import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge has to know the design system's type scale (`text-caption`, `text-body`, ...) are font sizes.
 * Otherwise it reads them as colours and drops one of two classes like `text-caption text-muted-foreground`.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["caption", "body", "body-l", "title-s", "title-m", "title-l", "stat", "display", "reader"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

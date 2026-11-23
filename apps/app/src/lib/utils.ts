import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The type scale names from index.css (`text-body`, `text-h1`…) are font sizes, so `text-paper` next to `text-body` must both survive. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["caption", "small", "body", "mono", "h3", "h2", "h1"] }],
      shadow: [{ shadow: ["float", "card"] }],
      rounded: [{ rounded: ["control", "card", "sheet"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

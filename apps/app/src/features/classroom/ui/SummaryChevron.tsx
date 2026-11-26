import { ChevronDown } from "lucide-react";

/** The chevron every closed disclosure in a class ends with (the `details` element needs the `group` class). */
export function SummaryChevron() {
  return <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-180" />;
}

/** Classes for the `summary` of such a disclosure: no native marker, the chevron sits at the end. */
export const SUMMARY = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-small font-medium [&::-webkit-details-marker]:hidden";

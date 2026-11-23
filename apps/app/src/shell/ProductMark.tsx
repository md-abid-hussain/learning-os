import { cn } from "@/lib/utils";

/** The product mark: the hybrid gradient (teal to indigo) in a rounded square. */
export function ProductMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block size-[30px] shrink-0 rounded-[9px]", className)} style={{ background: "var(--signal)" }} />;
}

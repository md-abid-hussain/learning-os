import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const WIDTH = { default: "max-w-[960px]", wide: "max-w-[1200px]", reader: "max-w-[720px]" } as const;

/**
 * The Stage's content column: capped at 960 px (1200 for dashboards, 720 for the reader), 16 px gutters on a
 * phone. Layouts inside respond to the Stage's width, not the window's, so they also reflow beside a side panel.
 */
export function Page({ width = "default", children, className }: { width?: keyof typeof WIDTH; children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full space-y-6 p-4 min-[600px]:p-6", WIDTH[width], className)}>{children}</div>;
}

/** The page head: the one h1 on a screen, with its sub line and an optional action. */
export function PageHead({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1">
        <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
          {title}
        </h1>
        {sub && <p className="text-body text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </header>
  );
}

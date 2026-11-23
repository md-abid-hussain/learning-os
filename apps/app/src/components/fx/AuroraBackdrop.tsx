import { lazy, Suspense, useEffect, useState } from "react";
import { useMotion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";

const Aurora = lazy(() => import("./vendor/Aurora"));

function wide(): boolean {
  return typeof matchMedia === "function" && matchMedia("(min-width: 1024px) and (hover: hover)").matches;
}

/**
 * Home hero background (React Bits Aurora, WebGL). Lazy, desktop pointer devices only, full motion only; everywhere else
 * the CSS gradient. It loads after first paint so it never delays the shell. Decorative: hidden from assistive technology.
 */
export function AuroraBackdrop({ className }: { className?: string }) {
  const { full } = useMotion();
  const { theme } = useTheme();
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!full || !wide()) {
      setOn(false);
      return;
    }
    const id = setTimeout(() => setOn(true), 400);
    return () => clearTimeout(id);
  }, [full]);
  return (
    <div aria-hidden="true" className={`bg-aurora-fallback pointer-events-none overflow-hidden ${className ?? ""}`}>
      {on && (
        <Suspense fallback={null}>
          <Aurora
            colorStops={["#14B8A6", "#6366F1", "#14B8A6"]}
            amplitude={0.8}
            blend={0.6}
            speed={0.5}
            opacity={theme === "dark" ? 0.5 : 0.35}
            lightMode={theme === "light"}
          />
        </Suspense>
      )}
    </div>
  );
}

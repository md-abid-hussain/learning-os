import type { ReactNode } from "react";
import Vendor from "./vendor/GradientText";
import { useMotion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const colors = {
  light: ["#0F766E", "#4338CA", "#0F766E"],
  dark: ["#2DD4BF", "#A5B4FC", "#2DD4BF"],
};

/** The hybrid gradient as an animated text fill (React Bits GradientText). One per app: the Home hero word. Reduced and off: a still gradient. */
export function GradientText({ children, className }: { children: ReactNode; className?: string }) {
  const { full } = useMotion();
  const { theme } = useTheme();
  return (
    <Vendor colors={colors[theme]} animationSpeed={full ? 8 : 0} className={cn("italic", className)}>
      {children}
    </Vendor>
  );
}

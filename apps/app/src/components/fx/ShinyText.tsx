import Vendor from "./vendor/ShinyText";
import { useMotion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";
import { dark, light } from "@/tokens";

/** Text with a travelling shine (React Bits ShinyText) for work in progress ("Reading your syllabus…"). Static unless motion is full. */
export function ShinyText({ text, className }: { text: string; className?: string }) {
  const { full } = useMotion();
  const { theme } = useTheme();
  const t = theme === "dark" ? dark : light;
  return <Vendor text={text} className={className} disabled={!full} color={t.ink2} shineColor={t.ink} speed={2.4} />;
}

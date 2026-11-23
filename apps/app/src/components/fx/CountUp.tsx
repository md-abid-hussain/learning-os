import Vendor from "./vendor/CountUp";
import { useMotion } from "@/lib/motion";

interface CountUpProps {
  value: number;
  className?: string;
  prefix?: string;
  suffix?: string;
}

/** Number ticker (React Bits CountUp) for mastery, allowance, cards due and countdowns. Reduced and off: the final value, no count. */
export function CountUp({ value, className, prefix, suffix }: CountUpProps) {
  const { full } = useMotion();
  if (!full) return <span className={className}>{`${prefix ?? ""}${value}${suffix ?? ""}`}</span>;
  return <Vendor to={value} from={0} duration={0.9} className={className} prefix={prefix} suffix={suffix} trigger="load" />;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { domAnimation, LazyMotion } from "motion/react";

/** What the user chose in Settings. */
export type MotionSetting = "full" | "reduced" | "off";
/** What the app actually does after also honouring the operating system's reduced-motion request. */
export type MotionLevel = MotionSetting;

export const MOTION_SETTINGS: readonly MotionSetting[] = ["full", "reduced", "off"];
export const MOTION_STORAGE_KEY = "los.motion";

/** Spring and durations from docs/redesign/design-direction.md §5. */
export const spring = { type: "spring", stiffness: 260, damping: 26 } as const;
export const ease = [0.2, 0.8, 0.2, 1] as const;
export const dur = { fast: 0.12, base: 0.2, slow: 0.32, hero: 0.6 } as const;

/**
 * The effective level. The system request can only lower the level: a user who chose "full" gets "reduced"
 * when the system asks for less motion, and "off" stays "off".
 */
export function resolveLevel(setting: MotionSetting, systemReduced: boolean): MotionLevel {
  if (setting === "off") return "off";
  if (systemReduced) return "reduced";
  return setting;
}

export function readStoredSetting(): MotionSetting {
  try {
    const v = localStorage.getItem(MOTION_STORAGE_KEY);
    return v === "full" || v === "reduced" || v === "off" ? v : "full";
  } catch {
    return "full";
  }
}

export interface MotionApi {
  setting: MotionSetting;
  setSetting: (s: MotionSetting) => void;
  level: MotionLevel;
  /** Full motion: travel, blur, springs, loops. */
  full: boolean;
  /** Anything but "off": short opacity fades are fine. Screens use this only through fx components. */
  fades: boolean;
}

const MotionContext = createContext<MotionApi | null>(null);

function systemPrefersReduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function MotionProvider({ children, initial }: { children: ReactNode; initial?: MotionSetting }) {
  const [setting, setSettingState] = useState<MotionSetting>(initial ?? readStoredSetting);
  const [systemReduced, setSystemReduced] = useState(systemPrefersReduced);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setSystemReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const level = resolveLevel(setting, systemReduced);

  useEffect(() => {
    document.documentElement.dataset.motion = level;
  }, [level]);

  const setSetting = useCallback((s: MotionSetting) => {
    setSettingState(s);
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, s);
    } catch {
      /* private mode: the choice lasts for this tab only */
    }
  }, []);

  const api = useMemo<MotionApi>(
    () => ({ setting, setSetting, level, full: level === "full", fades: level !== "off" }),
    [setting, setSetting, level],
  );

  return (
    <MotionContext.Provider value={api}>
      <LazyMotion features={domAnimation} strict>
        {children}
      </LazyMotion>
    </MotionContext.Provider>
  );
}

/** Screens never branch on reduced motion themselves: they use fx components, or read `full` and `fades` from here. */
export function useMotion(): MotionApi {
  const ctx = useContext(MotionContext);
  if (!ctx) throw new Error("useMotion must be used inside <MotionProvider>");
  return ctx;
}

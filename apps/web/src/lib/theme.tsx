import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Theme = "system" | "light" | "dark" | "contrast";
const KEY = "learning-os:theme";

function read(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === "light" || value === "dark" || value === "contrast" || value === "system") return value;
  } catch {
    // Storage can be blocked; the system theme is a fine default.
  }
  return "system";
}

function prefersDark() {
  return matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Sets the `dark` or `contrast` class on <html>. The theme block in index.css reacts to those classes. */
function apply(theme: Theme) {
  const root = document.documentElement;
  const dark = theme === "dark" || (theme === "system" && prefersDark());
  root.classList.toggle("dark", dark);
  root.classList.toggle("contrast", theme === "contrast");
  root.style.colorScheme = dark ? "dark" : "light";
  return dark ? "dark" : "light";
}

interface ThemeState {
  theme: Theme;
  resolved: "light" | "dark";
  setTheme(theme: Theme): void;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(read);
  const [resolved, setResolved] = useState<"light" | "dark">(() => (prefersDark() && theme !== "light" ? "dark" : "light"));

  useEffect(() => {
    setResolved(apply(theme));
    if (theme !== "system") return;
    const query = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setResolved(apply("system"));
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme]);

  const value = useMemo<ThemeState>(
    () => ({
      theme,
      resolved,
      setTheme: (next) => {
        setThemeState(next);
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // Not persisted; the choice still applies for this visit.
        }
      },
    }),
    [theme, resolved],
  );
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}

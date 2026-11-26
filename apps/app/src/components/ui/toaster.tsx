import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/lib/theme";

/** Toasts in the app's tokens. Mounted once by the shell: finished builds, saved courses, short confirmations. */
export function Toaster() {
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "!rounded-card !border !border-line !bg-surface !text-ink !shadow-float",
          description: "!text-ink-2",
        },
      }}
    />
  );
}

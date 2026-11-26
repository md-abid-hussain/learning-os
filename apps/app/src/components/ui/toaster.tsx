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
      duration={4000}
      // On a phone the bottom bar and its raised mic button are there: keep toasts above them.
      mobileOffset={{ bottom: 104, left: 12, right: 12 }}
      toastOptions={{
        classNames: {
          toast: "!rounded-card !border !border-line !bg-surface !text-ink !shadow-float",
          description: "!text-ink-2",
        },
      }}
    />
  );
}

import "./zodConfig";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "./index.css";
import { AuthProvider } from "./auth/AuthProvider";
import { MembershipProvider } from "./workspace/MembershipProvider";
import { MotionProvider } from "./lib/motion";
import { ThemeProvider } from "./lib/theme";
import { UpdatePrompt } from "./pwa/UpdatePrompt";
import { installRadioKeys } from "./lib/radioKeys";
import { createRouter } from "./routes";

const router = createRouter();
installRadioKeys();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <MotionProvider>
        <AuthProvider>
          <MembershipProvider>
            <RouterProvider router={router} />
          </MembershipProvider>
          <UpdatePrompt />
        </AuthProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);

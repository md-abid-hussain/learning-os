import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "./index.css";
import { AuthProvider } from "./auth/AuthProvider";
import { MotionProvider } from "./lib/motion";
import { ThemeProvider } from "./lib/theme";
import { UpdatePrompt } from "./pwa/UpdatePrompt";
import { createRouter } from "./routes";

const router = createRouter();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <MotionProvider>
        <AuthProvider>
          <RouterProvider router={router} />
          <UpdatePrompt />
        </AuthProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);

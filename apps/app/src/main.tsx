import "./zodConfig";
import { moveAllWorkspaceNotes } from "./data/notes";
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
import { installCatalogProvider } from "./catalog";

const router = createRouter();
// Notes made inside a group workspace belong to the person, not the workspace: they move into the personal database, once.
void moveAllWorkspaceNotes().catch((e: unknown) => console.warn("Moving workspace notes did not finish; it is tried again next start", e));
installRadioKeys();
// Unit builds reuse topics from the shared catalog and publish the ones they write (ADR-011).
installCatalogProvider();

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

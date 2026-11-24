import type { RouteObject } from "react-router";

/** Where the Chrome extension's "Continue in the app" lands. The page comes from the extension, not from the address. */
export const routes: RouteObject[] = [{ path: "capture/:id", lazy: () => import("./CapturePage") }];

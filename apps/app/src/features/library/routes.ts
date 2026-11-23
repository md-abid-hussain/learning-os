import type { RouteObject } from "react-router";

/** Routes owned by this feature. Each route module exports `Component`; it is loaded on demand. */
export const routes: RouteObject[] = [
  { path: "library", lazy: () => import("./LibraryPage") },
];

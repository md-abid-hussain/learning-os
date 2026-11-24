import type { RouteObject } from "react-router";

/** Audio overviews: every unit on this device, and the units of one course. */
export const routes: RouteObject[] = [
  { path: "audio", lazy: () => import("./AudioPage") },
  { path: "course/:courseId/audio", lazy: () => import("./AudioPage") },
];

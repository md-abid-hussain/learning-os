import type { RouteObject } from "react-router";

/** Snap & Solve: a photo or a typed question, then hints, then a checked worked solution on request. */
export const routes: RouteObject[] = [
  { path: "snap", lazy: () => import("./SnapPage") },
  { path: "snap/:snapId", lazy: () => import("./SnapPage") },
];

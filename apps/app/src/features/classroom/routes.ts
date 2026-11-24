import type { RouteObject } from "react-router";

/** Routes owned by this feature. Each route module exports `Component`; it is loaded on demand. */
export const routes: RouteObject[] = [
  { path: "classroom", lazy: () => import("./ClassroomPage") },
  { path: "classroom/tests/new", lazy: () => import("./TestBuilder") },
  { path: "classroom/tests/:testId/review", lazy: () => import("./TestReview") },
  { path: "classroom/test/:testId", lazy: () => import("./TestTake") },
  { path: "join/:token", lazy: () => import("./JoinPage") },
];

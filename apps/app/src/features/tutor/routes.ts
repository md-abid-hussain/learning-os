import type { RouteObject } from "react-router";

/** The tutor of one course, and the tutor of everything. */
export const routes: RouteObject[] = [
  { path: "tutor", lazy: () => import("./TutorPage") },
  { path: "course/:courseId/tutor", lazy: () => import("./TutorPage") },
];

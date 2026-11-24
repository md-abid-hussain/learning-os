import type { RouteObject } from "react-router";

/** Routes owned by this feature. Each route module exports `Component`; it is loaded on demand. `course/new` comes first so it is not read as a course id. */
export const routes: RouteObject[] = [
  { path: "course/new", lazy: () => import("./NewCourse") },
  { path: "course/:courseId", lazy: () => import("./CoursePage") },
];

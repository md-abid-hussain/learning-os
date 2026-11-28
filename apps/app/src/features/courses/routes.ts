import type { RouteObject } from "react-router";

/** The Courses page (design-approved.md §5). */
export const routes: RouteObject[] = [{ path: "courses", lazy: () => import("./CoursesPage") }];

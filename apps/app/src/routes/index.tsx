import { createBrowserRouter, type RouteObject } from "react-router";
import { routes as account } from "@/features/account/routes";
import { routes as classroom } from "@/features/classroom/routes";
import { routes as course } from "@/features/course/routes";
import { routes as dev } from "@/features/dev/routes";
import { routes as home } from "@/features/home/routes";
import { routes as lab } from "@/features/lab/routes";
import { routes as library } from "@/features/library/routes";
import { routes as settings } from "@/features/settings/routes";
import { routes as snap } from "@/features/snap/routes";
import { routes as study } from "@/features/study/routes";
import { routes as tutor } from "@/features/tutor/routes";
import { Shell } from "@/shell/Shell";
import { NotFound } from "./NotFound";

/**
 * Every route in the app. A feature package adds its routes in `features/<name>/routes.ts` and, if it is a new feature
 * folder, one import and one spread here. Child routes of a feature (for example `study/learn`) go in that feature's own file.
 */
export const appRoutes: RouteObject[] = [
  {
    path: "/",
    Component: Shell,
    children: [...account, ...lab, ...home, ...library, ...snap, ...study, ...tutor, ...classroom, ...course, ...settings, ...dev, { path: "*", Component: NotFound }],
  },
];

export function createRouter() {
  return createBrowserRouter(appRoutes);
}

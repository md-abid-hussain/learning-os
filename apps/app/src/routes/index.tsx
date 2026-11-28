import { createBrowserRouter, redirect, type RouteObject } from "react-router";
import { routes as account } from "@/features/account/routes";
import { routes as capture } from "@/features/capture/routes";
import { routes as audio } from "@/features/audio/routes";
import { routes as classroom } from "@/features/classroom/routes";
import { routes as course } from "@/features/course/routes";
import { routes as courses } from "@/features/courses/routes";
import { routes as dev } from "@/features/dev/routes";
import { routes as home } from "@/features/home/routes";
import { routes as lab } from "@/features/lab/routes";
import { routes as library } from "@/features/library/routes";
import { routes as notes } from "@/features/notes/routes";
import { routes as settings } from "@/features/settings/routes";
import { routes as snap } from "@/features/snap/routes";
import { routes as study } from "@/features/study/routes";
import { routes as tutor } from "@/features/tutor/routes";
import { routes as welcome } from "@/features/welcome/routes";
import { hasEntered } from "@/features/welcome/entered";
import { Shell } from "@/shell/Shell";
import { NotFound } from "./NotFound";
import { RouteError } from "./RouteError";

/**
 * Every route in the app. A feature package adds its routes in `features/<name>/routes.ts` and, if it is a new feature
 * folder, one import and one spread here. Child routes of a feature (for example `study/learn`) go in that feature's own file.
 */
export const appRoutes: RouteObject[] = [
  ...welcome,
  {
    path: "/",
    Component: Shell,
    // Front door: until the visitor has chosen on /welcome the bare address opens it. Deep links are never redirected.
    loader: async ({ request }) => {
      if (new URL(request.url).pathname === "/" && !(await hasEntered())) throw redirect("/welcome");
      return null;
    },
    // A pathless layer so a screen that throws keeps the shell around it.
    children: [{ errorElement: <RouteError />, children: [...account, ...lab, ...home, ...library, ...notes, ...capture, ...snap, ...study, ...tutor, ...audio, ...classroom, ...courses, ...course, ...settings, ...dev, { path: "*", Component: NotFound }] }],
  },
];

export function createRouter() {
  return createBrowserRouter(appRoutes);
}

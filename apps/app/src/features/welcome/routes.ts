import type { RouteObject } from "react-router";

/** The welcome page sits outside the shell: it has no rail, top bar or omnibar. */
export const routes: RouteObject[] = [{ path: "/welcome", lazy: () => import("./WelcomePage") }];

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "sign-in", lazy: () => import("./SignInPage") },
  { path: "sign-in/finish", lazy: () => import("./SignInFinish") },
];

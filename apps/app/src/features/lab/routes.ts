import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ path: "lab", lazy: () => import("./LabPage") }];

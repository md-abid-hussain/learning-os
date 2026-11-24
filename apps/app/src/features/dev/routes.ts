import type { RouteObject } from "react-router";

/** Development-only routes. `import.meta.env.DEV` is a build-time constant, so a production build drops these and their code. */
export const routes: RouteObject[] = import.meta.env.DEV ? [{ path: "dev/kit", lazy: () => import("./KitPage") }, { path: "dev/visuals", lazy: () => import("./VisualsPage") }] : [];

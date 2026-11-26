import type { RouteObject } from "react-router";

/** Notes: the learner's own highlights and notes (private to them). */
export const routes: RouteObject[] = [{ path: "notes", lazy: () => import("./NotesPage") }];

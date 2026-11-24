import type { RouteObject } from "react-router";

/** Study: Today's queue (P7b), then one unit's screens under /study/<packId>. */
export const routes: RouteObject[] = [
  { path: "study", lazy: () => import("./StudyPage") },
  { path: "study/progress", lazy: () => import("./Progress") },
  {
    path: "study/:packId",
    lazy: () => import("./PackLayout"),
    children: [
      { index: true, lazy: () => import("./PackHome") },
      { path: "learn/:conceptId", lazy: () => import("./Learn") },
      { path: "learn/:conceptId/teach-back", lazy: () => import("./TeachBack") },
      { path: "listen", lazy: () => import("./Listen") },
      { path: "cards", lazy: () => import("./Cards") },
      { path: "map", lazy: () => import("./ConceptMap") },
      { path: "practice", lazy: () => import("./Practice") },
      { path: "practice/:setId", lazy: () => import("./Practice") },
    ],
  },
];

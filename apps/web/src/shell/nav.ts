import {
  CalendarCheck,
  CalendarRange,
  ChartColumn,
  ChartNoAxesColumn,
  ClipboardList,
  CreditCard,
  FileCheck,
  Gauge,
  Hammer,
  House,
  Library,
  NotebookPen,
  ScanLine,
  ShieldCheck,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@learning-os/schema";
import { storage } from "@/lib/storage";

export type AppId =
  | "today"
  | "library"
  | "snap"
  | "notes"
  | "planner"
  | "progress"
  | "home"
  | "builder"
  | "batches"
  | "assignments"
  | "tests"
  | "insights"
  | "members"
  | "usage"
  | "policy"
  | "plan";

export interface DockApp {
  id: AppId;
  label: string;
  /** Short label for the phone bar, where room is tight. */
  short?: string;
  /** Path under /w/:wid/ */
  path: string;
  icon: LucideIcon;
}

const APPS: Record<AppId, DockApp> = {
  today: { id: "today", label: "Today", path: "today", icon: CalendarCheck },
  library: { id: "library", label: "Library", path: "library", icon: Library },
  snap: { id: "snap", label: "Snap & Solve", short: "Snap", path: "snap", icon: ScanLine },
  notes: { id: "notes", label: "Notes", path: "notes", icon: NotebookPen },
  planner: { id: "planner", label: "Planner", path: "planner", icon: CalendarRange },
  progress: { id: "progress", label: "Progress", path: "progress", icon: ChartNoAxesColumn },
  home: { id: "home", label: "Home", path: "home", icon: House },
  builder: { id: "builder", label: "Pack Builder", path: "builder/new", icon: Hammer },
  batches: { id: "batches", label: "Batches", path: "batches", icon: Users },
  assignments: { id: "assignments", label: "Assignments", path: "assignments", icon: ClipboardList },
  tests: { id: "tests", label: "Tests", path: "tests", icon: FileCheck },
  insights: { id: "insights", label: "Insights", path: "insights", icon: ChartColumn },
  members: { id: "members", label: "Members", path: "members", icon: UsersRound },
  usage: { id: "usage", label: "Usage", path: "usage", icon: Gauge },
  policy: { id: "policy", label: "Policy", path: "policy", icon: ShieldCheck },
  plan: { id: "plan", label: "Plan", path: "plan", icon: CreditCard },
};

const LEARNER: AppId[] = ["today", "library", "snap", "notes", "planner", "progress"];
const TEACHER: AppId[] = ["home", "library", "builder", "batches", "assignments", "tests", "insights"];
const ADMIN: AppId[] = ["members", "usage", "policy", "plan"];

/** The apps for the phone bar's four slots; everything else goes in the More sheet. */
const PHONE_BAR: Record<"learner" | "teacher" | "admin", AppId[]> = {
  learner: ["today", "library", "snap", "progress"],
  teacher: ["home", "library", "batches", "insights"],
  admin: ["home", "insights", "usage", "members"],
};

/** Which dock a person sees. A Personal workspace always gets the learner set, whatever the role. */
export type DockKind = "learner" | "teacher" | "admin";

export function dockKind(role: Role, workspaceType: string): DockKind {
  if (workspaceType === "personal") return "learner";
  if (role === "learner") return "learner";
  if (role === "teacher") return "teacher";
  return "admin"; // Owner and Admin: the teacher set, a separator, then the admin set.
}

export interface Dock {
  kind: DockKind;
  /** Desktop and tablet rail: the main group, and for Owner and Admin the admin group after a separator. */
  main: DockApp[];
  admin: DockApp[];
  /** Phone: four apps in the bar, the rest under More. */
  bar: DockApp[];
  more: DockApp[];
  /** The role's first dock item: where the Home link and sign-in land. */
  first: DockApp;
}

export function buildDock(kind: DockKind): Dock {
  const main = (kind === "learner" ? LEARNER : TEACHER).map((id) => APPS[id]);
  const admin = kind === "admin" ? ADMIN.map((id) => APPS[id]) : [];
  const bar = PHONE_BAR[kind].map((id) => APPS[id]);
  const barIds = new Set(bar.map((app) => app.id));
  const more = [...main, ...admin].filter((app) => !barIds.has(app.id));
  return { kind, main, admin, bar, more, first: main[0]! };
}

/** The apps a role may open, for route guards. */
export function allowedApps(kind: DockKind): Set<AppId> {
  const dock = buildDock(kind);
  return new Set([...dock.main, ...dock.admin].map((app) => app.id));
}

/**
 * Whether a person may open an app. The Dock shows only the role's set, but anyone in their own Personal workspace
 * can also open the Pack Builder (Add your own notes), so that one is allowed there whatever the Dock says.
 */
export function canOpenApp(app: AppId, kind: DockKind, workspaceType: string): boolean {
  if (app === "builder" && workspaceType === "personal") return true;
  return allowedApps(kind).has(app);
}

export const APP_BY_ID = APPS;

/** Where a person lands in a workspace: the role's first Dock item. */
export function homePath(workspace: { id: string; role: Role; type: string }): string {
  return `/w/${workspace.id}/${buildDock(dockKind(workspace.role, workspace.type)).first.path}`;
}

/**
 * Where to go after signing in: the page the person came for, but only when it belongs to the workspace they just
 * opened (or is a settings page). After a sign-out and a different person signing in, the old person's
 * workspace path must not be followed; that would only end on "No access".
 */
export function returnPath(from: string | undefined, workspaceId: string, fallback: string): string {
  if (!from) return fallback;
  if (from === "/settings" || from.startsWith("/settings/")) return from;
  // An invite link belongs to no workspace you are in yet: after signing in, the person lands on it to join.
  if (/^\/join\/[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{22,64}$/.test(from)) return from;
  return from.startsWith(`/w/${workspaceId}/`) ? from : fallback;
}

const PENDING_JOIN = "learning-os:pending-join";
const JOIN_PATH = /^\/join\/[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{22,64}$/;

/** Opened an invite link while signed out: keep it across sign-in (an email link opens in a new page, which loses router state). */
export function rememberJoinLink(pathname: string): void {
  if (JOIN_PATH.test(pathname)) storage.set(PENDING_JOIN, pathname);
}
/** The invite link to land on after signing in, if one was kept. Read only: the Join screen clears it once it has opened. */
export function pendingJoinLink(): string | null {
  const value = storage.get(PENDING_JOIN);
  return value && JOIN_PATH.test(value) ? value : null;
}
export const clearJoinLink = (): void => storage.remove(PENDING_JOIN);

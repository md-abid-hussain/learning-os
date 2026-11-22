import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { refreshDeviceStatus } from "@/ai/runtime";
import { startDictationInbox } from "@/study/dictationInbox";
import { isConfigured } from "@/firebase";
import { Device } from "@/pages/Device";
import { Library } from "@/pages/Library";
import { SignIn } from "@/pages/SignIn";
import { SignInFinish } from "@/pages/SignInFinish";
import { NotBuilt, NotFound } from "@/pages/States";
import { Today } from "@/pages/Today";
import { Welcome } from "@/pages/Welcome";
import { Skeleton } from "@/components/ui/skeleton";
import { Page } from "@/pages/Page";
import { Setup } from "@/pages/Setup";
import { DEV_ROUTES } from "@/routes/dev";
import { RequireApp, RequireAuth, RootRedirect, ShellRoute, WorkspaceNotFound } from "@/routes/guards";
import { APP_BY_ID, type AppId } from "@/shell/nav";

/**
 * The Pack Builder lab pulls in pdf.js, so it loads on demand, and only where developer routes exist: `DEV_ROUTES` is a
 * build-time constant, so a production build without them drops the page, pdf.js and its worker.
 */
// The condition is written out here (the same as DEV_ROUTES) because the bundler folds it only when it sits next to the import.
const PackBuilderLab =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_ROUTES === "true" ? lazy(() => import("@/views/PackBuilderLab").then((m) => ({ default: m.PackBuilderLab }))) : null;

/** The wave each not-yet-built app screen ships in, from the screen specs. */
const WAVE: Record<AppId, string> = {
  today: "wave 3",
  library: "wave 2",
  snap: "wave 3",
  notes: "wave 3",
  planner: "wave 3",
  progress: "wave 3",
  home: "wave 4",
  builder: "wave 2",
  batches: "wave 4",
  assignments: "wave 4",
  tests: "wave 4",
  insights: "wave 4",
  members: "wave 4",
  usage: "wave 4",
  policy: "wave 4",
  plan: "wave 4",
};

/** Dock apps whose screens are not built yet. Each route exists, so navigation, guards and the Dock all work. */
const STUBS: { app: AppId; path: string }[] = [{ app: "builder", path: "builder/*" }];

// The study screens carry the Markdown and formula renderer (KaTeX), the largest part of the app. They load when a pack is
// opened, as separate files that the service worker caches with the rest of the shell, so they still open offline.
const PackLayout = lazy(() => import("@/pages/pack/PackLayout").then((m) => ({ default: m.PackLayout })));
const PackHome = lazy(() => import("@/pages/pack/PackHome").then((m) => ({ default: m.PackHome })));
const Practice = lazy(() => import("@/pages/pack/Practice").then((m) => ({ default: m.Practice })));
const Research = lazy(() => import("@/pages/Research").then((m) => ({ default: m.Research })));
const Snap = lazy(() => import("@/pages/Snap").then((m) => ({ default: m.Snap })));
const HybridLab = lazy(() => import("@/pages/HybridLab").then((m) => ({ default: m.HybridLab })));
const NewPack = lazy(() => import("@/pages/builder/NewPack").then((m) => ({ default: m.NewPack })));
const ReviewLayout = lazy(() => import("@/pages/builder/ReviewLayout").then((m) => ({ default: m.ReviewLayout })));
const ReviewIndex = lazy(() => import("@/pages/builder/ReviewLayout").then((m) => ({ default: m.ReviewIndex })));
const ConceptEditor = lazy(() => import("@/pages/builder/ConceptEditor").then((m) => ({ default: m.ConceptEditor })));
const QuestionEditor = lazy(() => import("@/pages/builder/QuestionEditor").then((m) => ({ default: m.QuestionEditor })));
const DiagramEditor = lazy(() => import("@/pages/builder/DiagramEditor").then((m) => ({ default: m.DiagramEditor })));
const QuestionsList = lazy(() => import("@/pages/builder/QuestionsList").then((m) => ({ default: m.QuestionsList })));
const Versions = lazy(() => import("@/pages/builder/Versions").then((m) => ({ default: m.Versions })));
const Members = lazy(() => import("@/pages/workspace/Members").then((m) => ({ default: m.Members })));
const Batches = lazy(() => import("@/pages/workspace/Batches").then((m) => ({ default: m.Batches })));
const Assignments = lazy(() => import("@/pages/workspace/Assignments").then((m) => ({ default: m.Assignments })));
const Tests = lazy(() => import("@/pages/workspace/Tests").then((m) => ({ default: m.Tests })));
const TestBuilder = lazy(() => import("@/pages/workspace/TestBuilder").then((m) => ({ default: m.TestBuilder })));
const TestReview = lazy(() => import("@/pages/workspace/TestReview").then((m) => ({ default: m.TestReview })));
const TestTake = lazy(() => import("@/pages/TestTake").then((m) => ({ default: m.TestTake })));
const Join = lazy(() => import("@/pages/Join").then((m) => ({ default: m.Join })));
const Policy = lazy(() => import("@/pages/workspace/Policy").then((m) => ({ default: m.Policy })));
const WorkspaceUsagePage = lazy(() => import("@/pages/workspace/WorkspaceUsage").then((m) => ({ default: m.WorkspaceUsagePage })));
const Usage = lazy(() => import("@/pages/Usage").then((m) => ({ default: m.Usage })));
const Insights = lazy(() => import("@/pages/workspace/Insights").then((m) => ({ default: m.Insights })));
const BuildProgress = lazy(() => import("@/pages/builder/BuildProgress").then((m) => ({ default: m.BuildProgress })));
const Progress = lazy(() => import("@/pages/Progress").then((m) => ({ default: m.Progress })));
const Cards = lazy(() => import("@/pages/pack/Cards").then((m) => ({ default: m.Cards })));
const TeachBack = lazy(() => import("@/pages/pack/TeachBack").then((m) => ({ default: m.TeachBack })));
const ConceptMap = lazy(() => import("@/pages/pack/ConceptMap").then((m) => ({ default: m.ConceptMap })));
const Learn = lazy(() => import("@/pages/pack/Learn").then((m) => ({ default: m.Learn })));
const Listen = lazy(() => import("@/pages/pack/Listen").then((m) => ({ default: m.Listen })));
const Onboarding = lazy(() => import("@/pages/Onboarding").then((m) => ({ default: m.Onboarding })));
const KernelLab = lazy(() => import("@/views/KernelLab").then((m) => ({ default: m.KernelLab })));
const Notes = lazy(() => import("@/pages/Notes").then((m) => ({ default: m.Notes })));
const Planner = lazy(() => import("@/pages/Planner").then((m) => ({ default: m.Planner })));
const TeacherHome = lazy(() => import("@/pages/workspace/TeacherHome").then((m) => ({ default: m.TeacherHome })));
const Plan = lazy(() => import("@/pages/workspace/Plan").then((m) => ({ default: m.Plan })));

function Later({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <Page>
          <div role="status" className="space-y-4">
            <p className="sr-only">Opening…</p>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-32 w-full" />
          </div>
        </Page>
      }
    >
      {children}
    </Suspense>
  );
}

function inShell(app: AppId | null, element: ReactNode) {
  return <ShellRoute>{app ? <RequireApp app={app}>{element}</RequireApp> : element}</ShellRoute>;
}

/** A focus layout: no shell, no dock. The page brings its own bar (a running test). */
function focused(element: ReactNode) {
  return <ShellRoute focus>{element}</ShellRoute>;
}

function NotFoundOutsideShell() {
  const location = useLocation();
  return <NotFound home={location.pathname.startsWith("/w/") ? "/" : "/sign-in"} />;
}

function Stub({ app }: { app: AppId }) {
  return <NotBuilt title={APP_BY_ID[app].label} wave={WAVE[app]} />;
}

/**
 * Routes from the screen specs: signed-out routes have no prefix, everything else is scoped by workspace
 * (`/w/:wid/...`). Every signed-in route is inside the shell. Dock apps are guarded by role.
 */
export function App() {
  useEffect(() => void refreshDeviceStatus(), []);
  // Recordings made offline are transcribed when the connection returns, wherever the learner is by then.
  useEffect(() => startDictationInbox(), []);
  if (!isConfigured) return <Setup />;

  return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/sign-in/finish" element={<SignInFinish />} />

      <Route element={<RequireAuth />}>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/w/:wid" element={<RootRedirect />} />

        <Route path="/w/:wid/welcome" element={inShell(null, <Welcome />)} />
        <Route path="/w/:wid/onboarding/:step" element={<ShellRoute showDock={false}><Later><Onboarding /></Later></ShellRoute>} />
        <Route path="/w/:wid/today" element={inShell("today", <Today />)} />
        <Route path="/w/:wid/planner" element={inShell("planner", <Later><Planner /></Later>)} />
        <Route path="/w/:wid/notes" element={inShell("notes", <Later><Notes /></Later>)} />
        <Route path="/w/:wid/home" element={inShell("home", <Later><TeacherHome /></Later>)} />
        <Route path="/w/:wid/plan" element={inShell("plan", <Later><Plan /></Later>)} />
        <Route path="/w/:wid/progress" element={inShell("progress", <Later><Progress /></Later>)} />
        <Route path="/w/:wid/snap" element={inShell("snap", <Later><Snap /></Later>)} />
        <Route path="/w/:wid/snap/:snapId" element={inShell("snap", <Later><Snap /></Later>)} />
        <Route path="/w/:wid/research" element={inShell(null, <Later><Research /></Later>)} />
        <Route path="/w/:wid/library" element={inShell("library", <Library />)} />
        <Route path="/w/:wid/packs/:packId" element={inShell("library", <Later><PackLayout /></Later>)}>
          <Route index element={<Later><PackHome /></Later>} />
          <Route path="learn/:conceptId" element={<Later><Learn /></Later>} />
          <Route path="learn/:conceptId/teach-back" element={<Later><TeachBack /></Later>} />
          <Route path="practice/:setId?" element={<Later><Practice /></Later>} />
          <Route path="cards" element={<Later><Cards /></Later>} />
          <Route path="map" element={<Later><ConceptMap /></Later>} />
          <Route path="listen" element={<Later><Listen /></Later>} />
        </Route>
        <Route path="/w/:wid/packs/:packId/*" element={inShell("library", <WorkspaceNotFound />)} />
        <Route path="/w/:wid/builder/new" element={inShell("builder", <Later><NewPack /></Later>)} />
        <Route path="/w/:wid/builder/:packId/build" element={inShell("builder", <Later><BuildProgress /></Later>)} />
        <Route path="/w/:wid/builder/:packId/review" element={inShell("builder", <Later><ReviewLayout /></Later>)}>
          <Route index element={<Later><ReviewIndex /></Later>} />
          <Route path="concept/:itemId" element={<Later><ConceptEditor /></Later>} />
          <Route path="question/:itemId" element={<Later><QuestionEditor /></Later>} />
          <Route path="diagram/:itemId" element={<Later><DiagramEditor /></Later>} />
          <Route path="questions" element={<Later><QuestionsList /></Later>} />
          <Route path="versions" element={<Later><Versions /></Later>} />
        </Route>
        <Route path="/w/:wid/batches" element={inShell("batches", <Later><Batches /></Later>)} />
        <Route path="/w/:wid/assignments" element={inShell("assignments", <Later><Assignments /></Later>)} />
        <Route path="/w/:wid/tests" element={inShell("tests", <Later><Tests /></Later>)} />
        <Route path="/w/:wid/tests/new" element={inShell("tests", <Later><TestBuilder /></Later>)} />
        <Route path="/w/:wid/tests/:testId/review" element={inShell("tests", <Later><TestReview /></Later>)} />
        <Route path="/w/:wid/tests/:testId/take" element={focused(<Later><TestTake /></Later>)} />
        <Route path="/w/:wid/insights" element={inShell("insights", <Later><Insights /></Later>)} />
        <Route path="/w/:wid/usage" element={inShell("usage", <Later><WorkspaceUsagePage /></Later>)} />
        <Route path="/w/:wid/members" element={inShell("members", <Later><Members /></Later>)} />
        <Route path="/w/:wid/policy" element={inShell("policy", <Later><Policy /></Later>)} />
        <Route path="/join/:token" element={inShell(null, <Later><Join /></Later>)} />
        {STUBS.map(({ app, path }) => (
          <Route key={path} path={`/w/:wid/${path}`} element={inShell(app, <Stub app={app} />)} />
        ))}
        {DEV_ROUTES && <Route path="/w/:wid/dev/kernel" element={inShell(null, <Later><KernelLab /></Later>)} />}
        {PackBuilderLab && (
          <Route
            path="/w/:wid/dev/pack-builder"
            element={inShell(
              null,
              <Suspense fallback={null}>
                <PackBuilderLab />
              </Suspense>,
            )}
          />
        )}

        <Route path="/settings" element={<Navigate to="/settings/device" replace />} />
        <Route path="/settings/device" element={inShell(null, <Device />)} />
        <Route path="/settings/usage" element={inShell(null, <Later><Usage /></Later>)} />
        <Route path="/settings/hybrid-lab" element={inShell(null, <Later><HybridLab /></Later>)} />
        <Route path="/settings/*" element={inShell(null, <NotBuilt title="Settings" wave="a later wave" />)} />

        <Route path="/w/:wid/*" element={inShell(null, <WorkspaceNotFound />)} />
      </Route>

      <Route path="*" element={<NotFoundOutsideShell />} />
    </Routes>
  );
}

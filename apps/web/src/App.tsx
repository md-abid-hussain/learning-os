import { useEffect, useMemo, useState } from "react";
import { useAuth } from "./auth/AuthProvider";
import { isConfigured } from "./firebase";
import { prepareDevice, refreshDeviceStatus, useRuntime, type DeviceStatus } from "./ai/runtime";
import { CommandPalette, PALETTE_ID, type Command } from "./shell/CommandPalette";
import { KernelLab } from "./views/KernelLab";

type View = "today" | "library" | "lab";

const DEVICE_COPY: Record<DeviceStatus, { chip: string; label: string }> = {
  checking: { chip: "chip", label: "Checking this device…" },
  unsupported: { chip: "chip chip-cloud", label: "Cloud tutoring" },
  downloadable: { chip: "chip chip-queued", label: "Offline tutoring not set up" },
  downloading: { chip: "chip chip-queued", label: "Getting this device ready" },
  ready: { chip: "chip chip-device", label: "Offline tutoring ready" },
};

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

function Setup() {
  return (
    <main className="center">
      <div className="card stack">
        <h1>Connect a Firebase project</h1>
        <p className="muted">Learning OS needs its own Firebase project before anyone can sign in. This is a one-time step for the developer.</p>
        <ol className="steps">
          <li>Create a project in the Firebase console and add a Web app.</li>
          <li>Enable Authentication (Google and Anonymous) and create a Firestore database.</li>
          <li>Open AI Logic, choose the Gemini Developer API, and finish the guided setup.</li>
          <li>Copy <code>apps/web/.env.example</code> to <code>apps/web/.env.local</code> and paste the web app's config values.</li>
          <li>Restart <code>pnpm dev</code>.</li>
        </ol>
      </div>
    </main>
  );
}

function SignIn() {
  const auth = useAuth();
  const [error, setError] = useState<string | null>(null);
  const attempt = (action: () => Promise<void>) => () =>
    action().catch((e) => setError(e instanceof Error ? e.message : "Sign-in didn't complete. Try again."));
  return (
    <main className="center">
      <div className="card stack">
        <h1>Learning OS</h1>
        <p className="muted">Turn your course material into study packs, then learn from them on this device, online or off.</p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={attempt(auth.signInWithGoogle)}>Sign in with Google</button>
          <button type="button" className="btn" onClick={attempt(auth.continueAsGuest)}>Try as a guest</button>
        </div>
        <p className="muted">Guests can keep everything by creating an account later.</p>
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
    </main>
  );
}

function DeviceCard() {
  const runtime = useRuntime();
  if (runtime.device === "ready" || runtime.device === "checking") return null;
  return (
    <div className="card stack">
      {runtime.device === "unsupported" && (
        <>
          <h2>This device will use cloud tutoring</h2>
          <p className="muted">The on-device model isn't available in this browser. Everything still works while you're online. For offline tutoring, use Chrome on a desktop computer.</p>
        </>
      )}
      {runtime.device === "downloadable" && (
        <>
          <h2>Set up offline tutoring</h2>
          <p className="muted">Download the on-device model once (a few gigabytes). After that, hints, explanations and grading work without internet and cost nothing. You can keep using the app while it downloads.</p>
          <div><button type="button" className="btn btn-primary" onClick={() => void prepareDevice()}>Get this device ready</button></div>
        </>
      )}
      {runtime.device === "downloading" && (
        <>
          <h2>Getting this device ready for offline tutoring</h2>
          <progress value={runtime.downloadProgress} max={1} aria-label="Model download progress" />
          <p className="muted">{Math.round(runtime.downloadProgress * 100)}% downloaded. You can keep studying; the cloud answers until this finishes.</p>
        </>
      )}
    </div>
  );
}

function Today({ name }: { name: string }) {
  return (
    <div className="stack">
      <div>
        <h1>Today</h1>
        <p className="muted">Welcome{name ? `, ${name}` : ""}. Your study plan will appear here.</p>
      </div>
      <DeviceCard />
      <div className="card empty">
        <h2>No study plan yet</h2>
        <p className="muted">A plan is built from the packs in your library and what you've <span className="mark">already mastered</span>. Add your first pack to get one.</p>
      </div>
    </div>
  );
}

function Library() {
  return (
    <div className="stack">
      <div>
        <h1>Library</h1>
        <p className="muted">Study packs you've built or been assigned.</p>
      </div>
      <div className="card empty">
        <h2>No packs yet</h2>
        <p className="muted">Soon you'll be able to add notes or a PDF here and turn them into a pack with explanations, questions and hints.</p>
      </div>
    </div>
  );
}

export function App() {
  const auth = useAuth();
  const runtime = useRuntime();
  const [view, setView] = useState<View>("today");

  useEffect(() => void refreshDeviceStatus(), []);

  const commands = useMemo<Command[]>(
    () => [
      { id: "today", label: "Go to Today", hint: "Plan", run: () => setView("today") },
      { id: "library", label: "Go to Library", hint: "Packs", run: () => setView("library") },
      { id: "lab", label: "Open Kernel lab", hint: "Test a prompt", run: () => setView("lab") },
      { id: "prepare", label: "Set up offline tutoring", hint: "Download the on-device model", run: () => void prepareDevice() },
      { id: "signout", label: "Sign out", run: () => void auth.signOutUser() },
    ],
    [auth],
  );

  if (!isConfigured) return <Setup />;
  if (auth.status === "loading") return <main className="center"><p className="muted" role="status">Opening your workspace…</p></main>;
  if (auth.status === "signed-out") return <SignIn />;

  const device = DEVICE_COPY[runtime.device];
  const nav: { id: View; label: string; d: string }[] = [
    { id: "today", label: "Today", d: "M4 11.5 12 5l8 6.5V20H4z" },
    { id: "library", label: "Library", d: "M5 4h4v16H5zM10.5 4h4v16h-4zM16 6l3.5-1 3 13.5-3.5 1z" },
    { id: "lab", label: "Lab", d: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" },
  ];

  return (
    <div className="shell">
      <a className="skip-link" href="#stage">Skip to content</a>
      <nav className="dock" aria-label="Apps">
        <img className="dock-logo" src="/icon.svg" alt="" />
        {nav.map((item) => (
          <button key={item.id} type="button" aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)}>
            <Icon d={item.d} />
            {item.label}
          </button>
        ))}
      </nav>

      <header className="status">
        <span className="workspace">{auth.workspace?.name ?? "Personal"}</span>
        <button type="button" className="btn command-trigger" {...({ command: "show-modal", commandfor: PALETTE_ID } as object)}>
          <span>Go to, or do something…</span>
          <kbd>Ctrl K</kbd>
        </button>
        <span className="spacer" />
        <span className={runtime.online ? "chip" : "chip chip-queued"} role="status">{runtime.online ? "Online" : "Offline"}</span>
        {runtime.queued > 0 && <span className="chip chip-queued">{runtime.queued} waiting</span>}
        <span className={device.chip} role="status">{device.label}</span>
        {auth.user?.isAnonymous ? (
          <button type="button" className="btn" onClick={() => void auth.upgradeGuest()}>Create account</button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => void auth.signOutUser()}>Sign out</button>
        )}
      </header>

      <main className="stage" id="stage" tabIndex={-1}>
        {auth.workspaceError && (
          <p className="notice" role="alert" style={{ marginBottom: 16 }}>
            Your workspace couldn't be opened, so nothing will sync yet. ({auth.workspaceError})
          </p>
        )}
        {view === "today" && <Today name={auth.user?.displayName?.split(" ")[0] ?? ""} />}
        {view === "library" && <Library />}
        {view === "lab" && <KernelLab />}
      </main>

      <CommandPalette commands={commands} />
    </div>
  );
}

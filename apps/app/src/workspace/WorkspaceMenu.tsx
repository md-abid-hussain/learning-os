import { Building2, Plus, UserRound, Users } from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/auth/firebase";
import { Button } from "@/components/ui/button";
import { createGroupWorkspace } from "./groups";
import { useMemberships } from "./MembershipProvider";
import type { WorkspaceSummary } from "./types";
import { pageControl, useWorkspace } from "./useWorkspace";
import { setActiveWorkspace } from "@/data/device";

const itemClass = "flex h-10 cursor-default items-center gap-2.5 rounded-control px-3 text-small outline-none data-[highlighted]:bg-surface-2";
const ROLE_LABEL: Record<WorkspaceSummary["role"], string> = { owner: "Owner", admin: "Admin", teacher: "Teacher", learner: "Learner" };
const Icon = ({ type }: { type: WorkspaceSummary["type"] }) => {
  const C = type === "org" ? Building2 : type === "group" ? Users : UserRound;
  return <C aria-hidden="true" className="size-4 shrink-0" />;
};

/** The workspace list inside the account menu: Personal, then groups and organisations, each with the person's role there. */
export function WorkspaceSection({ onCreate }: { onCreate(): void }) {
  const { workspace, all, switchTo } = useWorkspace();
  const { status } = useMemberships();
  const shown = all.some((w) => w.id === workspace.id) ? all : [...all, workspace];
  return (
    <>
      <DropdownMenu.Label className="px-3 pb-1 pt-2 text-caption font-medium tracking-[0.06em] text-ink-2">WORKSPACE</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={workspace.id} onValueChange={switchTo}>
        {shown.map((w) => (
          <DropdownMenu.RadioItem key={w.id} value={w.id} className={`${itemClass} justify-between data-[state=checked]:font-semibold`}>
            <span className="flex min-w-0 items-center gap-2.5">
              <Icon type={w.type} />
              <span className="truncate">{w.name}</span>
            </span>
            <span className="shrink-0 text-caption text-ink-2">{w.type === "personal" ? "" : ROLE_LABEL[w.role]}</span>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
      {status === "error" ? <div className="px-3 pb-1 text-caption text-ink-2">Could not refresh your workspaces.</div> : null}
      <DropdownMenu.Item className={itemClass} onSelect={onCreate}>
        <Plus aria-hidden="true" className="size-4" />
        New workspace
      </DropdownMenu.Item>
      <DropdownMenu.Separator className="my-1 h-px bg-line" />
    </>
  );
}

const MESSAGE: Record<string, string> = {
  guest: "Sign in to create a workspace.",
  invalid: "Give the workspace a name.",
  denied: "This account cannot create workspaces yet.",
  offline: "Could not reach the server. Check your connection and try again.",
};

/** "New workspace": a group (a class or study group) or an organisation (a school or college). The creator is its Owner. */
export function CreateWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const { user } = useAuth();
  const { reload } = useMemberships();
  const [name, setName] = useState("");
  const [type, setType] = useState<"group" | "org">("group");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    const services = getServices();
    if (!user || !services || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const made = await createGroupWorkspace(services.db, { uid: user.uid, displayName: user.displayName, isAnonymous: user.isAnonymous }, name, type);
      reload();
      onOpenChange(false);
      setName("");
      // A new workspace starts empty, on its own device database: open it.
      setActiveWorkspace(user.uid, made.id);
      pageControl.reload();
    } catch (err) {
      setError(MESSAGE[(err as { code?: string }).code ?? "offline"] ?? MESSAGE.offline!);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 rounded-sheet border border-line bg-surface p-6 shadow-float">
          <form onSubmit={(e) => void create(e)} className="space-y-4">
            <Dialog.Title className="font-serif text-h3">New workspace</Dialog.Title>
            <Dialog.Description className="text-small text-ink-2">You will be its Owner. Courses and sources in it stay apart from your Personal ones.</Dialog.Description>
            <label className="block text-small font-medium">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus disabled={busy} placeholder="Maths study group" className="mt-1 h-10 w-full rounded-control border border-line bg-surface px-3 text-body" />
            </label>
            <div role="radiogroup" aria-label="Kind" className="flex gap-2">
              {(
                [
                  ["group", "Group"],
                  ["org", "Organisation"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={type === value}
                  onClick={() => setType(value)}
                  disabled={busy}
                  className={`h-8 rounded-full border px-3 text-small transition-colors ${type === value ? "border-ink bg-surface-2 font-semibold" : "border-line text-ink-2 hover:text-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {error ? (
              <p role="alert" className="text-small text-ink-2">
                {error}
              </p>
            ) : null}
            <div className="flex gap-3">
              <Button type="submit" disabled={busy || !name.trim()}>
                {busy ? "Creating…" : "Create"}
              </Button>
              <Dialog.Close asChild>
                <Button type="button" variant="ghost" disabled={busy}>
                  Cancel
                </Button>
              </Dialog.Close>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

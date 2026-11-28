import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { REBUILD_TASK_KINDS, REFUSAL_WORDS, startFor, startRefusal, TASK_PROFILES, type StartSetting, type TaskKind } from "@learning-os/kernel";
import { currentModels, remoteStatus } from "@/kernel/remoteSettings";
import { clearLocalStarts, localStarts, remoteStarts, setLocalStart, useStartSwitches } from "@/kernel/startSwitches";
import { cn } from "@/lib/utils";

/** Plumbing kinds a person never runs; they stay as the table says. */
const HIDDEN = new Set<TaskKind>(["warmup", "probe", ...REBUILD_TASK_KINDS]);
type Choice = "follow" | StartSetting;

const REMOTE_WORDS = { "not-loaded": "not loaded", unsupported: "unsupported here", failed: "not fetched, defaults apply", applied: "loaded" } as const;

const PILLS: { value: Choice; label: string; on: string }[] = [
  { value: "follow", label: "Policy", on: "border-ink bg-surface-2 text-ink" },
  { value: "device", label: "Device", on: "border-device bg-device-soft text-device" },
  { value: "cloud", label: "Cloud", on: "border-cloud bg-cloud-soft text-cloud" },
];

/**
 * Per task, where it starts: the Kernel's policy, or the device, or the cloud. A choice applies to the next task, shows in every
 * trace, stays in this browser and beats Remote Config. The hard limits hold: a kind that never leaves the device cannot be sent
 * to the cloud, one the device cannot do cannot be sent to it, and offline always means the device. Collapsed until opened.
 */
export function StartSwitches() {
  const [open, setOpen] = useState(false);
  const starts = useStartSwitches();
  const local = localStarts();
  const remote = remoteStarts();
  const models = currentModels();
  const kinds = (Object.keys(TASK_PROFILES) as TaskKind[]).filter((kind) => !HIDDEN.has(kind));
  const switched = Object.keys(local).length;

  return (
    <section className="rounded-[12px] border border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="start-switches"
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-full items-center justify-between gap-3 px-4 text-left text-small font-medium"
      >
        <span>
          Start switches
          <span className="ml-2 font-normal text-ink-2">{switched === 0 ? "following the policy" : `${switched} switched here`}</span>
        </span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-ink-2 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id="start-switches" className="flex flex-col gap-3 border-t border-line p-4">
          <p className="text-caption text-ink-2">For developers. A switch applies to the next task and stays in this browser. Some work never leaves the device, some the device cannot do, and offline always means the device.</p>
          <ul className="divide-y divide-line">
            {kinds.map((kind) => {
              const table = TASK_PROFILES[kind].start;
              const now = startFor(kind, { starts });
              const choice: Choice = local[kind] ?? "follow";
              const limit = startRefusal(kind, table === "device" ? "cloud" : "device");
              const by = now.source === "local" ? "this browser" : now.source === "remote" ? "Remote Config" : remote[kind] && !(kind in starts) ? "policy (Remote Config agrees)" : "policy";
              return (
                <li key={kind} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
                  <div className="min-w-0 basis-48 flex-1">
                    <div className="truncate text-small">{TASK_PROFILES[kind].label}</div>
                    <div className="truncate text-caption text-ink-2">
                      {now.start === "device" ? "Runs on the device" : "Runs in the cloud"}, {by}
                      {limit ? `, ${REFUSAL_WORDS[limit]}` : ""}
                    </div>
                  </div>
                  <div role="radiogroup" aria-label={`${TASK_PROFILES[kind].label}: where it starts`} className="flex gap-1.5">
                    {PILLS.map((p) => {
                      const refused = p.value !== "follow" && p.value !== table && startRefusal(kind, p.value) !== null;
                      return (
                        <button
                          key={p.value}
                          type="button"
                          role="radio"
                          aria-checked={choice === p.value}
                          disabled={refused}
                          onClick={() => setLocalStart(kind, p.value === "follow" ? null : p.value)}
                          className={cn("h-8 rounded-full border px-3 text-caption font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40", choice === p.value ? p.on : "border-line text-ink-2 hover:text-ink")}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-2">
            <button type="button" disabled={switched === 0} onClick={clearLocalStarts} className="h-8 rounded-full border border-line px-3 font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-40">
              Follow the policy everywhere
            </button>
            <span>Remote Config: {REMOTE_WORDS[remoteStatus()]}</span>
          </div>
          <p className="text-caption text-ink-2">
            Cloud models: <span className="font-mono">{models.cloudFast}</span> fast, <span className="font-mono">{models.cloudSmart}</span> smart, <span className="font-mono">{models.cloudTools}</span> tools
            {models.cloudDeep ? (
              <>
                , <span className="font-mono">{models.cloudDeep}</span> deep
              </>
            ) : null}
            .
          </p>
        </div>
      )}
    </section>
  );
}

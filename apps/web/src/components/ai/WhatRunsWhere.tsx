import { useState } from "react";
import { effectiveProfile, REBUILD_TASK_KINDS, startFor, TASK_PROFILES, type EscalationReason, type Env, type TaskProfile } from "@learning-os/kernel";
import { useStartSwitches } from "@/ai/startSwitches";
import { autoCloudCheck } from "@/study/cloudCheckSetting";

/** Kinds that are the app's own plumbing, not something a person runs. */
const HIDDEN = new Set<string>(["warmup", "probe", ...REBUILD_TASK_KINDS]);

const ESCALATION_WORDS: Record<EscalationReason, string> = {
  "invalid-output": "its answer is still unusable after a second try",
  "low-confidence": "the device is unsure of a grade and you ask for a check",
  "no-first-word": "the device takes too long to start",
};

export interface PolicyRow {
  what: string;
  summary: string;
  starts: "On this device" | "The cloud";
  /** When it moves to the cloud, in plain words; empty for work that starts there or never moves. */
  moves: string[];
  /** Who switched this kind away from the policy table, when someone did. */
  switchedBy?: "local" | "remote";
}

/** The rows of "What runs where", one per kind of work, made from the Kernel's policy table so the page cannot drift from the code. */
export function policyRows(profiles: Record<string, TaskProfile> = TASK_PROFILES, starts: Env["starts"] = {}): PolicyRow[] {
  const rows = new Map<string, PolicyRow>();
  for (const table of Object.values(profiles)) {
    if (HIDDEN.has(table.kind) || rows.has(table.label)) continue;
    // Switches only apply to the real table; a table passed in (a test) is shown as it is.
    const switched: { start?: "device" | "cloud"; source?: "local" | "remote" } = profiles === TASK_PROFILES ? startFor(table.kind, { starts }) : {};
    const profile = profiles === TASK_PROFILES ? effectiveProfile(table.kind, { starts }) : table;
    const onDevice = (switched.start ?? profile.start) === "device";
    const moves: string[] = [];
    if (onDevice && !profile.staysOnDevice) {
      // Long input to a chunkable kind is split on the device, so size alone never moves it.
      if (!profile.chunkable) moves.push("the input is too long for this device");
      for (const reason of profile.escalatesOn) moves.push(ESCALATION_WORDS[reason]);
    }
    rows.set(profile.label, {
      what: profile.label,
      summary: profile.summary,
      starts: onDevice ? "On this device" : "The cloud",
      moves,
      ...(switched.source ? { switchedBy: switched.source } : {}),
    });
  }
  return [...rows.values()].sort((a, b) => Number(a.starts === "The cloud") - Number(b.starts === "The cloud"));
}

/**
 * Which kind of work runs where, and when something that starts on the device moves to the cloud. It never moves offline, and
 * never when a workspace keeps its work on the device.
 */
export function WhatRunsWhere() {
  const starts = useStartSwitches();
  const rows = policyRows(TASK_PROFILES, starts);
  const [auto, setAuto] = useState(autoCloudCheck.get());
  return (
    <div className="space-y-4">
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-body">
          <caption className="sr-only">What runs on this device and what runs in the cloud</caption>
          <thead>
            <tr className="border-b text-caption text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">
                Work
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Starts on
              </th>
              <th scope="col" className="py-2 font-medium">
                Moves to the cloud when
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={row.what}>
                <th scope="row" className="py-2 pr-4 align-top font-normal">
                  {row.what}
                </th>
                <td className="py-2 pr-4 align-top">
                  {row.starts}
                  {row.switchedBy && <span className="block text-caption text-muted-foreground">{row.switchedBy === "local" ? "Switched in this browser" : "Switched by Remote Config"}</span>}
                </td>
                <td className="py-2 align-top text-muted-foreground">{row.moves.length > 0 ? row.moves.join("; ") : row.starts === "The cloud" ? "It starts there" : "Never"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-caption text-muted-foreground">Offline, or when your work is kept on this device, nothing moves to the cloud: you get the on-device answer, or the task waits.</p>
      <label className="flex items-start gap-2 text-body pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={auto}
          onChange={(event) => {
            autoCloudCheck.set(event.target.checked);
            setAuto(event.target.checked);
          }}
        />
        <span>Let the cloud double-check a grade the device is unsure of, without asking each time</span>
      </label>
    </div>
  );
}

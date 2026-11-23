import { REBUILD_TASK_KINDS, REFUSAL_WORDS, startFor, startRefusal, TASK_PROFILES, type StartSetting, type TaskKind } from "@learning-os/kernel";
import { currentModels, remoteStatus } from "@/ai/remoteSettings";
import { clearLocalStarts, localStarts, remoteStarts, setLocalStart, useStartSwitches } from "@/ai/startSwitches";
import { Button } from "@/components/ui/button";

/** Plumbing kinds a person never runs; they stay as the table says. */
const HIDDEN = new Set<TaskKind>(["warmup", "probe", ...REBUILD_TASK_KINDS]);

type Choice = "follow" | StartSetting;

const REMOTE_WORDS = { "not-loaded": "not loaded yet", unsupported: "not supported in this browser", failed: "could not be fetched, so the code defaults apply", applied: "loaded" } as const;

/**
 * Developer only: choose, for each kind of task, whether it starts on the device or in the cloud, or follows the policy.
 * A choice applies at once, is kept in this browser only, and beats Remote Config. The hard limits hold: a kind that
 * never leaves the device cannot be sent to the cloud, a kind the device cannot do cannot be sent to it, and offline
 * still means the device.
 */
export function StartSwitchesPanel() {
  const starts = useStartSwitches();
  const local = localStarts();
  const remote = remoteStarts();
  const models = currentModels();
  const kinds = (Object.keys(TASK_PROFILES) as TaskKind[]).filter((kind) => !HIDDEN.has(kind));

  return (
    <div className="space-y-3">
      <p className="text-caption text-muted-foreground">
        Developer switches. They apply to the next task, show in every trace, and stay in this browser. They never break a limit: some work never leaves the device, some the device cannot do, and offline always means the device.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-body">
          <caption className="sr-only">Where each kind of task starts, with a developer switch for each</caption>
          <thead>
            <tr className="border-b text-caption text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">
                Task
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Policy
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Switch
              </th>
              <th scope="col" className="py-2 font-medium">
                Runs
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {kinds.map((kind) => {
              const table = TASK_PROFILES[kind].start;
              const now = startFor(kind, { starts });
              const choice: Choice = local[kind] ?? "follow";
              const limit = startRefusal(kind, table === "device" ? "cloud" : "device");
              const id = `start-${kind}`;
              return (
                <tr key={kind}>
                  <th scope="row" className="py-2 pr-4 align-top font-normal">
                    <label htmlFor={id}>
                      {TASK_PROFILES[kind].label}
                      <span className="block font-mono text-caption text-muted-foreground">{kind}</span>
                    </label>
                  </th>
                  <td className="py-2 pr-4 align-top">{table === "device" ? "Device" : "Cloud"}</td>
                  <td className="py-2 pr-4 align-top">
                    <select
                      id={id}
                      className="h-9 rounded-md border bg-background px-2 pointer-coarse:h-11"
                      value={choice}
                      onChange={(event) => setLocalStart(kind, event.target.value === "follow" ? null : (event.target.value as StartSetting))}
                    >
                      <option value="follow">Follow policy</option>
                      <option value="device" disabled={startRefusal(kind, "device") !== null && table !== "device"}>
                        Device
                      </option>
                      <option value="cloud" disabled={startRefusal(kind, "cloud") !== null && table !== "cloud"}>
                        Cloud
                      </option>
                    </select>
                    {limit && <span className="block text-caption text-muted-foreground">{REFUSAL_WORDS[limit]}</span>}
                  </td>
                  <td className="py-2 align-top">
                    {now.start === "device" ? "On this device" : "The cloud"}
                    {now.source ? (
                      <span className="block text-caption text-muted-foreground">{now.source === "local" ? "Switched in this browser" : "Switched by Remote Config"}</span>
                    ) : remote[kind] && !(kind in starts) ? (
                      <span className="block text-caption text-muted-foreground">Remote Config matches the policy</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="pointer-coarse:h-11" disabled={Object.keys(local).length === 0} onClick={clearLocalStarts}>
          Follow the policy everywhere
        </Button>
        <span className="text-caption text-muted-foreground">Remote Config: {REMOTE_WORDS[remoteStatus()]}.</span>
      </div>
      <p className="text-caption text-muted-foreground">
        Cloud models now: <span className="font-mono">{models.cloudFast}</span> (fast), <span className="font-mono">{models.cloudSmart}</span> (smart), <span className="font-mono">{models.cloudTools}</span> (tools)
        {models.cloudDeep ? (
          <>
            , <span className="font-mono">{models.cloudDeep}</span> (deep)
          </>
        ) : null}
        .
      </p>
    </div>
  );
}

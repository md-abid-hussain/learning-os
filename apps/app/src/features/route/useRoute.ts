import { useEffect, useState } from "react";
import { isConfigured } from "@/auth/firebase";
import { DAILY_CLOUD_ALLOWANCE, useRuntime } from "@/kernel/runtime";
import { cloudRunsToday, useMeter } from "@/kernel/shareMeter";
import { allowanceOf, deriveRouteState, routeAriaLabel } from "./model";

/** Everything the route control and sheet show, live from the Kernel runtime and this device's run counts. */
export function useRoute() {
  const runtime = useRuntime();
  const week = useMeter();
  const [now, setNow] = useState(() => Date.now());
  const running = runtime.inflight.length > 0;

  // A live timer only while something runs; otherwise the control is static and costs nothing.
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [running]);

  // The chip shows the latest device call's first-word time, not the typical one kept for the sheet: after a faster run it
  // must not keep saying "slow". No call since the page loaded: no time.
  const latest = runtime.traces.find((t) => t.kind !== "warmup" && t.target === "device" && !t.fellBack && t.firstChunkMs !== null);
  const allowance = allowanceOf(cloudRunsToday(now), DAILY_CLOUD_ALLOWANCE, now);
  const state = deriveRouteState(
    {
      online: runtime.online,
      device: runtime.device,
      downloadProgress: runtime.downloadProgress,
      deviceSpeed: runtime.deviceSpeed,
      firstWordMs: latest?.firstChunkMs ?? null,
      routePref: runtime.routePref,
      inflight: runtime.inflight,
      queued: runtime.queued,
      cloudLeft: allowance.left,
      aiConfigured: isConfigured,
      warming: runtime.warmingUp || (runtime.inflight[0]?.target === "device" && !runtime.deviceWarm),
      typicalMs: runtime.firstWordMs,
    },
    now,
  );
  return { runtime, week, state, allowance, label: routeAriaLabel(state), running, aiConfigured: isConfigured };
}

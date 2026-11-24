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

  const allowance = allowanceOf(cloudRunsToday(now), DAILY_CLOUD_ALLOWANCE, now);
  const state = deriveRouteState(
    {
      online: runtime.online,
      device: runtime.device,
      downloadProgress: runtime.downloadProgress,
      deviceSpeed: runtime.deviceSpeed,
      firstWordMs: runtime.firstWordMs,
      routePref: runtime.routePref,
      inflight: runtime.inflight,
      queued: runtime.queued,
      cloudLeft: allowance.left,
      aiConfigured: isConfigured,
    },
    now,
  );
  return { runtime, week, state, allowance, label: routeAriaLabel(state), running, aiConfigured: isConfigured };
}

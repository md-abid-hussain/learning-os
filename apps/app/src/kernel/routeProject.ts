import type { Trace } from "@learning-os/kernel";

/**
 * Which Firebase project served a cloud result, for the route chip and the Lab (development only: in production every class
 * runs on the default project). The runtime registers the lookup; screens only read it, so they do not import the runtime.
 */
let lookup: ((trace: Pick<Trace, "target" | "modelClass">) => "credits" | null) | null = null;

export function setProjectLookup(fn: typeof lookup): void {
  lookup = fn;
}

export function projectOfTrace(trace: Pick<Trace, "target" | "modelClass">): "credits" | null {
  if (!import.meta.env.DEV || !lookup) return null;
  return lookup(trace);
}

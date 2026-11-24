import { ops, type OpInput, type OpName, type OpOutput } from "./ops";

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();

function start(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === "undefined") return null;
  try {
    worker = new Worker(new URL("./cpu.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; value?: never; error?: string }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (!w) return;
      if (e.data.ok) w.resolve(e.data.value as never);
      else w.reject(new Error(e.data.error));
    };
    worker.onerror = () => {
      // The worker died: fail what waits, and start a new one next time.
      for (const w of waiting.values()) w.reject(new Error("The background worker stopped."));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Run one op in the CPU worker, or on this thread where there is no worker (tests, old browsers). */
export function cpu<K extends OpName>(op: K, input: OpInput<K>): Promise<Awaited<OpOutput<K>>> {
  const w = start();
  if (!w) return Promise.resolve((ops[op] as (i: OpInput<K>) => OpOutput<K>)(input)) as Promise<Awaited<OpOutput<K>>>;
  const id = ++next;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: never) => void, reject });
    w.postMessage({ id, op, input });
  });
}

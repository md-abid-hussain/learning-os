import { ops, type OpName } from "./ops";

/** The CPU worker: parsing, chunking and layout off the UI thread. No model calls (the Prompt API is not available in workers). */
self.onmessage = (event: MessageEvent<{ id: number; op: OpName; input: never }>) => {
  const { id, op, input } = event.data;
  try {
    const run = ops[op] as (i: never) => unknown;
    self.postMessage({ id, ok: true, value: run(input) });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};

import { layoutFlow } from "@/visuals/flowLayout";
import { chunkText, htmlToText } from "./text";

/** What the CPU worker can do. Plain data in, plain data out: the same table runs in the worker and, as a fallback, on the main thread. */
export const ops = {
  chunk: (p: { sourceId: string; text: string }) => chunkText(p.sourceId, p.text),
  htmlToText: (p: { html: string }) => htmlToText(p.html),
  layout: (p: Parameters<typeof layoutFlow>[0]) => layoutFlow(p),
} as const;

export type Ops = typeof ops;
export type OpName = keyof Ops;
export type OpInput<K extends OpName> = Parameters<Ops[K]>[0];
export type OpOutput<K extends OpName> = ReturnType<Ops[K]>;

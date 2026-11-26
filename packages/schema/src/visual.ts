import { z } from "zod";
import { EntityId } from "./ids";
import { checkExprOverDomain } from "./expr";

/**
 * Visual blocks: the data a model returns for the app to draw (design-direction.md section 11, architecture.md section 8).
 * The model emits data, never code: no HTML, no script, no URLs inside blocks. Every block has caps. A block that fails
 * validation is reported and dropped by `parseVisualEnvelope`, and the written answer stands without it.
 */

export const VISUAL_VERSION = 1;
export const MAX_BLOCKS_PER_MESSAGE = 12;
export const MAX_ENVELOPE_BYTES = 60 * 1024;

export const BLOCK_TYPES = ["flow", "mermaid", "chart", "math", "plot", "geometry", "code", "table", "timeline", "steps", "sim", "cards", "quiz", "callout"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** Caps per block, in one place so the renderers and the prompts can read them. */
export const BLOCK_CAPS = {
  text: 240,
  detail: 600,
  flowNodes: 60,
  flowEdges: 120,
  mermaidBytes: 4 * 1024,
  chartSeries: 8,
  chartPoints: 200,
  mathBytes: 2 * 1024,
  plotFunctions: 6,
  geometryObjects: 40,
  codeLines: 200,
  codeBytes: 12 * 1024,
  tableColumns: 12,
  tableRows: 50,
  timelineEvents: 30,
  steps: 12,
  cards: 20,
  quizQuestions: 10,
  callout: 400,
} as const;

const Id = z.string().regex(/^[a-z0-9_-]{1,40}$/, "id: lowercase letters, digits, - and _ (1 to 40)");
const bytes = (s: string): number => new TextEncoder().encode(s).length;

/** Markup the model must not put in a text field: an HTML tag, comment or processing instruction, or a script URL. */
const MARKUP = /<[a-zA-Z!/?]|javascript\s*:|data\s*:\s*text\/html/i;
export const hasMarkup = (s: string): boolean => MARKUP.test(s);

const plain = (max: number) => z.string().max(max).refine((s) => !hasMarkup(s), "markup is not allowed in text");
const Text = plain(BLOCK_CAPS.text);
const Detail = plain(BLOCK_CAPS.detail);
const Num = z.number().finite();

// ------------------------------------------------------------------------------------------------ flow

const FlowNode = z.strictObject({
  id: Id,
  label: Text,
  kind: z.enum(["step", "decision", "concept", "unit", "start", "end"]).default("step"),
  detail: Detail.optional(),
  /** Links only to our own ids. */
  link: z.strictObject({ unitId: EntityId }).optional(),
});
const FlowEdge = z.strictObject({ from: Id, to: Id, label: Text.optional() });

/** The first cycle found as a list of node ids, or null when the directed graph is acyclic. */
export function findCycle(nodeIds: readonly string[], edges: readonly { from: string; to: string }[]): string[] | null {
  const next = new Map<string, string[]>();
  for (const id of nodeIds) next.set(id, []);
  for (const e of edges) next.get(e.from)?.push(e.to);
  const state = new Map<string, 1 | 2>(); // 1 = on the path, 2 = done
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    state.set(id, 1);
    path.push(id);
    for (const to of next.get(id) ?? []) {
      if (state.get(to) === 1) return [...path.slice(path.indexOf(to)), to];
      if (!state.has(to)) {
        const found = visit(to);
        if (found) return found;
      }
    }
    path.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of nodeIds) {
    if (!state.has(id)) {
      const found = visit(id);
      if (found) return found;
    }
  }
  return null;
}

export const FlowBlockSchema = z
  .strictObject({
    type: z.literal("flow"),
    layout: z.enum(["tree", "radial", "dag"]).default("dag"),
    title: Text.optional(),
    nodes: z.array(FlowNode).min(1).max(BLOCK_CAPS.flowNodes),
    edges: z.array(FlowEdge).max(BLOCK_CAPS.flowEdges),
  })
  .superRefine((b, ctx) => {
    const ids = new Set<string>();
    for (const [i, n] of b.nodes.entries()) {
      if (ids.has(n.id)) ctx.addIssue({ code: "custom", message: `duplicate node id ${n.id}`, path: ["nodes", i, "id"] });
      ids.add(n.id);
    }
    for (const [i, e] of b.edges.entries()) {
      if (!ids.has(e.from)) ctx.addIssue({ code: "custom", message: `edge from unknown node ${e.from}`, path: ["edges", i, "from"] });
      if (!ids.has(e.to)) ctx.addIssue({ code: "custom", message: `edge to unknown node ${e.to}`, path: ["edges", i, "to"] });
    }
    // A radial map may loop back; a dag or a tree may not.
    if (b.layout !== "radial") {
      const cycle = findCycle(
        b.nodes.map((n) => n.id),
        b.edges,
      );
      if (cycle) ctx.addIssue({ code: "custom", message: `cycle: ${cycle.join(" > ")}`, path: ["edges"] });
    }
  });

// ------------------------------------------------------------------------------------------------ mermaid

export const MERMAID_DIAGRAMS = ["sequenceDiagram", "stateDiagram-v2", "stateDiagram", "classDiagram", "erDiagram", "flowchart", "graph"] as const;
export const MermaidBlockSchema = z.strictObject({
  type: z.literal("mermaid"),
  title: Text.optional(),
  source: z
    .string()
    .min(1)
    .refine((s) => bytes(s) <= BLOCK_CAPS.mermaidBytes, "source over 4 KB")
    .refine((s) => (MERMAID_DIAGRAMS as readonly string[]).includes(s.trimStart().split(/\s/, 1)[0] ?? ""), "diagram type not allowed")
    .refine((s) => !/<\s*\/?\s*(script|iframe)|javascript\s*:|(?:^|;)\s*click\s|%%\{|@\{|url\s*\(|\bon\w+\s*=/im.test(s), "script, click handlers or url() are not allowed"),
});

// ------------------------------------------------------------------------------------------------ chart

export const ChartBlockSchema = z
  .strictObject({
    type: z.literal("chart"),
    kind: z.enum(["line", "bar", "area", "scatter", "pie", "progress"]),
    title: Text.optional(),
    xLabel: Text.optional(),
    yLabel: Text.optional(),
    series: z
      .array(
        z.strictObject({
          name: Text,
          points: z
            .array(z.strictObject({ x: z.union([Num, plain(60)]), y: Num }))
            .min(1)
            .max(BLOCK_CAPS.chartPoints),
        }),
      )
      .min(1)
      .max(BLOCK_CAPS.chartSeries),
  })
  .superRefine((b, ctx) => {
    if ((b.kind === "scatter" || b.kind === "line" || b.kind === "area") && b.series.some((s) => s.points.some((p) => typeof p.x !== "number"))) {
      ctx.addIssue({ code: "custom", message: `${b.kind} needs numeric x values`, path: ["series"] });
    }
    if (b.kind === "pie" && b.series.length > 1) ctx.addIssue({ code: "custom", message: "pie has one series", path: ["series"] });
    if (b.kind === "pie" && b.series[0]?.points.some((p) => p.y < 0)) ctx.addIssue({ code: "custom", message: "pie values cannot be negative", path: ["series"] });
  });

// ------------------------------------------------------------------------------------------------ math

export const MathBlockSchema = z.strictObject({
  type: z.literal("math"),
  /** TeX, rendered by KaTeX with `trust: false`. */
  tex: z
    .string()
    .min(1)
    .refine((s) => bytes(s) <= BLOCK_CAPS.mathBytes, "tex over 2 KB")
    .refine((s) => !/\\(href|url|includegraphics|input|include|write|def|newcommand|renewcommand|catcode|html\w*)\b/.test(s), "this TeX command is not allowed"),
  display: z.boolean().default(true),
  caption: Text.optional(),
});

// ------------------------------------------------------------------------------------------------ plot

const Axis = z.strictObject({ min: Num, max: Num, label: Text.optional() }).refine((a) => a.max > a.min, "max must be above min");
export const PlotBlockSchema = z
  .strictObject({
    type: z.literal("plot"),
    title: Text.optional(),
    x: Axis,
    y: Axis.optional(),
    functions: z
      .array(z.strictObject({ expr: z.string().min(1).max(120), label: Text.optional() }))
      .min(1)
      .max(BLOCK_CAPS.plotFunctions),
  })
  .superRefine((b, ctx) => {
    for (const [i, f] of b.functions.entries()) {
      const r = checkExprOverDomain(f.expr, b.x.min, b.x.max);
      if (!r.ok) ctx.addIssue({ code: "custom", message: `${f.expr}: ${r.reason}`, path: ["functions", i, "expr"] });
    }
  });

// ------------------------------------------------------------------------------------------------ geometry

const GeoObject = z.discriminatedUnion("shape", [
  z.strictObject({ shape: z.literal("point"), id: Id, x: Num, y: Num, label: Text.optional() }),
  z.strictObject({ shape: z.literal("segment"), id: Id, from: Id, to: Id, label: Text.optional() }),
  z.strictObject({ shape: z.literal("circle"), id: Id, center: Id, radius: Num.positive(), label: Text.optional() }),
  z.strictObject({ shape: z.literal("polygon"), id: Id, points: z.array(Id).min(3).max(12), label: Text.optional() }),
  z.strictObject({ shape: z.literal("angle"), id: Id, a: Id, vertex: Id, b: Id, label: Text.optional() }),
]);
export const GeometryBlockSchema = z
  .strictObject({
    type: z.literal("geometry"),
    title: Text.optional(),
    objects: z.array(GeoObject).min(1).max(BLOCK_CAPS.geometryObjects),
  })
  .superRefine((b, ctx) => {
    const points = new Set(b.objects.filter((o) => o.shape === "point").map((o) => o.id));
    const seen = new Set<string>();
    for (const [i, o] of b.objects.entries()) {
      if (seen.has(o.id)) ctx.addIssue({ code: "custom", message: `duplicate id ${o.id}`, path: ["objects", i, "id"] });
      seen.add(o.id);
      const refs = o.shape === "segment" ? [o.from, o.to] : o.shape === "circle" ? [o.center] : o.shape === "polygon" ? o.points : o.shape === "angle" ? [o.a, o.vertex, o.b] : [];
      for (const r of refs) if (!points.has(r)) ctx.addIssue({ code: "custom", message: `${o.id} refers to ${r}, which is not a point`, path: ["objects", i] });
    }
  });

// ------------------------------------------------------------------------------------------------ code

export const CODE_LANGUAGES = ["javascript", "typescript", "python", "c", "cpp", "java", "go", "rust", "sql", "bash", "html", "css", "json", "text"] as const;
/** Languages whose code can be run when the user presses Run (JavaScript in a sandboxed frame, Python in Pyodide). */
export const RUNNABLE_LANGUAGES = ["javascript", "python"] as const;
export const CodeBlockSchema = z
  .strictObject({
    type: z.literal("code"),
    language: z.enum(CODE_LANGUAGES),
    title: Text.optional(),
    /** Source text; shown as text, never as HTML. */
    source: z
      .string()
      .min(1)
      .refine((s) => bytes(s) <= BLOCK_CAPS.codeBytes, "source over 12 KB")
      .refine((s) => s.split("\n").length <= BLOCK_CAPS.codeLines, "more than 200 lines"),
    highlight: z.array(z.number().int().positive()).max(BLOCK_CAPS.codeLines).default([]),
    /** Offer a Run button. Runs only when the user presses it, never automatically. */
    runnable: z.boolean().default(false),
  })
  .superRefine((b, ctx) => {
    if (b.runnable && !(RUNNABLE_LANGUAGES as readonly string[]).includes(b.language)) ctx.addIssue({ code: "custom", message: `${b.language} cannot be run`, path: ["runnable"] });
    if (b.highlight.some((n) => n > b.source.split("\n").length)) ctx.addIssue({ code: "custom", message: "highlight beyond the last line", path: ["highlight"] });
  });

// ------------------------------------------------------------------------------------------------ table, timeline, steps

export const TableBlockSchema = z
  .strictObject({
    type: z.literal("table"),
    title: Text.optional(),
    columns: z.array(Text).min(1).max(BLOCK_CAPS.tableColumns),
    rows: z.array(z.array(Detail)).min(1).max(BLOCK_CAPS.tableRows),
  })
  .superRefine((b, ctx) => {
    for (const [i, r] of b.rows.entries()) {
      if (r.length !== b.columns.length) ctx.addIssue({ code: "custom", message: `row ${i + 1} has ${r.length} cells, expected ${b.columns.length}`, path: ["rows", i] });
    }
  });

export const TimelineBlockSchema = z.strictObject({
  type: z.literal("timeline"),
  title: Text.optional(),
  events: z
    .array(z.strictObject({ when: plain(60), label: Text, detail: Detail.optional() }))
    .min(1)
    .max(BLOCK_CAPS.timelineEvents),
});

export const StepsBlockSchema = z.strictObject({
  type: z.literal("steps"),
  title: Text.optional(),
  steps: z
    .array(z.strictObject({ text: Detail, math: z.string().max(400).optional(), why: Detail.optional() }))
    .min(1)
    .max(BLOCK_CAPS.steps),
});

// ------------------------------------------------------------------------------------------------ sim

/** The simulations the app ships; the model picks one and its numbers. Each parameter has bounds [min, max]. */
export const SIM_SPECS = {
  sorting: { n: [2, 50], seed: [0, 9999] },
  "graph-search": { nodes: [3, 20], seed: [0, 9999] },
  projectile: { speed: [1, 100], angle: [1, 89], gravity: [1, 30] },
  pendulum: { length: [0.1, 10], angle: [1, 80], gravity: [1, 30] },
  "rc-circuit": { resistance: [1, 1e6], capacitance: [1e-9, 1e-1], voltage: [0.1, 100] },
  cache: { size: [1, 64], seed: [0, 9999] },
} as const satisfies Record<string, Record<string, readonly [number, number]>>;
export type SimName = keyof typeof SIM_SPECS;
export const SIM_NAMES = Object.keys(SIM_SPECS) as [SimName, ...SimName[]];

export const SimBlockSchema = z
  .strictObject({
    type: z.literal("sim"),
    sim: z.enum(SIM_NAMES),
    title: Text.optional(),
    params: z.record(z.string().max(24), Num),
  })
  .superRefine((b, ctx) => {
    const spec: Record<string, readonly [number, number]> = SIM_SPECS[b.sim];
    for (const [k, v] of Object.entries(b.params)) {
      const range = Object.prototype.hasOwnProperty.call(spec, k) ? spec[k] : undefined;
      if (!range) ctx.addIssue({ code: "custom", message: `${b.sim} has no parameter ${k}`, path: ["params", k] });
      else if (v < range[0] || v > range[1]) ctx.addIssue({ code: "custom", message: `${k} must be between ${range[0]} and ${range[1]}`, path: ["params", k] });
    }
  });

// ------------------------------------------------------------------------------------------------ cards, quiz, callout

export const CardsBlockSchema = z.strictObject({
  type: z.literal("cards"),
  title: Text.optional(),
  cards: z
    .array(z.strictObject({ front: Detail, back: Detail }))
    .min(1)
    .max(BLOCK_CAPS.cards),
});

export const QuizBlockSchema = z.strictObject({
  type: z.literal("quiz"),
  title: Text.optional(),
  questions: z
    .array(
      z
        .strictObject({
          stem: Detail,
          choices: z.array(Text).min(2).max(6),
          answer: z.number().int().min(0),
          explanation: Detail.optional(),
        })
        .refine((q) => q.answer < q.choices.length, "answer is not one of the choices"),
    )
    .min(1)
    .max(BLOCK_CAPS.quizQuestions),
});

export const CalloutBlockSchema = z.strictObject({
  type: z.literal("callout"),
  tone: z.enum(["key", "warning", "tip"]).default("key"),
  text: plain(BLOCK_CAPS.callout),
});

// ------------------------------------------------------------------------------------------------ union and envelope

export const VisualBlockSchema = z.discriminatedUnion("type", [
  FlowBlockSchema,
  MermaidBlockSchema,
  ChartBlockSchema,
  MathBlockSchema,
  PlotBlockSchema,
  GeometryBlockSchema,
  CodeBlockSchema,
  TableBlockSchema,
  TimelineBlockSchema,
  StepsBlockSchema,
  SimBlockSchema,
  CardsBlockSchema,
  QuizBlockSchema,
  CalloutBlockSchema,
]);
export type VisualBlock = z.infer<typeof VisualBlockSchema>;
export type FlowBlock = z.infer<typeof FlowBlockSchema>;

export const VisualEnvelopeSchema = z
  .strictObject({
    v: z.literal(VISUAL_VERSION),
    blocks: z.array(VisualBlockSchema).max(MAX_BLOCKS_PER_MESSAGE),
  })
  .refine((e) => bytes(JSON.stringify(e)) <= MAX_ENVELOPE_BYTES, "envelope over 60 KB");
export type VisualEnvelope = z.infer<typeof VisualEnvelopeSchema>;

export interface RejectedBlock {
  /** Position in the input list. */
  index: number;
  /** The `type` the model claimed, when it was a string. */
  type: string | null;
  reason: string;
}

export interface ParsedEnvelope {
  envelope: VisualEnvelope;
  rejected: RejectedBlock[];
  /** False when the envelope itself was unusable (wrong shape or version): `envelope.blocks` is then empty. */
  ok: boolean;
}

const firstIssue = (e: z.ZodError): string => {
  const i = e.issues[0];
  if (!i) return "invalid";
  return `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`;
};

/**
 * The tolerant reader the screens use. Keeps every valid block, reports every invalid one (so the screen can show a
 * "could not draw this" card), and enforces the per-message caps: at most 12 blocks and 60 KB, counted from the first block;
 * blocks past a cap are rejected. Never throws.
 */
export function parseVisualEnvelope(input: unknown): ParsedEnvelope {
  const empty: VisualEnvelope = { v: VISUAL_VERSION, blocks: [] };
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { envelope: empty, rejected: [], ok: false };
  const raw = input as { v?: unknown; blocks?: unknown };
  if (raw.v !== VISUAL_VERSION || !Array.isArray(raw.blocks)) return { envelope: empty, rejected: [], ok: false };
  const blocks: VisualBlock[] = [];
  const rejected: RejectedBlock[] = [];
  let total = 0;
  for (const [index, item] of raw.blocks.entries()) {
    const claimed = typeof item === "object" && item !== null ? (item as { type?: unknown }).type : undefined;
    const type = typeof claimed === "string" ? claimed : null;
    if (blocks.length >= MAX_BLOCKS_PER_MESSAGE) {
      rejected.push({ index, type, reason: `more than ${MAX_BLOCKS_PER_MESSAGE} blocks` });
      continue;
    }
    const r = VisualBlockSchema.safeParse(item);
    if (!r.success) {
      rejected.push({ index, type, reason: type !== null && !(BLOCK_TYPES as readonly string[]).includes(type) ? `unknown block type ${type}` : firstIssue(r.error) });
      continue;
    }
    const size = bytes(JSON.stringify(r.data));
    if (total + size > MAX_ENVELOPE_BYTES) {
      rejected.push({ index, type, reason: "message over 60 KB of blocks" });
      continue;
    }
    total += size;
    blocks.push(r.data);
  }
  return { envelope: { v: VISUAL_VERSION, blocks }, rejected, ok: true };
}

/**
 * The JSON Schema handed to the model as `responseSchema` (cloud) or `responseConstraint` (device). Structural limits are in
 * it; refinements (cycles, expressions, markup) cannot be expressed, so the app validates anyway.
 */
export function visualEnvelopeJsonSchema(): Record<string, unknown> {
  const shape = z.strictObject({ v: z.literal(VISUAL_VERSION), blocks: z.array(VisualBlockSchema).max(MAX_BLOCKS_PER_MESSAGE) });
  return z.toJSONSchema(shape, { unrepresentable: "any", io: "input" }) as Record<string, unknown>;
}

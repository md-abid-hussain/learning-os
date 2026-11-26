import type { MasteryLevel } from "@learning-os/learner-model";
import type { Concept, Pack } from "@learning-os/schema";
import type { ConceptRow } from "./overview";
import { displayLocale } from "@/lib/locale";

/**
 * The concept map (S5.5): a pack's prerequisite graph, laid out and shaded by mastery. Everything here is plain arithmetic
 * on the pack and the learner's state, so the same pack always draws the same map, with no AI and no network.
 */

export const NODE_W = 160;
export const NODE_H = 44;
const GAP_X = 64;
const GAP_Y = 20;
const PAD = 8;

export interface MapNode {
  id: string;
  title: string;
  level: MasteryLevel;
  /** Column: how many steps of prerequisites lie behind it (0 for a concept that builds on nothing). */
  depth: number;
  x: number;
  y: number;
}

export interface MapEdge {
  /** The prerequisite. */
  from: string;
  /** The concept that builds on it. */
  to: string;
  /** SVG path from the prerequisite's right edge to the dependant's left edge. */
  d: string;
}

export interface MapLayout {
  nodes: MapNode[];
  edges: MapEdge[];
  width: number;
  height: number;
}

/** Prerequisites that exist in the pack, without repeats or a concept being its own prerequisite. */
function prerequisitesOf(concepts: readonly Concept[]): Map<string, string[]> {
  const ids = new Set(concepts.map((c) => c.id));
  return new Map(concepts.map((c) => [c.id, [...new Set(c.prerequisites)].filter((p) => ids.has(p) && p !== c.id)]));
}

/**
 * How many steps of prerequisites lie behind each concept. A loop in the pack's own data (the schema does not forbid one)
 * cannot hang the page: a concept met again while it is being worked out counts as depth 0 there.
 */
export function depths(concepts: readonly Concept[]): Map<string, number> {
  const pre = prerequisitesOf(concepts);
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const value = Math.max(-1, ...(pre.get(id) ?? []).map(depthOf)) + 1;
    visiting.delete(id);
    memo.set(id, value);
    return value;
  };
  for (const concept of concepts) depthOf(concept.id);
  return memo;
}

/**
 * Concepts in prerequisite order: a concept comes after everything it builds on, and otherwise keeps the pack's own order.
 * Concepts caught in a loop come last, in pack order.
 */
export function prerequisiteOrder(concepts: readonly Concept[]): Concept[] {
  const pre = prerequisitesOf(concepts);
  const placed = new Set<string>();
  const out: Concept[] = [];
  let remaining = [...concepts];
  while (remaining.length > 0) {
    const next = remaining.find((c) => (pre.get(c.id) ?? []).every((p) => placed.has(p)));
    if (!next) {
      out.push(...remaining);
      break;
    }
    out.push(next);
    placed.add(next.id);
    remaining = remaining.filter((c) => c !== next);
  }
  return out;
}

/** What a concept builds on, and what builds on it, in the pack's order. */
export function links(concepts: readonly Concept[], id: string): { buildsOn: Concept[]; leadsTo: Concept[] } {
  const pre = prerequisitesOf(concepts);
  const mine = new Set(pre.get(id) ?? []);
  return {
    buildsOn: concepts.filter((c) => mine.has(c.id)),
    leadsTo: concepts.filter((c) => (pre.get(c.id) ?? []).includes(id)),
  };
}

/**
 * Columns by depth, left to right, foundations first. Inside a column concepts are ordered to sit near what they build on
 * (the average row of their prerequisites), so lines stay short and cross little. The order is stable: ties keep the pack's order.
 */
export function layoutMap(rows: readonly ConceptRow[]): MapLayout {
  const concepts = rows.map((r) => r.concept);
  const pre = prerequisitesOf(concepts);
  const depth = depths(concepts);
  const columns: ConceptRow[][] = [];
  for (const row of rows) (columns[depth.get(row.concept.id) ?? 0] ??= []).push(row);

  const rowOf = new Map<string, number>();
  columns.forEach((column, c) => {
    if (c > 0) {
      const key = (row: ConceptRow) => {
        const above = (pre.get(row.concept.id) ?? []).flatMap((p) => rowOf.get(p) ?? []);
        return above.length ? above.reduce((a, b) => a + b, 0) / above.length : Number.POSITIVE_INFINITY;
      };
      const order = new Map(column.map((row, i) => [row, i]));
      column.sort((a, b) => key(a) - key(b) || order.get(a)! - order.get(b)!);
    }
    column.forEach((row, i) => rowOf.set(row.concept.id, i));
  });

  const nodes: MapNode[] = columns.flatMap((column, c) =>
    column.map((row, i) => ({
      id: row.concept.id,
      title: row.concept.title,
      level: row.mastery.level,
      depth: c,
      x: PAD + c * (NODE_W + GAP_X),
      y: PAD + i * (NODE_H + GAP_Y),
    })),
  );
  const at = new Map(nodes.map((n) => [n.id, n]));
  const edges: MapEdge[] = [];
  for (const node of nodes) {
    for (const p of pre.get(node.id) ?? []) {
      const from = at.get(p);
      if (!from) continue;
      const x1 = from.x + NODE_W;
      const y1 = from.y + NODE_H / 2;
      const x2 = node.x;
      const y2 = node.y + NODE_H / 2;
      const bend = Math.max(24, Math.abs(x2 - x1) / 2);
      edges.push({ from: p, to: node.id, d: `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` });
    }
  }

  const rowsMax = Math.max(1, ...columns.map((c) => c.length));
  return {
    nodes,
    edges,
    width: PAD * 2 + columns.length * NODE_W + Math.max(0, columns.length - 1) * GAP_X,
    height: PAD * 2 + rowsMax * NODE_H + (rowsMax - 1) * GAP_Y,
  };
}

/** A title cut into at most two lines of about `max` characters each, for a node that has room for two. */
export function wrapTitle(title: string, max = 17): [string, string?] {
  const words = title.trim().split(/\s+/);
  let first = "";
  let i = 0;
  while (i < words.length && (first ? `${first} ${words[i]}` : words[i]!).length <= max) first = first ? `${first} ${words[i++]}` : words[i++]!;
  if (!first) {
    // One long word: cut it.
    return [`${words[0]!.slice(0, max - 1)}…`];
  }
  const rest = words.slice(i).join(" ");
  if (!rest) return [first];
  return [first, rest.length <= max ? rest : `${rest.slice(0, max - 1).trimEnd()}…`];
}

const DAY = 86_400_000;

/** "Last practised Monday" for this week, "Last practised 3 March" before that, or "Not studied yet". The day and month are in the person's English variant (`displayLocale`; `locale` is for tests). */
export function lastPractisedNote(lastSeen: number | null, now: number, locale: string = displayLocale()): string {
  if (lastSeen === null) return "Not studied yet";
  const age = now - lastSeen;
  if (age < DAY && new Date(lastSeen).getDate() === new Date(now).getDate()) return "Last practised today";
  if (age < 7 * DAY) return `Last practised ${new Intl.DateTimeFormat(locale, { weekday: "long" }).format(lastSeen)}`;
  return `Last practised ${new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(lastSeen)}`;
}

export interface Citation {
  /** "p. 12", or "Source 2" when the reference has no page. */
  label: string;
  /** For screen readers: "Source: page 12". */
  name: string;
}

/**
 * Where in the learner's material a concept comes from. The pack keeps only an opaque id for each source file (the file
 * stays on the uploader's device), so sources are numbered in the order the pack cites them; a pack with one source names
 * just the page.
 */
export function citationsFor(pack: Pick<Pack, "concepts">, concept: Pick<Concept, "sourceRefs">): Citation[] {
  const sources = [...new Set(pack.concepts.flatMap((c) => c.sourceRefs.map((r) => r.sourceId)))];
  const many = sources.length > 1;
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const ref of concept.sourceRefs) {
    const n = sources.indexOf(ref.sourceId) + 1;
    const label = ref.page ? `${many ? `Source ${n}, ` : ""}p. ${ref.page}` : `Source ${n}`;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ label, name: ref.page ? `Source: ${many ? `source ${n}, ` : ""}page ${ref.page}` : `Source: source ${n}` });
  }
  return out;
}

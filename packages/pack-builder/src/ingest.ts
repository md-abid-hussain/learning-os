import type { Part } from "@learning-os/kernel";
import { sha256Hex } from "./ids";
import { delimitSource } from "./prompts";
import type { BuildLimits, SourceDescriptor, SourceInput, Unit } from "./types";

/** Ingest turns sources into units that each fit a request, and groups units into requests of at most 20 MB. */

export class IngestError extends Error {
  constructor(
    public code: "NO_SOURCES" | "BAD_SOURCE_ID" | "DUPLICATE_SOURCE" | "EMPTY_SOURCE" | "PART_TOO_LARGE" | "BAD_PAGES",
    message: string,
  ) {
    super(message);
    this.name = "IngestError";
  }
}

const encoder = new TextEncoder();

/**
 * What a binary part costs in a request. The request carries base64, not the decoded bytes (a third larger), so the
 * 20 MB bound is measured on the encoded length.
 */
function base64Bytes(base64: string): number {
  return base64.length;
}

/** Source ids end up in markers and instructions, so they are restricted to a plain safe set. */
const SOURCE_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Split text at paragraph breaks into pieces of at most `max` characters; an overlong paragraph is cut at a sentence or word. */
export function splitText(text: string, max: number): string[] {
  const pieces: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) pieces.push(current);
    current = "";
  };
  for (const paragraph of text.split(/\n{2,}/)) {
    let rest = paragraph;
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("\n"), window.lastIndexOf(" "));
      const at = cut > 0 ? cut + 1 : max;
      push();
      pieces.push(rest.slice(0, at));
      rest = rest.slice(at).trimStart();
    }
    if (!rest.trim()) continue;
    if (current && current.length + 2 + rest.length > max) push();
    current = current ? `${current}\n\n${rest}` : rest;
  }
  push();
  return pieces;
}

async function fingerprint(source: SourceInput): Promise<{ hash: string; bytes: number }> {
  if (source.kind === "text") return { hash: await sha256Hex(source.text), bytes: encoder.encode(source.text).length };
  if (source.kind === "pages") {
    const body = source.pages.map((p) => `${p.page}:${p.mimeType}:${p.base64}`).join("|");
    return { hash: await sha256Hex(body), bytes: source.pages.reduce((n, p) => n + base64Bytes(p.base64), 0) };
  }
  const body = source.parts.map((p) => `${p.pageFrom}-${p.pageTo}:${p.base64}`).join("|");
  return { hash: await sha256Hex(body), bytes: source.parts.reduce((n, p) => n + base64Bytes(p.base64), 0) };
}

export interface Material {
  descriptors: SourceDescriptor[];
  units: Unit[];
  /** Unit ids grouped into requests that each fit the limit, in reading order. */
  batches: string[][];
  /** The request parts for some units, as delimited data. */
  partsFor(unitIds: string[]): Part[];
  /** The text of a text unit; undefined for pages and PDF parts. */
  textFor(unitId: string): string | undefined;
}

/**
 * Build the units and batches for a set of sources. Pure and repeatable: the same sources and limits always give
 * the same unit ids, which is how a resumed build knows it is looking at the same material.
 */
export async function buildMaterial(sources: SourceInput[], limits: BuildLimits): Promise<Material> {
  if (sources.length === 0) throw new IngestError("NO_SOURCES", "Add at least one source.");
  const ids = new Set<string>();
  const descriptors: SourceDescriptor[] = [];
  const units: Unit[] = [];
  const bodies = new Map<string, { sourceId: string; body: string | Part[] }>();

  for (const source of sources) {
    if (!SOURCE_ID.test(source.id)) throw new IngestError("BAD_SOURCE_ID", "A source id may only use letters, digits, dots, dashes and underscores (up to 64).");
    if (ids.has(source.id)) throw new IngestError("DUPLICATE_SOURCE", `Two sources share the id "${source.id}".`);
    ids.add(source.id);
    const { hash, bytes } = await fingerprint(source);
    descriptors.push({ id: source.id, kind: source.kind, ...(source.title ? { title: source.title } : {}), fingerprint: hash, bytes });

    if (source.kind === "text") {
      if (!source.text.trim()) throw new IngestError("EMPTY_SOURCE", `Source "${source.title ?? source.id}" has no text.`);
      splitText(source.text, limits.maxTextCharsPerUnit).forEach((piece, n) => {
        const id = `${source.id}-u${n + 1}`;
        units.push({ id, sourceId: source.id, label: `text part ${n + 1}`, bytes: encoder.encode(piece).length });
        bodies.set(id, { sourceId: source.id, body: piece });
      });
    } else if (source.kind === "pages") {
      if (source.pages.length === 0) throw new IngestError("EMPTY_SOURCE", `Source "${source.title ?? source.id}" has no pages.`);
      const seen = new Set<number>();
      for (const page of [...source.pages].sort((a, b) => a.page - b.page)) {
        if (!Number.isInteger(page.page) || page.page < 1 || seen.has(page.page)) {
          throw new IngestError("BAD_PAGES", `Source "${source.id}" has a missing or repeated page number (${page.page}).`);
        }
        seen.add(page.page);
        const id = `${source.id}-p${page.page}`;
        units.push({ id, sourceId: source.id, label: `page ${page.page}`, bytes: base64Bytes(page.base64), pageFrom: page.page, pageTo: page.page });
        bodies.set(id, { sourceId: source.id, body: [{ type: "image", mimeType: page.mimeType, base64: page.base64 }] });
      }
    } else {
      if (source.parts.length === 0) throw new IngestError("EMPTY_SOURCE", `Source "${source.title ?? source.id}" has no PDF parts.`);
      for (const part of [...source.parts].sort((a, b) => a.pageFrom - b.pageFrom)) {
        if (!(part.pageFrom >= 1 && part.pageTo >= part.pageFrom)) {
          throw new IngestError("BAD_PAGES", `Source "${source.id}" has a PDF part with a bad page range (${part.pageFrom}-${part.pageTo}).`);
        }
        const id = `${source.id}-p${part.pageFrom}-${part.pageTo}`;
        if (bodies.has(id)) throw new IngestError("BAD_PAGES", `Source "${source.id}" has the same PDF page range twice (${part.pageFrom}-${part.pageTo}).`);
        units.push({ id, sourceId: source.id, label: `pages ${part.pageFrom} to ${part.pageTo}`, bytes: base64Bytes(part.base64), pageFrom: part.pageFrom, pageTo: part.pageTo });
        bodies.set(id, { sourceId: source.id, body: [{ type: "file", mimeType: "application/pdf", base64: part.base64 }] });
      }
    }
  }

  // Leave a little room for the instructions that travel with the material.
  const room = limits.maxRequestBytes - Math.min(512 * 1024, Math.floor(limits.maxRequestBytes * 0.05));
  const tooBig = units.find((u) => u.bytes > room);
  if (tooBig) {
    throw new IngestError(
      "PART_TOO_LARGE",
      `${tooBig.label} of source "${tooBig.sourceId}" is ${(tooBig.bytes / 1048576).toFixed(1)} MB, over the ${(limits.maxRequestBytes / 1048576).toFixed(0)} MB limit for one request. Split it into smaller page ranges.`,
    );
  }

  const batches: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const unit of units) {
    if (current.length > 0 && size + unit.bytes > room) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(unit.id);
    size += unit.bytes;
  }
  if (current.length > 0) batches.push(current);

  const byUnit = new Map(units.map((u) => [u.id, u]));
  const fingerprints = new Map(descriptors.map((d) => [d.id, d.fingerprint]));
  return {
    descriptors,
    units,
    batches,
    textFor(unitId) {
      const body = bodies.get(unitId)?.body;
      return typeof body === "string" ? body : undefined;
    },
    partsFor(unitIds) {
      return unitIds.flatMap((unitId) => {
        const unit = byUnit.get(unitId);
        const entry = bodies.get(unitId);
        if (!unit || !entry) return [];
        return delimitSource({ sourceId: unit.sourceId, unitId, label: unit.label, body: entry.body, fingerprint: fingerprints.get(unit.sourceId) ?? "" });
      });
    },
  };
}

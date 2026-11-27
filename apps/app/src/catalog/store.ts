import {
  CATALOG_LIMITS,
  CATALOG_ORIGINS,
  CATALOG_SCHEMA_VERSION,
  CatalogBlockSchema,
  CatalogEntryDocSchema,
  CatalogIndexDocSchema,
  CatalogQuotaDocSchema,
  catalogDocKey,
  catalogKey,
  catalogQuotaDay,
  catalogSlug,
  type CatalogBlock,
  type CatalogKeyParts,
  type CatalogOrigin,
  type CatalogReportReason,
} from "@learning-os/schema";
import { matchTopic, type TopicMatch } from "./match";

/**
 * The shared topic catalog on the device (ADR-011): look a topic up before writing it, publish it after, report a bad one.
 * Everything read from Firestore is untrusted: an entry is used only when its document and its body both validate and its
 * key matches its own fields. Publishing refuses anything that is not marked shareable (built from an outline, a brief or
 * the web), so a topic built from the learner's own files or library never leaves the device (claim `privacy-stance`).
 */

/** One ready topic: the validated block plus who built it, for the "Ready now" label and the report button. */
export interface CatalogTopic {
  key: string;
  title: string;
  block: CatalogBlock;
  model: string;
  origin: CatalogOrigin;
}

export type PublishResult = "published" | "exists" | "capped" | "refused" | "skipped";

export interface PublishInput extends CatalogKeyParts {
  block: CatalogBlock;
  /** Where the content came from. Anything else (the learner's files, their library) is never published. */
  origin: CatalogOrigin | "files" | "library";
  model: string;
  /** The display form of the subject (the key uses its normalised form). */
  subjectLabel?: string;
}

/** What the store needs from Firestore, so tests can run without it. Paths are document paths. */
export interface CatalogIO {
  uid(): string | null;
  get(path: string): Promise<Record<string, unknown> | null>;
  /** One batch: the topic (create), the subject index (merge in one entry), the publisher's daily count (set). */
  commitPublish(w: { key: string; entry: Record<string, unknown>; subjectKey: string; index: Record<string, unknown>; quota: Record<string, unknown> }): Promise<void>;
  setReport(path: string, data: Record<string, unknown>): Promise<void>;
  /** The server-time sentinel the rules require for `createdAt` and `updatedAt`. */
  now(): unknown;
}

export interface CatalogStore {
  /** Every key of a subject with its title (one read; cached for the session). Empty when the subject has none or offline. */
  index(subject: string): Promise<Map<string, string>>;
  /** The keys of these topics that are in the catalog (from the subject index only: no topic reads). */
  ready(topics: readonly CatalogKeyParts[]): Promise<Set<string>>;
  /** For each topic (same order), the catalog topic it matches exactly or closely, from the subject index; null for none. */
  match(topics: readonly CatalogKeyParts[]): Promise<(TopicMatch | null)[]>;
  /** Validated topics for these keys (exact matches only). A key that is missing, invalid or unreadable is left out. */
  lookup(topics: readonly CatalogKeyParts[]): Promise<Map<string, CatalogTopic>>;
  /** Validated topics for keys already matched (for example a unit topic's `catalogKey`). */
  getMany(keys: readonly string[]): Promise<Map<string, CatalogTopic>>;
  publish(input: PublishInput): Promise<PublishResult>;
  report(key: string, reason: CatalogReportReason, note?: string): Promise<boolean>;
}

const isShareable = (o: PublishInput["origin"]): o is CatalogOrigin => (CATALOG_ORIGINS as readonly string[]).includes(o);

/** Parse one stored topic; null when anything about it is wrong. */
export function parseCatalogTopic(key: string, raw: unknown): CatalogTopic | null {
  const doc = CatalogEntryDocSchema.safeParse(raw);
  if (!doc.success || catalogDocKey(doc.data) !== key) return null;
  let body: unknown;
  try {
    body = JSON.parse(doc.data.body);
  } catch {
    return null;
  }
  const block = CatalogBlockSchema.safeParse(body);
  if (!block.success) return null;
  return { key, title: doc.data.title, block: block.data, model: doc.data.model, origin: doc.data.origin };
}

/** A published block is self-contained: no prerequisites and no source references (those point outside the topic). */
export function shareableBlock(block: CatalogBlock): CatalogBlock {
  return { ...block, concept: { ...block.concept, prerequisites: [], sourceRefs: [] } };
}

const subjectKeyOf = (subject: string) => catalogSlug(subject, CATALOG_LIMITS.subjectKey);

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** A read that has not answered by then counts as "not in the catalog" (the screen must not wait on it); it is asked again next time. */
export const CATALOG_READ_TIMEOUT_MS = 6000;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("catalog read timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export function createCatalogStore(io: CatalogIO, opts: { readTimeoutMs?: number } = {}): CatalogStore {
  const timeout = opts.readTimeoutMs ?? CATALOG_READ_TIMEOUT_MS;
  const indexes = new Map<string, Promise<Map<string, string>>>();
  /** Publishes go one at a time: each reads the daily count and writes the next one. */
  let queue: Promise<unknown> = Promise.resolve();

  const index = (subject: string): Promise<Map<string, string>> => {
    const sk = subjectKeyOf(subject);
    let hit = indexes.get(sk);
    if (!hit) {
      hit = within(io.get(`catalogIndex/${sk}`), timeout)
        .then((raw) => {
          const parsed = CatalogIndexDocSchema.safeParse(raw);
          return parsed.success ? new Map(Object.entries(parsed.data.entries)) : new Map<string, string>();
        })
        .catch(() => {
          indexes.delete(sk);
          return new Map<string, string>();
        });
      indexes.set(sk, hit);
    }
    return hit;
  };

  const remember = (subject: string, key: string, title: string) => {
    const sk = subjectKeyOf(subject);
    const cached = indexes.get(sk);
    indexes.set(sk, (cached ?? Promise.resolve(new Map<string, string>())).then((m) => new Map(m).set(key, title)));
  };

  const ready = async (topics: readonly CatalogKeyParts[]): Promise<Set<string>> => {
    const out = new Set<string>();
    const bySubject = new Map<string, CatalogKeyParts[]>();
    for (const t of topics) bySubject.set(t.subject, [...(bySubject.get(t.subject) ?? []), t]);
    for (const [subject, list] of bySubject) {
      const idx = await index(subject);
      for (const t of list) {
        const key = catalogKey(t);
        if (idx.has(key)) out.add(key);
      }
    }
    return out;
  };

  const match = async (topics: readonly CatalogKeyParts[]): Promise<(TopicMatch | null)[]> => {
    const out: (TopicMatch | null)[] = [];
    for (const t of topics) out.push(matchTopic(t, await index(t.subject)));
    return out;
  };

  const getMany = async (keys: readonly string[]): Promise<Map<string, CatalogTopic>> => {
    const found = await mapLimit([...new Set(keys)], 8, async (key) => {
      try {
        return parseCatalogTopic(key, await within(io.get(`catalog/${key}`), timeout));
      } catch {
        return null;
      }
    });
    return new Map(found.filter((t): t is CatalogTopic => t !== null).map((t) => [t.key, t]));
  };

  const lookup = async (topics: readonly CatalogKeyParts[]): Promise<Map<string, CatalogTopic>> => getMany([...(await ready(topics))]);

  const publishNow = async (input: PublishInput): Promise<PublishResult> => {
    const uid = io.uid();
    if (!uid || !isShareable(input.origin)) return "skipped";
    const block = CatalogBlockSchema.safeParse(shareableBlock(input.block));
    if (!block.success) return "skipped";
    const body = JSON.stringify(block.data);
    const title = input.title.trim().slice(0, CATALOG_LIMITS.title);
    const label = (input.subjectLabel ?? input.subject).trim().slice(0, CATALOG_LIMITS.subject);
    if (!title || !label || body.length > CATALOG_LIMITS.body) return "skipped";
    const key = catalogKey(input);
    const subjectKey = subjectKeyOf(input.subject);
    // The index's label is fixed by its first publisher (the rules refuse a change): reuse it, so "Software Testing" can add
    // to the index "Software testing" started.
    const stored = CatalogIndexDocSchema.safeParse(await io.get(`catalogIndex/${subjectKey}`).catch(() => null));
    const subject = stored.success ? stored.data.subject : label;
    const day = catalogQuotaDay(new Date());
    const quotaRaw = await io.get(`catalogQuota/${uid}`).catch(() => null);
    const quota = CatalogQuotaDocSchema.safeParse(quotaRaw);
    const count = quota.success && quota.data.day === day ? quota.data.count + 1 : 1;
    if (count > CATALOG_LIMITS.perDay) return "capped";
    const entry = {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      subject,
      subjectKey,
      title,
      titleKey: catalogSlug(input.title),
      level: input.level,
      language: input.language,
      origin: input.origin,
      model: input.model.slice(0, CATALOG_LIMITS.model) || "unknown",
      body,
      builtBy: uid,
      createdAt: io.now(),
    };
    try {
      await io.commitPublish({
        key,
        entry,
        subjectKey,
        index: { subject, entries: { [key]: title }, lastKey: key, updatedAt: io.now() },
        quota: { day, count, lastKey: key, updatedAt: io.now() },
      });
      remember(input.subject, key, title);
      return "published";
    } catch {
      // Refused: most often someone else published the same topic first.
      const there = await io.get(`catalog/${key}`).catch(() => null);
      if (there) {
        remember(input.subject, key, title);
        return "exists";
      }
      return "refused";
    }
  };

  return {
    index,
    ready,
    match,
    lookup,
    getMany,
    publish(input) {
      const run = queue.then(() => publishNow(input));
      queue = run.catch(() => undefined);
      return run;
    },
    async report(key, reason, note) {
      const uid = io.uid();
      if (!uid) return false;
      const text = note?.trim().slice(0, CATALOG_LIMITS.reportNote);
      try {
        await io.setReport(`catalog/${key}/reports/${uid}`, { reason, ...(text ? { note: text } : {}), createdAt: io.now() });
        return true;
      } catch {
        return false;
      }
    },
  };
}

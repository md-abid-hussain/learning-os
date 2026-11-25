import { PackSchema, type Pack } from "@learning-os/schema";

/** One version of a pack saved on this device. */
export interface StoredPack {
  workspaceId: string;
  /** Equal to `pack.id`. */
  packId: string;
  /** Pack version number (the published version it came from; 1 for a sample or a hand-written pack). */
  version: number;
  pack: Pack;
  /** Where it came from: the bundled sample, a download from the workspace, or a local build. */
  origin: "sample" | "cloud" | "local";
  savedAt: number;
}

/** What the Library and Pack home need to list a pack, without reading its body. */
export interface PackSummary {
  workspaceId: string;
  packId: string;
  version: number;
  title: string;
  subjectProfile: string;
  subject?: string;
  level: string;
  language: string;
  conceptCount: number;
  questionCount: number;
  origin: StoredPack["origin"];
  savedAt: number;
}

export interface SaveOptions {
  version?: number;
  origin?: StoredPack["origin"];
  /** Defaults to Date.now(). */
  savedAt?: number;
}

/** The pack was refused: it does not match `PackSchema`. `issues` is a readable list, never raw model or parser output. */
export class InvalidPackError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Not a valid pack: ${issues[0] ?? "unknown problem"}`);
    this.name = "InvalidPackError";
  }
}

/**
 * Packs on this device, by workspace. Reading never needs the network: this is the cache every study screen
 * opens. Later the download from the workspace fills the same cache.
 */
export interface PackRepository {
  /** The newest version of every pack in a workspace, by title. */
  list(workspaceId: string): Promise<PackSummary[]>;
  /** One version of a pack, or the newest when `version` is left out. Null when none is saved. */
  get(workspaceId: string, packId: string, version?: number): Promise<StoredPack | null>;
  /** Validate and save. Saving the same version again replaces it. Throws InvalidPackError and saves nothing for a bad pack. */
  save(workspaceId: string, pack: unknown, options?: SaveOptions): Promise<StoredPack>;
  /** Remove one version, or every version when `version` is left out. */
  delete(workspaceId: string, packId: string, version?: number): Promise<void>;
  /** Small flags kept beside the packs (for example "the sample was added to this workspace"). */
  getFlag(key: string): Promise<boolean>;
  setFlag(key: string): Promise<void>;
}

/** Check a value against `PackSchema`, with readable problems on failure. */
export function validatePack(value: unknown): Pack {
  const parsed = PackSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new InvalidPackError(
    parsed.error.issues.slice(0, 10).map((issue) => `${issue.path.length ? issue.path.map(String).join(".") : "(root)"}: ${issue.message}`),
  );
}

export function summarise(stored: StoredPack): PackSummary {
  const { pack } = stored;
  return {
    workspaceId: stored.workspaceId,
    packId: stored.packId,
    version: stored.version,
    title: pack.title,
    subjectProfile: pack.subjectProfile,
    ...(pack.subject ? { subject: pack.subject } : {}),
    level: pack.level,
    language: pack.language,
    conceptCount: pack.concepts.length,
    questionCount: pack.questions.length,
    origin: stored.origin,
    savedAt: stored.savedAt,
  };
}

/** Build the stored record for a pack (validating it). Shared by every repository implementation. */
export function toStored(workspaceId: string, pack: unknown, options: SaveOptions = {}): StoredPack {
  const valid = validatePack(pack);
  const version = options.version ?? 1;
  if (!Number.isInteger(version) || version < 1) throw new InvalidPackError([`version: ${version} is not a whole number of at least 1`]);
  return {
    workspaceId,
    packId: valid.id,
    version,
    pack: valid,
    origin: options.origin ?? "local",
    savedAt: options.savedAt ?? Date.now(),
  };
}

/** A row read back from storage is checked again: a corrupted or older-format row is treated as missing, not shown. */
export function readable(row: StoredPack | undefined): StoredPack | null {
  if (!row) return null;
  const parsed = PackSchema.safeParse(row.pack);
  return parsed.success ? { ...row, pack: parsed.data } : null;
}

/** The newest stored version of each pack, ordered by title. */
export function newestSummaries(rows: readonly StoredPack[]): PackSummary[] {
  const newest = new Map<string, StoredPack>();
  for (const row of rows) {
    const current = newest.get(row.packId);
    if (!current || row.version > current.version) newest.set(row.packId, row);
  }
  return [...newest.values()].map(summarise).sort((a, b) => a.title.localeCompare(b.title) || a.packId.localeCompare(b.packId));
}

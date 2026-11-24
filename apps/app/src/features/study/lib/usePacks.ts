import { PackSchema, type Pack } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db, type PackRow } from "@/data/db";

export interface StudyPack {
  row: PackRow;
  pack: Pack;
}

function parse(rows: readonly PackRow[]): StudyPack[] {
  return rows.flatMap((row) => {
    const parsed = PackSchema.safeParse(row.pack);
    // A build's model tier is not part of what a learner calls the unit.
    return parsed.success ? [{ row, pack: { ...parsed.data, title: parsed.data.title.replace(/\s*\((argon|hydrogen)\)\s*$/i, "") } }] : [];
  });
}

/** Every pack on this device, in course and unit order. `undefined` while the first read is pending. */
export function useAllPacks(): StudyPack[] | undefined {
  const rows = useLiveQuery(() => db.packs.toArray(), []);
  return useMemo(() => (rows ? parse(rows).sort((a, b) => a.row.courseId.localeCompare(b.row.courseId) || a.row.unitIndex - b.row.unitIndex) : undefined), [rows]);
}

/** One pack by id: `undefined` while loading, `null` when this device has no such pack. */
export function usePackById(packId: string): StudyPack | null | undefined {
  const row = useLiveQuery(async () => (await db.packs.get(packId)) ?? null, [packId]);
  return useMemo(() => (row === undefined ? undefined : row === null ? null : (parse([row])[0] ?? null)), [row]);
}

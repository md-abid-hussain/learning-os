import type { PinChoice } from "./material";

/** What the tutor reads, in words: "2 units", "2 units and 1 source". Units are the course's packs; the rest are library sources. */
export function scopeSentence(ids: Iterable<string>, choices: readonly Pick<PinChoice, "id" | "kind">[]): string {
  const kind = new Map(choices.map((c) => [c.id, c.kind]));
  let units = 0;
  let sources = 0;
  for (const id of ids) {
    // An id the pin list does not know is a unit (a pack of this course).
    if (kind.get(id) === "source") sources += 1;
    else units += 1;
  }
  const part = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return [units > 0 ? part(units, "unit") : "", sources > 0 ? part(sources, "source") : ""].filter(Boolean).join(" and ");
}

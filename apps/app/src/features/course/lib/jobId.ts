import { EntityId } from "@learning-os/schema";

/**
 * The id of a unit-build job. Ids are at most 64 characters (`EntityId`), and a course id made from a long title plus a unit
 * id can be longer than that, so the readable part is replaced by a short hash of both ids: the same unit always gets the same
 * id, and two units never share one by being cut short. `salt` (a time) makes a retry after a failure a fresh job.
 */
export function buildJobId(courseId: string, unitId: string, salt?: number): string {
  let h = 0x811c9dc5;
  for (const ch of `${courseId}\u0000${unitId}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const id = `build-${h.toString(36)}-${courseId.slice(0, 20)}${salt === undefined ? "" : `-${salt.toString(36)}`}`.replace(/[^A-Za-z0-9_-]/g, "-");
  return EntityId.parse(id);
}

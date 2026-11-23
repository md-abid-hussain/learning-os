import { z } from "zod";

/** Ids the app makes itself (uuid-like, a Firestore auto-id, or a hash). One format for every cross-record link: course, unit, source, passage, pack. */
export const EntityId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, "id");

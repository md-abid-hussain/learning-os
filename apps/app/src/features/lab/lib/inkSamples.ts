import { z } from "zod";
import { storage } from "@/kernel/storage";
import type { HandwritingSample } from "./hybridLab";

/** Pages the owner drew in the Hybrid Lab, with what each says, kept on this device so the lab can read them on both arms. */

const KEY = "learningOs.hybridLab.ink.v1";
/** A few pages are enough to compare; each is a picture, so the store stays small. */
export const MAX_DRAWN_SAMPLES = 6;

const Stored = z.array(
  z.object({
    id: z.string().min(1),
    lines: z.array(z.string().min(1)).min(1),
    image: z.object({ mimeType: z.enum(["image/png", "image/jpeg"]), base64: z.string().min(1) }),
  }),
);

export const inkSamples = {
  load(): HandwritingSample[] {
    const raw = storage.get(KEY);
    if (!raw) return [];
    try {
      const parsed = Stored.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data.map((s) => ({ ...s, source: "drawn" as const })) : [];
    } catch {
      return [];
    }
  },
  save(samples: HandwritingSample[]) {
    storage.set(KEY, JSON.stringify(samples.map(({ id, lines, image }) => ({ id, lines, image }))));
  },
};

/** What the owner typed as the lines of their page, one per line, blanks dropped. */
export const linesOf = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

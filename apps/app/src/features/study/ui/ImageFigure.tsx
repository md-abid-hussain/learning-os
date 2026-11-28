import type { Diagram } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo } from "react";
import { db } from "@/data/db";
import { isPictureUrl } from "@learning-os/pack-builder";
import { imageKey, isSavedImage } from "@/features/course/lib/commons";

/**
 * A freely licensed picture in a unit (C15), with its author and licence under it, as its licence asks. The copy saved on
 * this device is shown when there is one, so it works offline; otherwise it loads from Wikimedia Commons.
 */
/** Only https links, and pictures only from Commons' image hosts: a pack can come from an import or another device. */
const safeLink = (url: string | undefined) => (url && /^https:\/\//.test(url) ? url : undefined);
/** Where a picture came from, named in its credit line. */
const sourceName = (url: string) => (new URL(url).hostname === "api.openverse.org" ? "Openverse" : "Wikimedia Commons");

export function ImageFigure({ diagram }: { diagram: Diagram }) {
  const allowed = isPictureUrl(diagram.content);
  const saved = useLiveQuery(async () => (await db.kv.get(imageKey(diagram.content)))?.value, [diagram.content]);
  const local = useMemo(() => (isSavedImage(saved) ? URL.createObjectURL(new Blob([saved.bytes], { type: saved.type })) : undefined), [saved]);
  useEffect(() => () => (local ? URL.revokeObjectURL(local) : undefined), [local]);
  const credit = diagram.credit;
  const source = safeLink(credit?.source);
  const licenseUrl = safeLink(credit?.licenseUrl);
  // A picture with no credit, or from anywhere else, is not shown: its description is.
  if (!allowed || !credit) {
    return (
      <figure className="my-4 rounded-card border border-line bg-surface p-4">
        <figcaption className="text-small text-ink-2">{diagram.alt}</figcaption>
      </figure>
    );
  }
  return (
    <figure className="my-4 space-y-2 rounded-card border border-line bg-surface p-4">
      <img src={local ?? diagram.content} alt={diagram.alt} loading="lazy" referrerPolicy="no-referrer" className="mx-auto max-h-[420px] w-auto max-w-full rounded-control bg-white object-contain" />
      <figcaption className="flex flex-wrap gap-x-3 text-caption text-ink-2">
        {source ? (
          <a href={source} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
            {credit.author}
          </a>
        ) : (
          credit.author
        )}
        {licenseUrl ? (
          <a href={licenseUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
            {credit.license}
          </a>
        ) : (
          credit.license
        )}
        <span>{sourceName(diagram.content)}</span>
      </figcaption>
    </figure>
  );
}

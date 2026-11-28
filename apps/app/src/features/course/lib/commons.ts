import type { FoundImage, ImageFinder, ImageQuery } from "@learning-os/pack-builder";
import { db } from "@/data/db";

/**
 * Freely licensed pictures from Wikimedia Commons for a unit's `image` concepts (C15, decision D5). Not an AI call: one
 * public search request with the concept's search words, no learner data. Only CC0, public domain, CC BY and CC BY-SA are
 * kept (no NC or ND), the author and licence are kept and shown with the picture, and the file is saved on this device so
 * the unit still shows it offline.
 */

const API = "https://commons.wikimedia.org/w/api.php";
/** Hosts a picture may be shown from (the page's CSP lists the same). */
const IMAGE_HOSTS = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);
const TIMEOUT_MS = 8000;

/** Licences learners may see and the app may store: public domain, CC0, CC BY and CC BY-SA. Never NC or ND. */
export function isFreeLicense(license: string): boolean {
  const l = license.trim().toLowerCase();
  if (!l) return false;
  if (/\bnc\b|non-?commercial|\bnd\b|no-?deriv/.test(l)) return false;
  return /^(pd|cc0|cc-zero|public domain)/.test(l) || /^cc-by(-sa)?(-\d(\.\d)?)?(-[a-z]+)?$/.test(l) || /^cc by(-sa)? \d/.test(l);
}

/** Text from Commons' HTML metadata, as plain words (the author field is often a link). */
export function plainText(html: string | undefined, max = 200): string {
  if (!html) return "";
  const text = html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

interface CommonsPage {
  title?: string;
  index?: number;
  imageinfo?: {
    mime?: string;
    thumburl?: string;
    url?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }[];
}

/** The first result that is a picture, freely licensed and served from a Commons image host. */
export function pickImage(pages: readonly CommonsPage[], query: ImageQuery): FoundImage | undefined {
  const ordered = [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const page of ordered) {
    const info = page.imageinfo?.[0];
    if (!info?.mime || !/^image\/(png|jpeg|svg\+xml|webp|gif)$/.test(info.mime)) continue;
    const url = info.thumburl ?? info.url;
    if (!url) continue;
    let host: string;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") continue;
      host = parsed.hostname;
    } catch {
      continue;
    }
    if (!IMAGE_HOSTS.has(host)) continue;
    const meta = info.extmetadata ?? {};
    const license = meta.License?.value ?? "";
    const licenseName = plainText(meta.LicenseShortName?.value, 60) || license;
    if (!isFreeLicense(license) && !isFreeLicense(licenseName)) continue;
    const author = plainText(meta.Artist?.value, 120) || "Unknown author";
    const description = plainText(meta.ImageDescription?.value, 300);
    const source = info.descriptionurl && /^https:\/\/commons\.wikimedia\.org\//.test(info.descriptionurl) ? info.descriptionurl : `https://commons.wikimedia.org/wiki/${encodeURIComponent((page.title ?? "").replace(/ /g, "_"))}`;
    const licenseUrl = meta.LicenseUrl?.value && /^https?:\/\//.test(meta.LicenseUrl.value) ? meta.LicenseUrl.value : undefined;
    return {
      url,
      alt: description || `${query.conceptTitle}: a picture from Wikimedia Commons.`,
      credit: { author, license: licenseName, ...(licenseUrl ? { licenseUrl } : {}), source },
    };
  }
  return undefined;
}

export function searchUrl(query: string): string {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: query,
    gsrlimit: "8",
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime",
    iiurlwidth: "800",
    iiextmetadatafilter: "LicenseShortName|License|Artist|LicenseUrl|ImageDescription",
  });
  return `${API}?${params}`;
}

/**
 * The searches to try, most specific first: Commons matches every word, so a long query often finds nothing, and without a
 * file-type filter it finds PDFs. At most three requests a concept.
 */
export function queryVariants(words: string): string[] {
  const all = words.replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 6);
  const forms = [all, all.slice(0, 3), all.slice(0, 2)].map((w) => w.join(" ")).filter((q) => q.length > 0);
  return [...new Set(forms)].map((q) => `${q} filetype:bitmap|drawing`);
}

/** The Commons search, as the Pack Builder's image finder. `fetchImpl` is for tests. */
export function commonsImageFinder(fetchImpl: typeof fetch = (...args) => fetch(...args)): ImageFinder {
  return {
    async find(query, signal) {
      const words = query.query.trim().slice(0, 100);
      if (!words) return undefined;
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        for (const variant of queryVariants(words)) {
          const response = await fetchImpl(searchUrl(variant), { signal: both, credentials: "omit", referrerPolicy: "no-referrer" });
          if (!response.ok) return undefined;
          const body = (await response.json()) as { query?: { pages?: Record<string, CommonsPage> } };
          const found = pickImage(Object.values(body.query?.pages ?? {}), query);
          if (found) return found;
        }
        return undefined;
      } catch {
        return undefined;
      }
    },
  };
}

/** A picture saved on this device. */
export interface SavedImage {
  type: string;
  bytes: ArrayBuffer;
}

export const isSavedImage = (value: unknown): value is SavedImage =>
  typeof value === "object" && value !== null && typeof (value as SavedImage).type === "string" && (value as SavedImage).bytes instanceof ArrayBuffer;

/** The kv key a picture's bytes are kept under on this device. */
export const imageKey = (url: string) => `image.${url}`;

/** Save the pictures of a pack on this device, so the unit shows them offline. Best effort; already saved ones are skipped. */
export async function cacheImages(urls: readonly string[], fetchImpl: typeof fetch = (...args) => fetch(...args)): Promise<void> {
  for (const url of urls) {
    try {
      if (!IMAGE_HOSTS.has(new URL(url).hostname)) continue;
      if (await db.kv.get(imageKey(url))) continue;
      const response = await fetchImpl(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) continue;
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
      const bytes = await response.arrayBuffer();
      if (!type.startsWith("image/") || bytes.byteLength > 2_000_000) continue;
      // Bytes and their type, not a Blob: every IndexedDB copies an ArrayBuffer the same way.
      await db.kv.put({ key: imageKey(url), value: { type, bytes } satisfies SavedImage, updatedAt: Date.now() });
    } catch {
      // Offline or refused: the picture loads from Commons when there is a connection.
    }
  }
}

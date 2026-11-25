/**
 * Is this tab still the page that was captured? The address of the same page differs in ways that do not change it: a
 * `#section`, a trailing slash, the order of the query, and tracking parameters (`utm_*`, `fbclid`, `gclid`...). Other query
 * parameters are part of the page (`?id=7`), so they must match. Anything that is not an http(s) address is never the same.
 */
const TRACKING = /^(?:utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga|ref_src)$/i;

export function pageKey(address: string | undefined): string | null {
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const kept = [...url.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)));
  const query = new URLSearchParams(kept).toString();
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  return `${url.protocol}//${url.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
}

export const samePage = (a: string | undefined, b: string | undefined): boolean => {
  const ka = pageKey(a);
  return ka !== null && ka === pageKey(b);
};

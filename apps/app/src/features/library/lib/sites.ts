/** A web source's name for a chip: its title, else the host of its address. */
export function siteLabel(g: { uri: string; title?: string }): string {
  try {
    return g.title ?? new URL(g.uri).hostname;
  } catch {
    return g.title ?? g.uri;
  }
}

/** One chip per site, in order, at most `max`: a search that used three pages of one site shows that site once (its first page). */
export function siteChips<T extends { uri: string; title?: string }>(grounding: readonly T[], max = 6): { label: string; uri: string }[] {
  const seen = new Set<string>();
  const out: { label: string; uri: string }[] = [];
  for (const g of grounding) {
    const label = siteLabel(g);
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, uri: g.uri });
    if (out.length >= max) break;
  }
  return out;
}

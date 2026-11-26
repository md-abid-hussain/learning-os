/**
 * The locale for dates and times written inside English copy. The interface is English for now, so "Last practised
 * lundi" would mix two languages: a date embedded in an English sentence is English, in the person's own English variant
 * (en-US, en-GB, en-IN, ...), taken from the first English entry of the browser's language list; "en" when there is none.
 * When the interface is translated, this is the one place to change.
 */
export function displayLocale(languages: readonly string[] | undefined = typeof navigator === "undefined" ? undefined : navigator.languages): string {
  const english = languages?.find((tag) => /^en(-|_|$)/i.test(tag));
  return english ? english.replace("_", "-") : "en";
}

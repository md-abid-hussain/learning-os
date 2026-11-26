/**
 * The language of a piece of text, worked out in the browser with no model call, and the languages a course can be taught in.
 * Language is a BCP-47 base code ("en", "hi", "zh"). On-device answers are in English; everything else goes to the cloud
 * (the Kernel's `non-english` need), so a wrong guess only moves a task to the cloud: it never loses or garbles anything.
 */

export interface LanguageOption {
  code: string;
  /** The name a learner reads, in English. */
  name: string;
  rtl?: boolean;
}

/** Languages offered on New course. Others can be typed in later; the list is for choosing, not a limit. */
export const LANGUAGES: readonly LanguageOption[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "pt", name: "Portuguese" },
  { code: "it", name: "Italian" },
  { code: "nl", name: "Dutch" },
  { code: "pl", name: "Polish" },
  { code: "tr", name: "Turkish" },
  { code: "id", name: "Indonesian" },
  { code: "vi", name: "Vietnamese" },
  { code: "ru", name: "Russian" },
  { code: "uk", name: "Ukrainian" },
  { code: "el", name: "Greek" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "ta", name: "Tamil" },
  { code: "ar", name: "Arabic", rtl: true },
  { code: "fa", name: "Persian", rtl: true },
  { code: "ur", name: "Urdu", rtl: true },
  { code: "he", name: "Hebrew", rtl: true },
  { code: "th", name: "Thai" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
];

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

/** The base code of a language tag: "pt-BR" is "pt". Anything unusable is "en". */
export function baseLanguage(tag: string | undefined | null): string {
  const base = (tag ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return /^[a-z]{2,3}$/.test(base) ? base : "en";
}

export const languageName = (code: string): string => BY_CODE.get(baseLanguage(code))?.name ?? code;
export const isRtl = (code: string): boolean => BY_CODE.get(baseLanguage(code))?.rtl === true;

/** The `lang` and `dir` attributes for content written in `code`: none for English, so English pages are unchanged. */
export function langAttrs(code: string | undefined | null): { lang?: string; dir?: "rtl" } {
  const base = baseLanguage(code);
  if (base === "en") return {};
  return { lang: base, ...(isRtl(base) ? { dir: "rtl" as const } : {}) };
}

const count = (text: string, re: RegExp): number => (text.match(re) ?? []).length;

/** Common words by language, for Latin-script text. A language needs a clear lead over the others to win. */
const STOPWORDS: Record<string, string> = {
  en: "the and of to in is that for with as on are this be by from or an it at which not have has was were can will",
  es: "el la los las de que y en un una es por con para como su al lo se del más pero sus esta son",
  fr: "le la les des est et en un une du que pour dans qui sur au avec ce sont pas plus par ses cette",
  de: "der die das und ist von zu den mit sich des auf für nicht ein eine dem im auch als an werden aus",
  pt: "o a os as de que e em um uma é por com para como seu ao do da não mais são dos das na no se",
  it: "il lo la gli le di che e in un una è per con come su al del della dei non più sono si nel alla",
  nl: "de het een en van is dat op te in voor met zijn niet aan er maar om ook als bij dan uit naar",
  pl: "i w nie na to jest że z się do o jak ale po co tak za od przez dla czy tym są który",
  tr: "ve bir bu için ile de da çok daha olarak gibi en ne ya ama kadar sonra olan her ise",
  id: "dan yang di ini itu dengan untuk dari dalam pada adalah tidak akan atau juga oleh sebagai ke",
  vi: "và của là có trong cho một các được không này với những người khi để đã",
};

const WORD = /[\p{L}]+/gu;

function scoreLatin(text: string): string {
  const words = text.toLowerCase().match(WORD) ?? [];
  if (words.length < 3) return "en";
  const scores = Object.entries(STOPWORDS).map(([code, list]) => {
    const set = new Set(list.split(" "));
    return [code, words.filter((w) => set.has(w)).length / words.length] as const;
  });
  scores.sort((a, b) => b[1] - a[1]);
  const [best, next] = scores;
  // Vietnamese stacks tone marks on Latin letters that no other language here uses.
  if (/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/i.test(text) && (best?.[1] ?? 0) < 0.08) return "vi";
  if (!best || best[1] < 0.06) return "en";
  // A tie or a thin lead is not a decision: the task then runs as English, which is the safe default.
  return best[1] - (next?.[1] ?? 0) >= 0.02 ? best[0] : "en";
}

/**
 * The language of `text`. Script decides first (Han, kana, Hangul, Devanagari, Arabic, Cyrillic and so on), then common words
 * for Latin script. Short or mixed text with no clear answer is "en".
 */
export function detectLanguage(text: string): string {
  const sample = text.slice(0, 4000);
  const letters = count(sample, /\p{L}/gu);
  if (letters < 3) return "en";
  const share = (re: RegExp) => count(sample, re) / letters;
  if (share(/[぀-ヿ]/gu) > 0.05) return "ja";
  if (share(/\p{Script=Hangul}/gu) > 0.2) return "ko";
  if (share(/\p{Script=Han}/gu) > 0.2) return "zh";
  if (share(/\p{Script=Devanagari}/gu) > 0.3) return "hi";
  if (share(/\p{Script=Bengali}/gu) > 0.3) return "bn";
  if (share(/\p{Script=Tamil}/gu) > 0.3) return "ta";
  if (share(/\p{Script=Thai}/gu) > 0.3) return "th";
  if (share(/\p{Script=Hebrew}/gu) > 0.3) return "he";
  if (share(/\p{Script=Greek}/gu) > 0.3) return "el";
  if (share(/\p{Script=Arabic}/gu) > 0.3) {
    if (/[ٹڈڑںے]/u.test(sample)) return "ur";
    if (/[پچگژ]/u.test(sample)) return "fa";
    return "ar";
  }
  if (share(/\p{Script=Cyrillic}/gu) > 0.3) return /[їєґ]/iu.test(sample) ? "uk" : "ru";
  return scoreLatin(sample);
}

/**
 * Exam dates in syllabus text, found by plain code so a small model that skips them (or turns "Midterm" and "Final" into
 * units) cannot lose them. An exam is a date of the course, not a unit of teaching.
 */

export interface DetectedExam {
  date: string;
  label: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const YEAR = String.raw`(\d{4})`;
const ISO = new RegExp(String.raw`\b${YEAR}-(\d{2})-(\d{2})\b`);
const DAY_MONTH = new RegExp(String.raw`\b${DAY}\s+(?:of\s+)?${MONTH}(?:,?\s+${YEAR})?\b`, "i");
const MONTH_DAY = new RegExp(String.raw`\b${MONTH}\s+${DAY}(?:,?\s+${YEAR})?\b`, "i");
/** A line is about an exam when it names one. */
const EXAM_WORD = /\b(mid-?terms?|finals?|final exam(?:ination)?s?|exams?|examinations?)\b/i;

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** A date written without a year means the next time it comes round, counted from `today` (YYYY-MM-DD). */
function withYear(today: string, m: number, d: number, y?: number): string | null {
  if (y !== undefined) return valid(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  const ty = Number(today.slice(0, 4));
  for (const yy of [ty, ty + 1]) {
    if (valid(yy, m, d) && `${yy}-${pad(m)}-${pad(d)}` >= today) return `${yy}-${pad(m)}-${pad(d)}`;
  }
  return null;
}

/** The first date in a line, as YYYY-MM-DD, or null. */
export function dateIn(line: string, today: string): string | null {
  const iso = ISO.exec(line);
  if (iso && valid(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dm = DAY_MONTH.exec(line);
  const md = MONTH_DAY.exec(line);
  const hit = dm && md ? (dm.index <= md.index ? "dm" : "md") : dm ? "dm" : md ? "md" : null;
  if (hit === "dm" && dm) return withYear(today, MONTHS.indexOf(dm[2]!.slice(0, 3).toLowerCase()) + 1, Number(dm[1]), dm[3] ? Number(dm[3]) : undefined);
  if (hit === "md" && md) return withYear(today, MONTHS.indexOf(md[1]!.slice(0, 3).toLowerCase()) + 1, Number(md[2]), md[3] ? Number(md[3]) : undefined);
  return null;
}

const labelOf = (line: string): string => {
  const w = EXAM_WORD.exec(line)?.[1]?.toLowerCase() ?? "exam";
  if (/^mid/.test(w)) return "Midterm";
  if (/^final/.test(w)) return "Final exam";
  return "Exam";
};

/** Every line that names an exam and carries a date, once per date. */
export function detectExams(text: string, today: string): DetectedExam[] {
  const out = new Map<string, DetectedExam>();
  for (const line of text.split(/\r?\n/)) {
    if (!EXAM_WORD.test(line)) continue;
    const date = dateIn(line, today);
    if (date && !out.has(date)) out.set(date, { date, label: labelOf(line) });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** A "unit" that is only an exam: "Midterm", "Final exam", "Exams", "Midterm review". */
export const isExamTitle = (title: string): boolean => /^\s*(?:the\s+)?(?:mid-?terms?|finals?|exams?|examinations?)(?:\s+(?:exams?|examinations?|review|week))?\s*$/i.test(title);

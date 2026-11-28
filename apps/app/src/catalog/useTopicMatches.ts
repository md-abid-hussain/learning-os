import { useEffect, useMemo, useState } from "react";
import type { CatalogLevel } from "@learning-os/schema";
import { baseLanguage } from "@/lib/language";
import { getCatalog } from "./index";
import { matchAcross } from "./match";
import type { TopicMatch } from "./match";

export interface MatchableCourse {
  title: string;
  subject?: string;
  level?: CatalogLevel;
  language: string;
  units: readonly { id: string; topics: readonly { id: string; title: string }[] }[];
}

/**
 * The subjects a course's topics are looked up under: its title first (the same syllabus gives the same title, so the same
 * course is found for every learner), then its subject in a few words (from the model, which groups differently titled
 * courses but can vary). Topics are published under the first.
 */
export const courseSubjects = (c: Pick<MatchableCourse, "title" | "subject">): string[] => [...new Set([c.title.trim(), c.subject?.trim()].filter((s): s is string => Boolean(s)))];
export const courseSubject = (c: Pick<MatchableCourse, "title" | "subject">): string => courseSubjects(c)[0] ?? c.title;

/** The key a unit topic's match is kept under. */
export const topicRef = (unitId: string, topicId: string): string => `${unitId}/${topicId}`;

export interface TopicMatches {
  /** `unitId/topicId` to the catalog topic it matches. */
  matches: ReadonlyMap<string, TopicMatch>;
  /** Still asking the catalog (the labels are not shown yet, so nothing jumps). */
  checking: boolean;
  /** False without Firebase: then there is no catalog and every topic is written. */
  available: boolean;
}

/** Which of a course's topics are in the shared catalog, asked again (debounced) when the titles, subject, level or language change. */
export function useTopicMatches(course: MatchableCourse): TopicMatches {
  const subjects = courseSubjects(course);
  const subject = subjects.join("|");
  const level = course.level ?? "beginner";
  const language = baseLanguage(course.language || "en");
  const refs = useMemo(() => course.units.flatMap((u) => u.topics.map((t) => ({ ref: topicRef(u.id, t.id), title: t.title.trim() }))).filter((r) => r.title), [course.units]);
  const signature = `${subject}|${level}|${language}|${refs.map((r) => `${r.ref}=${r.title}`).join("|")}`;
  const store = getCatalog();
  const [state, setState] = useState<{ signature: string; matches: Map<string, TopicMatch> } | null>(null);

  useEffect(() => {
    if (!store) return;
    let live = true;
    const timer = setTimeout(() => {
      void matchAcross(store, subjects, refs.map((r) => ({ title: r.title, level, language })))
        .then((found) => {
          if (!live) return;
          const matches = new Map<string, TopicMatch>();
          found.forEach((m, i) => {
            if (m) matches.set(refs[i]!.ref, m);
          });
          setState({ signature, matches });
        })
        .catch(() => live && setState({ signature, matches: new Map() }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `signature` covers every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, store]);

  return { matches: state?.matches ?? new Map(), checking: Boolean(store) && state === null, available: Boolean(store) };
}

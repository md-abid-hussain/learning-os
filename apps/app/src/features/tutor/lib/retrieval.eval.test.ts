import { Bm25Index } from "@learning-os/kernel";
import type { Course, Pack, Passage } from "@learning-os/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { bm25Retriever, rerankingRetriever } from "@/features/library/lib/retriever";
import { cpu } from "@/workers/cpu";
import algebra from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import speech from "../../../../../../samples/packs/gettysburg-address-argon.pack.json";
import { indexMaterial, loadMaterial, type CourseMaterial } from "./material";
import { retrieveForTurn } from "./retrieve";

/**
 * Recall@6 of the tutor's retrieval on a labelled question set (MD-511). The course is built from the two sample packs in the
 * repo as units 1 and 2, with an unbuilt third unit, so meta questions, paraphrases and questions across units all have an answer.
 * A question counts as found when any passage it is labelled with is in the top six. "card" is the course card.
 *
 * - device: the device turn's retrieval (`retrieveForTurn`: the question and its expansion merged, the card for meta questions,
 *   summaries on a miss), BM25 without the rerank (no on-device model in a test, as in a browser without one).
 * - cloud: the agent's `search_library` ranking for the learner's words (the expanding retriever, no Kernel rerank). The cloud
 *   prompt also carries the card in its instructions, which this does not count.
 * - before: plain BM25 on the question, as the tutor searched before MD-511 (titles now indexed for every path).
 */

type Label = string; // a concept id, or "card"
const QUESTIONS: { q: string; kind: "meta" | "paraphrase" | "cross"; want: Label[] }[] = [
  { q: "so what this course is about?", kind: "meta", want: ["card"] },
  { q: "what will I learn in this course?", kind: "meta", want: ["card"] },
  { q: "what is in unit 2?", kind: "meta", want: ["card"] },
  { q: "give me an overview", kind: "meta", want: ["card"] },
  { q: "how many units are there?", kind: "meta", want: ["card"] },
  { q: "what comes next after unit 1?", kind: "meta", want: ["card"] },
  { q: "what does a letter like x stand for in maths?", kind: "paraphrase", want: ["variables-and-algebraic-expressions"] },
  { q: "how do I work out 3a + 2 when a is 4?", kind: "paraphrase", want: ["evaluating-algebraic-expressions"] },
  { q: "how can I tell if a number is the answer to an equation?", kind: "paraphrase", want: ["equations-and-solutions"] },
  { q: "how do I get x on its own when x + 7 = 12?", kind: "paraphrase", want: ["solving-one-step-equations"] },
  { q: "I have to undo two operations to find x, how?", kind: "paraphrase", want: ["solving-two-step-equations"] },
  { q: "what if x appears on the left and the right?", kind: "paraphrase", want: ["solving-equations-with-variables-on-both-sides"] },
  { q: "how do I turn a story into an equation?", kind: "paraphrase", want: ["word-problems-with-linear-equations"] },
  { q: "what ideas was the country founded on?", kind: "paraphrase", want: ["founding-principles-of-the-nation"] },
  { q: "why did Lincoln say the war was testing the nation?", kind: "paraphrase", want: ["the-civil-war-as-a-test-of-endurance"] },
  { q: "why were people gathered at Gettysburg?", kind: "paraphrase", want: ["occasion-and-purpose-of-the-gathering"] },
  { q: "can the living make the ground holy?", kind: "paraphrase", want: ["consecration-of-the-battlefield-by-the-soldiers"] },
  { q: "what task did Lincoln leave for the audience?", kind: "paraphrase", want: ["the-unfinished-work-and-duty-of-the-living"] },
  { q: "what does government of the people mean?", kind: "paraphrase", want: ["a-new-birth-of-freedom-and-popular-government"] },
  { q: "compare solving one-step and two-step equations", kind: "cross", want: ["solving-one-step-equations", "solving-two-step-equations"] },
  { q: "what is the difference between an expression and an equation?", kind: "cross", want: ["variables-and-algebraic-expressions", "equations-and-solutions"] },
  { q: "what does four score and seven years ago refer to?", kind: "cross", want: ["founding-principles-of-the-nation"] },
  { q: "which unit is about dedicating the cemetery?", kind: "cross", want: ["occasion-and-purpose-of-the-gathering", "consecration-of-the-battlefield-by-the-soldiers", "card"] },
  { q: "where do variables show up across the course?", kind: "cross", want: ["variables-and-algebraic-expressions", "solving-equations-with-variables-on-both-sides", "card"] },
];

const packs = [algebra, speech] as unknown as Pack[];
let material: CourseMaterial;

/** The concept a passage belongs to: a pack passage is labelled with its concept's title. */
function labelOf(p: Passage): Label {
  if (p.id === material.card?.id) return "card";
  const pack = packs.find((x) => x.id === p.sourceId);
  return pack?.concepts.find((c) => c.title === p.anchor)?.id ?? "?";
}

async function recall(rank: (q: string) => Promise<Passage[]>, only?: string) {
  const rows = [];
  for (const item of QUESTIONS.filter((x) => !only || x.kind === only)) {
    const top = (await rank(item.q)).slice(0, 6).map(labelOf);
    rows.push({ q: item.q, hit: item.want.some((w) => top.includes(w)) });
  }
  return { recall: rows.filter((r) => r.hit).length / rows.length, misses: rows.filter((r) => !r.hit).map((r) => r.q) };
}

beforeAll(async () => {
  await Promise.all([db.courses.clear(), db.packs.clear(), db.sources.clear(), db.passages.clear()]);
  await cpu("bm25Clear", undefined as never);
  const course = {
    id: "eval-course",
    title: "Class 8 sampler",
    level: "beginner",
    units: [
      { id: "u1", title: "Linear equations", order: 0, topics: [], packId: algebra.id, status: "ready" },
      { id: "u2", title: "The Gettysburg Address", order: 1, topics: [], packId: speech.id, status: "ready" },
      { id: "u3", title: "Quadratic equations", order: 2, topics: [{ id: "t1", title: "Factorising" }, { id: "t2", title: "The quadratic formula" }], status: "outline" },
    ],
    exams: [],
  } as unknown as Course;
  await db.courses.put({ id: "eval-course", title: "Class 8 sampler", tone: "cloud", unitIndex: 1, unitCount: 3, unitTitle: "Linear equations", cardsDue: 0, weakConcepts: [], updatedAt: 1, course });
  await db.packs.bulkPut(packs.map((pack, i) => ({ id: pack.id, courseId: "eval-course", unitIndex: i + 1, title: course.units[i]!.title, pack, updatedAt: 1 })));
  material = await loadMaterial("eval-course");
  await indexMaterial(material);
});

describe("tutor retrieval recall@6 (MD-511)", () => {
  it("finds the right passage in the top six on the device and cloud paths", async () => {
    const ids = { scope: { sourceIds: [...material.titles.keys()] } };
    const device = (q: string) => retrieveForTurn({ question: q, material, k: 6, retriever: rerankingRetriever(null, material.vocabulary) });
    const cloud = async (q: string) => (await rerankingRetriever(null, material.vocabulary).search(q, { k: 8, ...ids })).map((h) => h.passage);
    const plain = async (q: string) => (await bm25Retriever.search(q, { k: 6, ...ids })).map((h) => h.passage);
    // As before MD-511: no card in the index, titles not indexed, the question searched as written.
    const old = new Bm25Index(material.passages.filter((p) => p.id !== material.card?.id).map((p) => ({ id: p.id, text: p.text })));
    const byId = new Map(material.passages.map((p) => [p.id, p]));
    const before = async (q: string) => old.search(q, 6).map((h) => byId.get(h.doc.id)!);
    const report = {
      device: await recall(device),
      deviceMeta: await recall(device, "meta"),
      deviceParaphrase: await recall(device, "paraphrase"),
      deviceCross: await recall(device, "cross"),
      cloud: await recall(cloud),
      plain: await recall(plain),
      before: await recall(before),
      beforeMeta: await recall(before, "meta"),
    };
    console.info(`recall@6 over ${QUESTIONS.length} questions: device ${report.device.recall.toFixed(2)} (meta ${report.deviceMeta.recall.toFixed(2)}, paraphrase ${report.deviceParaphrase.recall.toFixed(2)}, cross-unit ${report.deviceCross.recall.toFixed(2)}), cloud search ${report.cloud.recall.toFixed(2)}, plain BM25 with card and titles ${report.plain.recall.toFixed(2)}, before MD-511 ${report.before.recall.toFixed(2)} (meta ${report.beforeMeta.recall.toFixed(2)})`);
    console.info(`device misses: ${JSON.stringify(report.device.misses)}; cloud misses: ${JSON.stringify(report.cloud.misses)}`);
    expect(report.deviceMeta.recall).toBe(1);
    expect(report.device.recall).toBeGreaterThanOrEqual(0.9);
    expect(report.cloud.recall).toBeGreaterThanOrEqual(0.9);
    expect(report.device.recall).toBeGreaterThan(report.before.recall);
  });
});

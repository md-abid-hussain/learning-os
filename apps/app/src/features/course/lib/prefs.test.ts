import type { Course, Unit } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { KIND_PROFILES, diagramsOn, picturesOn, profileForUnit } from "./build";
import { commonsImageFinder, pickOpenverse } from "./commons";

const unit = (over: Partial<Unit> = {}) => ({ id: "u1", title: "Loops and functions", order: 0, topics: [{ id: "t", title: "for loops" }], status: "outline", ...over }) as Unit;
const course = (prefs: Partial<Course["buildPrefs"]> = {}) => ({ id: "c", title: "Programming in Python", units: [], exams: [], buildPrefs: { where: "cloud", auto: true, enrichWithWeb: false, ...prefs }, createdAt: 1, updatedAt: 1 }) as unknown as Course;

describe("course kind, diagrams and pictures", () => {
  it("maps each course kind onto its subject profiles, and guesses from the words when there is none", () => {
    expect(profileForUnit(course({ kind: "coding" }), unit(), "")?.id).toBe("programming");
    expect(profileForUnit(course({ kind: "languages" }), unit(), "")?.id).toBe("languages");
    expect(KIND_PROFILES["maths-science"]).toContain(profileForUnit(course({ kind: "maths-science" }), unit({ title: "Kinematics" }), "velocity acceleration force")?.id);
    expect(profileForUnit(course({ kind: "hands-on" }), unit(), "")?.id).toBe("general");
    // No kind: the keyword guess as before.
    expect(profileForUnit(course(), unit(), "python code function loop variable compile")?.id).toBe("programming");
  });

  it("diagrams are auto unless the course or the unit turns them off; free pictures are on unless the course turns them off", () => {
    expect(diagramsOn(course(), unit())).toBe(true);
    expect(diagramsOn(course({ diagrams: "off" }), unit())).toBe(false);
    expect(diagramsOn(course({ diagrams: "off" }), unit({ diagrams: "auto" }))).toBe(true);
    expect(diagramsOn(course(), unit({ diagrams: "off" }))).toBe(false);
    expect(picturesOn(course())).toBe(true);
    expect(picturesOn(course({ freePictures: false }))).toBe(false);
  });
});

describe("free pictures: Openverse after Commons, every lookup kept", () => {
  const query = { query: "human heart", conceptTitle: "The heart", subject: "Biology" };
  const ov = (license: string) => ({ title: "Heart wax model", creator: "moonjazz", license, license_url: "https://creativecommons.org/publicdomain/mark/1.0/", foreign_landing_url: "https://www.flickr.com/photos/x/1", thumbnail: "https://api.openverse.org/v1/images/abc/thumb/" });

  it("takes only public domain or CC0 from Openverse, through its own thumbnail host", () => {
    expect(pickOpenverse([ov("by-nc"), ov("pdm")], query)).toMatchObject({ url: "https://api.openverse.org/v1/images/abc/thumb/", credit: { author: "moonjazz", license: "Public domain" } });
    expect(pickOpenverse([{ ...ov("cc0"), thumbnail: "https://evil.example/t.png" }], query)).toBeUndefined();
    expect(pickOpenverse([{ ...ov("cc0"), foreign_landing_url: "javascript:x" }], query)).toBeUndefined();
  });

  it("asks Openverse when Commons has nothing, and never asks again for the same words within a week", async () => {
    await db.kv.clear();
    const asked: string[] = [];
    let t = 1_000;
    const fetchImpl = (async (url: string) => {
      asked.push(new URL(url).hostname);
      return new Response(JSON.stringify(url.includes("openverse") ? { results: [ov("cc0")] } : {}));
    }) as never;
    const finder = commonsImageFinder(fetchImpl, () => t);
    expect((await finder.find(query))?.credit.license).toBe("CC0");
    const first = asked.length;
    expect(asked.at(-1)).toBe("api.openverse.org");
    expect((await finder.find(query))?.credit.license).toBe("CC0");
    expect(asked.length).toBe(first);
    t += 8 * 24 * 60 * 60 * 1000;
    await finder.find(query);
    expect(asked.length).toBeGreaterThan(first);
  });

  it("remembers a real miss, but not a failed search", async () => {
    await db.kv.clear();
    let calls = 0;
    const empty = commonsImageFinder((async () => (calls++, new Response(JSON.stringify({ results: [] })))) as never);
    await empty.find(query);
    const afterMiss = calls;
    await empty.find(query);
    expect(calls).toBe(afterMiss);
    await db.kv.clear();
    const broken = commonsImageFinder((async () => (calls++, new Response("busy", { status: 429 }))) as never);
    await broken.find(query);
    const afterFail = calls;
    await broken.find(query);
    expect(calls).toBeGreaterThan(afterFail);
  });
});

import { describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { cacheImages, commonsImageFinder, imageKey, isFreeLicense, pickImage, plainText, searchUrl } from "./commons";

const query = { query: "TCP three-way handshake", conceptTitle: "The TCP handshake", subject: "Computer Networks" };

const page = (over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
  title: "File:TCP Three-Way Handshake.svg",
  index: 1,
  imageinfo: [
    {
      mime: "image/svg+xml",
      thumburl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/71/TCP.svg/800px-TCP.svg.png",
      descriptionurl: "https://commons.wikimedia.org/wiki/File:TCP_Three-Way_Handshake.svg",
      extmetadata: Object.fromEntries(Object.entries({ License: "cc-by-sa-4.0", LicenseShortName: "CC BY-SA 4.0", Artist: '<a href="//commons.wikimedia.org/wiki/User:X">Fleshgrinder</a>', ImageDescription: "Simplified <b>illustration</b> of the handshake", LicenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", ...meta }).map(([k, v]) => [k, { value: v }])),
      ...over,
    },
  ],
});

describe("Wikimedia Commons pictures", () => {
  it("keeps only free licences: public domain, CC0, CC BY and CC BY-SA, never NC or ND", () => {
    for (const ok of ["pd", "cc0", "cc-by-4.0", "cc-by-sa-3.0", "cc-by-sa-2.5-in", "CC BY-SA 4.0", "Public domain"]) expect(isFreeLicense(ok)).toBe(true);
    for (const no of ["cc-by-nc-4.0", "cc-by-nd-2.0", "cc-by-nc-sa-3.0", "fair use", "", "GFDL"]) expect(isFreeLicense(no)).toBe(false);
  });

  it("picks the first free picture, with its author and licence in plain words", () => {
    const found = pickImage([page({}, { License: "cc-by-nc-4.0", LicenseShortName: "CC BY-NC 4.0" }), { ...page(), index: 2 }], query);
    expect(found).toMatchObject({ url: expect.stringContaining("thumb.wikimedia.org"), alt: "Simplified illustration of the handshake", credit: { author: "Fleshgrinder", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:TCP_Three-Way_Handshake.svg" } });
  });

  it("refuses anything that is not a picture served over https from a Commons image host", () => {
    expect(pickImage([page({ mime: "application/pdf" })], query)).toBeUndefined();
    expect(pickImage([page({ thumburl: "https://evil.example/x.png" })], query)).toBeUndefined();
    expect(pickImage([page({ thumburl: "http://upload.wikimedia.org/x.png" })], query)).toBeUndefined();
    expect(plainText("<script>x</script>A &amp; B")).toBe("x A & B");
  });

  it("asks Commons for files only, with no cookies or referrer, and a failure is just no picture", async () => {
    await db.kv.clear();
    expect(searchUrl("cell membrane")).toContain("gsrnamespace=6");
    const seen: RequestInit[] = [];
    const finder = commonsImageFinder((async (_url: string, init: RequestInit) => (seen.push(init), new Response(JSON.stringify({ query: { pages: { "1": page() } } })))) as never);
    expect((await finder.find(query))?.credit.license).toBe("CC BY-SA 4.0");
    expect(seen[0]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    await db.kv.clear(); // the lookup above is remembered; these cases must search again
    const broken = commonsImageFinder((async () => { throw new TypeError("Failed to fetch"); }) as never);
    expect(await broken.find(query)).toBeUndefined();
    expect(await commonsImageFinder((async () => new Response("nope", { status: 500 })) as never).find(query)).toBeUndefined();
  });

  it("tries the full search words, then fewer, always filtered to pictures", async () => {
    await db.kv.clear();
    const { queryVariants } = await import("./commons");
    expect(queryVariants("normal electrocardiogram ECG waveform")).toEqual(["normal electrocardiogram ECG waveform filetype:bitmap|drawing", "normal electrocardiogram ECG filetype:bitmap|drawing", "normal electrocardiogram filetype:bitmap|drawing"]);
    expect(queryVariants("heart")).toEqual(["heart filetype:bitmap|drawing"]);
    const asked: string[] = [];
    const finder = commonsImageFinder((async (url: string) => (asked.push(new URL(url).searchParams.get("gsrsearch")!), new Response(JSON.stringify(asked.length < 3 ? {} : { query: { pages: { "1": page() } } })))) as never);
    expect(await finder.find({ ...query, query: "normal electrocardiogram ECG waveform" })).toBeTruthy();
    expect(asked).toHaveLength(3);
  });

  it("saves a picture on the device for offline use, only from Commons hosts", async () => {
    await db.kv.clear();
    const url = "https://upload.wikimedia.org/wikipedia/commons/a/ab/X.png";
    let calls = 0;
    const fetchImpl = (async () => (calls++, new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }))) as never;
    await cacheImages([url, "https://evil.example/y.png"], fetchImpl);
    await cacheImages([url], fetchImpl);
    expect(calls).toBe(1);
    expect(await db.kv.get(imageKey(url))).toBeTruthy();
  });
});

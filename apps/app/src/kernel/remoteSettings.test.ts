import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS } from "./firebaseAdapter";
import { parseModelNames, parsePacing } from "./remoteSettings";

const from = (values: Record<string, string>) => (key: string) => values[key];

describe("model names from Remote Config", () => {
  it("uses valid values", () => {
    const names = parseModelNames(from({ model_cloud_fast: "gemini-3.5-flash", model_cloud_smart: "gemini-4-hydrogen" }));
    expect(names.cloudFast).toBe("gemini-3.5-flash");
    expect(names.cloudTools).toBe(DEFAULT_MODELS.cloudTools);
  });

  it("falls back to the code default for missing, empty or bad values, each on its own", () => {
    const bad = parseModelNames(from({ model_cloud_fast: "", model_cloud_smart: "Not A Model!", model_cloud_tools: "projects/x/models/y", model_cloud_deep: "x" }));
    expect(bad).toEqual(DEFAULT_MODELS);
    expect(parseModelNames(() => undefined)).toEqual(DEFAULT_MODELS);
    expect(parseModelNames(from({ model_tts: "gemini-9-tts" })).tts).toBe("gemini-9-tts");
    expect(parseModelNames(from({ model_tts: "No Good" })).tts).toBe(DEFAULT_MODELS.tts);
  });

  it("trims whitespace and rejects anything that could change the request path", () => {
    expect(parseModelNames(from({ model_cloud_fast: " gemini-3.5-flash " })).cloudFast).toBe("gemini-3.5-flash");
    expect(parseModelNames(from({ model_cloud_fast: "../../evil" })).cloudFast).toBe(DEFAULT_MODELS.cloudFast);
  });
});

describe("parsePacing", () => {
  it("reads good values, clamps wild ones and keeps the defaults for junk", () => {
    expect(parsePacing((key) => ({ cloud_max_concurrent: "2", cloud_requests_per_minute: "20" })[key])).toEqual({ maxConcurrent: 2, perMinute: 20, interactiveReserve: 1 });
    expect(parsePacing((key) => ({ cloud_max_concurrent: "0", cloud_requests_per_minute: "100000" })[key])).toEqual({ maxConcurrent: 1, perMinute: 600, interactiveReserve: 0 });
    expect(parsePacing(() => undefined)).toEqual({ maxConcurrent: 8, perMinute: 60, interactiveReserve: 2 });
    expect(parsePacing(() => "many")).toEqual({ maxConcurrent: 8, perMinute: 60, interactiveReserve: 2 });
    expect(parsePacing((key) => ({ cloud_max_concurrent: "6", cloud_interactive_reserve: "3" })[key])).toEqual({ maxConcurrent: 6, perMinute: 60, interactiveReserve: 3 });
  });
});

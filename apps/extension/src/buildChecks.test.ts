import { describe, expect, it } from "vitest";
import { productionEnvProblems, REQUIRED_PRODUCTION_ENV } from "./buildChecks";

const good = Object.fromEntries(REQUIRED_PRODUCTION_ENV.map((k) => [k, k === "VITE_WEB_APP_URL" ? "https://app.example.org" : "x"]));

describe("productionEnvProblems", () => {
  it("accepts a complete environment", () => expect(productionEnvProblems(good)).toEqual([]));
  it("names every missing setting", () => expect(productionEnvProblems({})).toHaveLength(REQUIRED_PRODUCTION_ENV.length));
  it("refuses a blank, a local, a plain-http or a malformed app address", () => {
    for (const bad of ["  ", "http://localhost:5173", "http://app.example.org", "not a url"]) expect(productionEnvProblems({ ...good, VITE_WEB_APP_URL: bad }).length).toBeGreaterThan(0);
  });
  it("refuses an App Check debug token", () => expect(productionEnvProblems({ ...good, VITE_APPCHECK_DEBUG_TOKEN: "t" })).toHaveLength(1));
});

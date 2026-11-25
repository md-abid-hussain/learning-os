import { describe, expect, it } from "vitest";
import { pageKey, samePage } from "./address";

describe("samePage", () => {
  it.each([
    ["https://a.org/post", "https://a.org/post#intro"],
    ["https://a.org/post/", "https://a.org/post"],
    ["https://a.org/post?utm_source=x&b=2&a=1", "https://a.org/post?a=1&b=2"],
    ["https://A.org/post?fbclid=abc", "https://a.org/post"],
  ])("%s is the same page as %s", (a, b) => expect(samePage(a, b)).toBe(true));
  it.each([
    ["https://a.org/post?id=1", "https://a.org/post?id=2"],
    ["https://a.org/post", "https://a.org/other"],
    ["https://a.org/post", "http://a.org/post"],
    ["https://a.org/post", undefined],
    ["chrome://extensions", "chrome://extensions"],
    ["not a url", "not a url"],
  ])("%s is not the same page as %s", (a, b) => expect(samePage(a, b)).toBe(false));
  it("has no key for what is not a web address", () => expect(pageKey("file:///x")).toBeNull());
});

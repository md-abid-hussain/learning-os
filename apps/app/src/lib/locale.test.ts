import { describe, expect, it } from "vitest";
import { displayLocale } from "./locale";

describe("displayLocale", () => {
  it("is English even when the browser's first language is not", () => {
    expect(displayLocale(["fr-FR"])).toBe("en");
    expect(displayLocale(["de", "fr"])).toBe("en");
    expect(displayLocale([])).toBe("en");
  });
  it("keeps the person's English regional variant, the first English one in the list", () => {
    expect(displayLocale(["fr-FR", "en-IN"])).toBe("en-IN");
    expect(displayLocale(["en-US"])).toBe("en-US");
    expect(displayLocale(["en-GB", "en-US"])).toBe("en-GB");
    expect(displayLocale(["en"])).toBe("en");
  });
  it("does not take a language that only starts with en", () => {
    expect(displayLocale(["enm-GB", "en-AU"])).toBe("en-AU");
  });
  it("formats a date inside an English sentence in English", () => {
    const monday = new Date(Date.UTC(2026, 10, 23, 12));
    expect(new Intl.DateTimeFormat(displayLocale(["fr-FR"]), { weekday: "long", timeZone: "UTC" }).format(monday)).toBe("Monday");
  });
});

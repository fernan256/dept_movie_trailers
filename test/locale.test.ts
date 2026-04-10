import { describe, it, expect } from "vitest";
import { normalizeTag, resolveLanguage } from "../src/lib/locale.js";

describe("locale", () => {
  it("normalizes well-formed tags", () => {
    expect(normalizeTag("en-US")).toBe("en-US");
    expect(normalizeTag("ES-es")).toBe("es-ES");
    expect(normalizeTag("fr")).toBe("fr");
  });

  it("rejects garbage", () => {
    expect(normalizeTag("")).toBeUndefined();
    expect(normalizeTag("zz-zz-zz")).toBeUndefined();
    expect(normalizeTag("english")).toBeUndefined();
  });

  it("parses first tag from Accept-Language", () => {
    expect(normalizeTag("es-ES,es;q=0.9,en;q=0.8")).toBe("es-ES");
  });

  it("resolves in priority order", () => {
    expect(resolveLanguage("fr-FR", "en-US", "en-US")).toBe("fr-FR");
    expect(resolveLanguage(undefined, "es-ES,es;q=0.9", "en-US")).toBe("es-ES");
    expect(resolveLanguage(undefined, undefined, "en-US")).toBe("en-US");
    expect(resolveLanguage("bogus", "also-bogus-input", "en-US")).toBe("en-US");
  });
});

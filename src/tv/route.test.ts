import { describe, expect, it } from "vitest";
import { epKey, hashFromView, parseEpKey, viewFromHash } from "./App";
describe("ruta en la URL", () => {
  it("F5 mantiene la página", () => {
    expect(viewFromHash("#/series")).toEqual({ page: "series" });
    expect(viewFromHash(hashFromView({ page: "title", id: "lulu-ab c" }))).toEqual({ page: "title", id: "lulu-ab c" });
    expect(viewFromHash("")).toEqual({ page: "home" });
  });
  it("enlace profundo a un episodio (#/title/slug/t1e5)", () => {
    expect(viewFromHash("#/title/adventure-time/t1e5")).toEqual({
      page: "title",
      id: "adventure-time",
      ep: "t1e5",
    });
    expect(hashFromView({ page: "title", id: "adventure-time", ep: "t1e5" })).toBe(
      "#/title/adventure-time/t1e5",
    );
    // el episodio solo se conserva en la ruta del título
    expect(hashFromView({ page: "series", id: "x", ep: "t1e5" })).toBe("#/series/x");
  });
  it("clave de episodio temporada/episodio", () => {
    expect(epKey({ season: 2, number: 10 })).toBe("t2e10");
    expect(parseEpKey("t2e10")).toEqual({ season: 2, number: 10 });
    expect(parseEpKey("cualquier-cosa")).toBeNull();
  });
});

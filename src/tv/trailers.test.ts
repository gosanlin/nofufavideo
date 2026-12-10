import { describe, expect, it } from "vitest";
import { resolveSeasonTrailer, resolveTrailer, titleKey, type TrailerIndex } from "./trailers";

const index: TrailerIndex = {
  adventuretime: { base: "base01", seasons: { "1": "s1", "2": "s2" } },
};

describe("índice de tráilers", () => {
  it("normaliza el nombre para la clave", () => {
    expect(titleKey("Adventure Time")).toBe("adventuretime");
    expect(titleKey("Hora de Aventura")).toBe("horadeaventura");
    expect(titleKey("Dragon Ball Z: Dead Zone (1989)")).toBe("dragonballzdeadzone1989");
  });
  it("elige el tráiler de la temporada pedida", () => {
    expect(resolveTrailer(index, ["Adventure Time"], 1)).toBe("s1");
    expect(resolveTrailer(index, ["Adventure Time"], 2)).toBe("s2");
  });
  it("si la temporada no tiene tráiler usa el general", () => {
    expect(resolveTrailer(index, ["Adventure Time"], 9)).toBe("base01");
  });
  it("prueba varios nombres (metadata y catálogo)", () => {
    expect(resolveTrailer(index, ["Hora de Aventura", "Adventure Time"], 2)).toBe("s2");
  });
  it("el tráiler específico de temporada no cae al general", () => {
    expect(resolveSeasonTrailer(index, ["Adventure Time"], 2)).toBe("s2");
    expect(resolveSeasonTrailer(index, ["Adventure Time"], 9)).toBeUndefined();
    expect(resolveSeasonTrailer(index, ["Hora de Aventura", "Adventure Time"], 1)).toBe("s1");
  });
  it("sin datos usa el tráiler de la metadata", () => {
    expect(resolveTrailer(index, ["Desconocido"], 1, "metaId")).toBe("metaId");
    expect(resolveTrailer(null, ["Adventure Time"], 1, "metaId")).toBe("metaId");
  });
});

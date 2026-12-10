import { describe, expect, it } from "vitest";
import { franchiseKey, releaseKey, sortByRelease } from "./franchise";

describe("franchiseKey", () => {
  it("groups the first film with its sequels", () => {
    expect(franchiseKey("John Wick")).toBe(franchiseKey("John Wick: Capítulo 2"));
    expect(franchiseKey("John Wick (2014)")).toBe("John Wick");
    expect(franchiseKey("John Wick - Parabellum")).toBe("John Wick");
  });
});

describe("orden por fecha de estreno", () => {
  it("usa el año de la metadata y el (YYYY) del título como respaldo", () => {
    expect(releaseKey("2014", "John Wick")).toEqual([2014, 0, 0]);
    expect(releaseKey(undefined, "John Wick (2019)")).toEqual([2019, 0, 0]);
    expect(releaseKey("", "Sin fecha")).toEqual([9999, 12, 31]);
  });
  it("lee año, mes y día cuando están disponibles", () => {
    expect(releaseKey("2014-10-24", "John Wick")).toEqual([2014, 10, 24]);
  });
  it("ordena la franquicia de más vieja a más nueva", () => {
    const wick = [
      { title: "John Wick: Capítulo 4", year: "2023" },
      { title: "John Wick", year: "2014" },
      { title: "John Wick: Capítulo 3 - Parabellum", year: "2019" },
      { title: "John Wick: Capítulo 2", year: "2017" },
    ];
    expect(sortByRelease(wick).map((x) => x.year)).toEqual(["2014", "2017", "2019", "2023"]);
  });
  it("sin fecha mantiene el título al final", () => {
    const dragon = [
      { title: "Dragon Ball Z: La resurrección de Freezer", year: "2015" },
      { title: "Dragon Ball Z: La batalla de los dioses", year: "2013" },
      { title: "Dragon Ball: película rara", year: "" },
    ];
    expect(sortByRelease(dragon).map((x) => x.title)).toEqual([
      "Dragon Ball Z: La batalla de los dioses",
      "Dragon Ball Z: La resurrección de Freezer",
      "Dragon Ball: película rara",
    ]);
  });
});

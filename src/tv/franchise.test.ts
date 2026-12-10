import { describe, expect, it } from "vitest";
import { franchiseKey } from "./franchise";

describe("franchiseKey", () => {
  it("groups the first film with its sequels", () => {
    expect(franchiseKey("John Wick")).toBe(franchiseKey("John Wick: Capítulo 2"));
    expect(franchiseKey("John Wick (2014)")).toBe("John Wick");
    expect(franchiseKey("John Wick - Parabellum")).toBe("John Wick");
  });
});

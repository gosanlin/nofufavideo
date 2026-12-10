import { describe, expect, it } from "vitest";
import { trailerEmbed, youtubeId } from "./trailer";

describe("tráiler de YouTube", () => {
  it("acepta un id suelto o una URL de YouTube", () => {
    expect(youtubeId("6r0s41Ju5XA")).toBe("6r0s41Ju5XA");
    expect(youtubeId("https://www.youtube.com/watch?v=6r0s41Ju5XA")).toBe("6r0s41Ju5XA");
    expect(youtubeId("https://youtu.be/6r0s41Ju5XA?t=30")).toBe("6r0s41Ju5XA");
    expect(youtubeId("https://www.youtube.com/embed/6r0s41Ju5XA")).toBe("6r0s41Ju5XA");
    expect(youtubeId("https://www.youtube.com/shorts/6r0s41Ju5XA")).toBe("6r0s41Ju5XA");
  });
  it("ignora enlaces que no son de YouTube", () => {
    expect(youtubeId("https://vimeo.com/123456")).toBeUndefined();
    expect(youtubeId("")).toBeUndefined();
  });
  it("genera el embed sin cookies", () => {
    expect(trailerEmbed("6r0s41Ju5XA")).toBe("https://www.youtube-nocookie.com/embed/6r0s41Ju5XA?rel=0");
  });
});

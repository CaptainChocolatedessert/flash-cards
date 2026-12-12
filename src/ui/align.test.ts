import { describe, expect, it } from "vitest";
import { alignSpelling, differs } from "./align.js";

/** Render the two rows the way the screen does, gaps as dots, for readable expectations. */
function rows(typed: string, word: string): [string, string] {
  const cols = alignSpelling(typed, word);
  return [cols.map((c) => c.typed ?? "·").join(""), cols.map((c) => c.word ?? "·").join("")];
}

describe("lining a misspelling up against the word", () => {
  it("marks a missing letter as a gap in what was typed", () => {
    expect(rows("befor", "before")).toEqual(["befor·", "before"]);
    expect(rows("hight", "height")).toEqual(["h·ight", "height"]);
  });

  it("marks an extra letter as a gap in the word", () => {
    expect(rows("alwayse", "always")).toEqual(["alwayse", "always·"]);
  });

  it("lines up a swapped letter in the same column", () => {
    expect(rows("bitter", "better")).toEqual(["bitter", "better"]);
    const swapped = alignSpelling("bitter", "better").filter(differs);
    expect(swapped).toEqual([{ typed: "i", word: "e" }]);
  });

  it("keeps shared letters in line rather than swapping everything after a gap", () => {
    expect(rows("bye", "buy")).toEqual(["b·ye", "buy·"]);
    expect(rows("thouse", "those")).toEqual(["thouse", "tho·se"]);
    expect(rows("countrys", "countries")).toEqual(["countr·ys", "countries"]);
  });

  it("copes with a blank and with an exact match", () => {
    expect(rows("", "cat")).toEqual(["···", "cat"]);
    expect(alignSpelling("cat", "cat").some(differs)).toBe(false);
  });

  it("keeps apostrophes and spaces as ordinary characters", () => {
    expect(rows("theyre", "they're")).toEqual(["they·re", "they're"]);
  });
});

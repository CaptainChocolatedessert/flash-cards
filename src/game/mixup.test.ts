import { describe, expect, it } from "vitest";
import { mixUpFor } from "./multiplication.js";

describe("naming the fact a wrong answer belongs to", () => {
  it("names another fact from the same table", () => {
    // The commonest real confusions, from an actual child's record.
    expect(mixUpFor("6x7", "54")).toEqual({ left: 6, right: 9 });
    expect(mixUpFor("11x12", "121")).toEqual({ left: 11, right: 11 });
    expect(mixUpFor("7x8", "48")).toEqual({ left: 6, right: 8 });
  });

  it("picks the nearer fact when two in the same tables fit", () => {
    // 72 for 6 × 9 is both 6 × 12 and 8 × 9; 8 is nearer 6 than 12 is to 9.
    expect(mixUpFor("6x9", "72")).toEqual({ left: 8, right: 9 });
  });

  it("says nothing when the answer is not from either table, or is not a number", () => {
    expect(mixUpFor("6x7", "32")).toBeNull();
    expect(mixUpFor("6x7", "")).toBeNull();
    expect(mixUpFor("6x7", "6t5q")).toBeNull();
    expect(mixUpFor("6x7", "42")).toBeNull();
    expect(mixUpFor("6x7", "90")).toBeNull(); // 6 × 15 is off the table, and 90 is no 7s answer
    expect(mixUpFor("6x7", "84")).toEqual({ left: 7, right: 12 }); // but 84 is a 7s answer
  });
});

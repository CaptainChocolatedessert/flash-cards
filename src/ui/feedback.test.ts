import { describe, expect, it } from "vitest";
import { mulberry32 } from "../core/index.js";
import { MessagePicker } from "./feedback.js";

describe("the rotating messages", () => {
  it("never says the same thing twice running", () => {
    const picker = new MessagePicker(mulberry32(1), true);
    let last = "";
    for (let i = 0; i < 200; i++) {
      const next = picker.copy();
      expect(next).not.toBe(last);
      last = next;
    }
  });

  it("puts the session count into a learned message when it is two or more", () => {
    const picker = new MessagePicker(mulberry32(2), true);
    for (let i = 0; i < 30; i++) {
      const message = picker.learned(7);
      expect(message).toContain("7");
      expect(message).not.toContain("{n}");
    }
    expect(picker.learned(1)).not.toMatch(/\d/);
    expect(picker.learned(null)).not.toMatch(/\d/);
  });

  it("only says 'missed' where practice always means a miss", () => {
    const tables = new MessagePicker(mulberry32(3), false);
    for (let i = 0; i < 100; i++) expect(tables.learned(4)).not.toMatch(/missed/i);
  });
});

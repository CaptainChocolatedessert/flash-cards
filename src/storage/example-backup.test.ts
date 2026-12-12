import { describe, expect, it } from "vitest";
import text from "../../examples/flash-cards-progress-2026-12-12.json?raw";
import { parseBackup } from "./backup.js";

/**
 * A real export from the live game, kept in `examples/`. The fixtures in
 * `fixtures.ts` are built to exercise every field; this one is what months of
 * actual play produce, and the backups sitting in a downloads folder look like
 * it. If the validator ever stops reading it, a restore from one of those files
 * fails too.
 */
describe("the example backup", () => {
  it("still imports", () => {
    const backup = parseBackup(text);
    expect(backup.profiles.length).toBe(5);
  });

  it("imports without losing anything", () => {
    expect(parseBackup(text)).toEqual(JSON.parse(text));
  });
});

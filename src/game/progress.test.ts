import { describe, expect, it } from "vitest";
import { newItem } from "../core/index.js";
import type { LearningTrack, SessionSummary } from "../storage/index.js";
import { factStanding, learnedHistory, localDay } from "./progress.js";

const NOON = new Date(2026, 10, 16, 12, 0, 0).getTime(); // 16 November, local noon
const DAY = 24 * 60 * 60 * 1000;

function session(at: number): SessionSummary {
  return { startedAt: at, endedAt: at + 600_000, asked: 10, correct: 7, introduced: 2, correctChars: 0, typingMs: 0 };
}

function learnedOn(at: number | null): LearningTrack {
  return { sessions: 0, lastSessionAt: null, learnedAt: at, learnedAfter: 2 };
}

describe("where a fact stands on the grid", () => {
  it("reads the box", () => {
    const at = (box: 1 | 2 | 3 | 4 | 5 | 6) => ({ ...newItem("6x8", 0), box, timesSeen: 3 });
    expect(factStanding(undefined)).toBe("unmet");
    expect(factStanding(newItem("6x8", 0))).toBe("unmet");
    expect(factStanding(at(1))).toBe("practising");
    expect(factStanding(at(2))).toBe("practising");
    expect(factStanding(at(3))).toBe("getting");
    expect(factStanding(at(4))).toBe("getting");
    expect(factStanding(at(5))).toBe("known");
    expect(factStanding(at(6))).toBe("known");
  });
});

describe("words learned over time", () => {
  const group = (id: string): number => (id.startsWith("hard") ? 1 : 0);

  it("counts each word once, from the day it stuck, and only ever goes up", () => {
    const learning = {
      easy1: learnedOn(NOON),
      hard1: learnedOn(NOON + 2 * DAY),
      easy2: learnedOn(NOON + 2 * DAY),
      practising: learnedOn(null),
    };
    const sessions = [session(NOON - 3 * DAY), session(NOON), session(NOON + DAY), session(NOON + 2 * DAY)];
    const history = learnedHistory(learning, sessions, group, 2);
    expect(history).toEqual([
      { day: localDay(NOON), counts: [1, 0] },
      { day: localDay(NOON + DAY), counts: [1, 0] },
      { day: localDay(NOON + 2 * DAY), counts: [2, 1] },
    ]);
  });

  it("keeps only the most recent days", () => {
    const learning = { a: learnedOn(NOON) };
    const sessions = Array.from({ length: 15 }, (_, i) => session(NOON + i * DAY));
    const history = learnedHistory(learning, sessions, group, 2, 10);
    expect(history).toHaveLength(10);
    expect(history.at(-1)?.day).toBe(localDay(NOON + 14 * DAY));
  });

  it("is empty until something has been learned", () => {
    expect(learnedHistory({}, [session(NOON)], group, 2)).toEqual([]);
    expect(learnedHistory(undefined, [session(NOON)], group, 2)).toEqual([]);
  });
});

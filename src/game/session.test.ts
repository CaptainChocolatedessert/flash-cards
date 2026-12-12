import { describe, expect, it } from "vitest";
import {
  FAST_TRACK_BOX,
  LOW_BOX_CEILING,
  mulberry32,
  multiplicationModel,
  newItem,
  newProficiency,
  predict,
  applyAttempt,
} from "../core/index.js";
import { newRecord } from "../storage/index.js";
import type { Backup, SubjectProgress } from "../storage/index.js";
import example from "../../examples/flash-cards-progress-2026-12-12.json";
import type { ItemState } from "../core/index.js";
import {
  EASY_FLOOR,
  LEARNING_SET,
  advance,
  backfillLearning,
  endSession,
  startSession,
  submit,
  typingSpeed,
} from "./session.js";
import type { Deck, Response, Session, SessionConfig } from "./session.js";
import {
  answeredFromMemory,
  correctAnswer,
  isCorrect,
  multiplicationDeck,
  multiplicationFluencyLimitMs,
} from "./multiplication.js";

const T0 = Date.parse("2026-09-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function config(seed = 1): SessionConfig {
  return { deck: multiplicationDeck(), model: multiplicationModel(), rng: mulberry32(seed) };
}

function emptyProgress(): SubjectProgress {
  return newRecord("Sam", T0).subjects.multiplication;
}

function answer(correct: boolean, overrides: Partial<Response> = {}): Response {
  return {
    correct,
    answer: correct ? "56" : "54",
    elapsedMs: 2200,
    keystrokes: [
      { t: 900, key: "5" },
      { t: 1040, key: correct ? "6" : "4" },
    ],
    ...overrides,
  };
}

/**
 * An item met in an earlier session, sitting in box 3 and due now: an ordinary
 * review. Not one still being learned — those are spaced out behind easier
 * questions, which is tested separately.
 */
function dueReview(itemId: string): ItemState {
  return { ...newItem(itemId, T0 - 5 * DAY), box: 3, dueAt: T0 - DAY, timesSeen: 2, timesCorrect: 2 };
}

/** Play through, answering each question with `decide`. Returns the finished session. */
function play(
  session: Session,
  cfg: SessionConfig,
  decide: (itemId: string, index: number) => boolean,
  limit = 200,
  now = T0,
): Session {
  let current = advance(session, cfg, now);
  let i = 0;
  while (current.current !== null && i < limit) {
    const correct = decide(current.current.itemId, i);
    current = submit(current, cfg, answer(correct), now + i * 1000);
    current = advance(current, cfg, now + i * 1000);
    i += 1;
  }
  return current;
}

describe("starting a session", () => {
  it("asks nothing before it is advanced", () => {
    expect(startSession(emptyProgress(), T0).current).toBeNull();
  });

  it("introduces material when there is no history at all", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    expect(session.current).not.toBeNull();
    expect(session.current?.firstExposure).toBe(true);
    expect(cfg.deck.itemIds).toContain(session.current?.itemId);
  });

  it("keeps enough ahead of the child that a missed item is not echoed back", () => {
    const cfg = config();
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const missed = session.current?.itemId ?? "";

    session = submit(session, cfg, answer(false), T0 + 3000);
    session = advance(session, cfg, T0 + 3000);

    // The miss comes back later in the session, but not as the very next
    // question — that would be echo rather than recall.
    expect(session.current?.itemId).not.toBe(missed);
    expect(session.queue).toContain(missed);
  });

  it("asks due reviews before introducing anything new", () => {
    const progress = emptyProgress();
    const seen = dueReview("3x4");
    const withHistory: SubjectProgress = { ...progress, items: { "3x4": seen } };

    const session = advance(startSession(withHistory, T0), config(), T0);

    expect(session.current?.itemId).toBe("3x4");
    expect(session.current?.firstExposure).toBe(false);
  });

  it("leaves items that are not due yet alone", () => {
    const notDue = applyAttempt(newItem("3x4", T0), {
      correct: true,
      mode: "untimed",
      at: T0,
      elapsedMs: 1000,
    });
    const progress: SubjectProgress = { ...emptyProgress(), items: { "3x4": notDue } };

    const session = advance(startSession(progress, T0 + DAY), config(), T0 + DAY);

    // Fast-tracked to box 5, so it is 21 days out; anything asked now is new.
    expect(session.current?.itemId).not.toBe("3x4");
    expect(session.introducedIds.length).toBeGreaterThan(0);
    expect(session.progress.items["3x4"]).toEqual(notDue);
  });
});

describe("answering", () => {
  it("fast-tracks a correct first exposure out of the cycle", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const itemId = session.current?.itemId ?? "";

    const after = submit(session, cfg, answer(true), T0 + 3000);

    expect(after.progress.items[itemId]?.box).toBe(FAST_TRACK_BOX);
    expect(after.correct).toBe(1);
    expect(after.asked).toBe(1);
  });

  it("sends a missed item to box 1 and brings it back this session", () => {
    const cfg = config();
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const itemId = session.current?.itemId ?? "";

    session = submit(session, cfg, answer(false), T0 + 3000);

    expect(session.progress.items[itemId]?.box).toBe(1);
    expect(session.queue).toContain(itemId);
    expect(session.correct).toBe(0);
  });

  it("holds a right-but-slow answer where it is when the subject gates on speed", () => {
    const cfg: SessionConfig = { ...config(), fluencyLimitMs: multiplicationFluencyLimitMs };
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const itemId = session.current?.itemId ?? "";

    session = submit(session, cfg, answer(true, { elapsedMs: 20_000 }), T0 + 20_000);

    // No fast-track: the fact was worked out, not remembered.
    expect(session.progress.items[itemId]?.box).toBe(1);
    // Still a right answer everywhere else it is counted.
    expect(session.correct).toBe(1);
    expect(session.progress.items[itemId]?.timesCorrect).toBe(1);
    // And not brought back within the session — that is what a miss earns, and
    // an item re-asked five questions later would be measuring echo anyway.
    expect(session.queue).not.toContain(itemId);
  });

  it("still tells the estimator a slow right answer was right", () => {
    const cfg: SessionConfig = { ...config(), fluencyLimitMs: multiplicationFluencyLimitMs };
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const band = session.current?.band ?? "";
    const before = predict(session.progress.proficiency, cfg.model, band);

    const after = submit(session, cfg, answer(true, { elapsedMs: 20_000 }), T0 + 20_000);

    // The estimator answers "would they get an unseen fact right", and a slow
    // right answer is still a right one. Speed governs the box, not the chart.
    expect(predict(after.progress.proficiency, cfg.model, band)).toBeGreaterThan(before);
  });

  it("leaves a subject with no fluency limit promoting on correctness alone", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const itemId = session.current?.itemId ?? "";

    const after = submit(session, cfg, answer(true, { elapsedMs: 60_000 }), T0 + 60_000);

    expect(after.progress.items[itemId]?.box).toBe(FAST_TRACK_BOX);
  });

  it("gives the screen the same verdict the scheduler used", () => {
    // The feedback card decides what to say by calling this; the engine decides
    // where the fact goes by calling the limit. They have to agree, or a child
    // is told one thing and shown another.
    const limit = multiplicationFluencyLimitMs("7x8");
    expect(answeredFromMemory("7x8", limit)).toBe(true);
    expect(answeredFromMemory("7x8", limit + 1)).toBe(false);
  });

  it("records the keystroke timeline and what was typed", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);

    const after = submit(
      session,
      cfg,
      answer(false, { answer: "54", keystrokes: [{ t: 800, key: "5" }, { t: 1500, key: "4" }] }),
      T0 + 3000,
    );

    const attempt = after.progress.attempts[0];
    expect(attempt?.answer).toBe("54");
    expect(attempt?.keystrokes).toEqual([{ t: 800, key: "5" }, { t: 1500, key: "4" }]);
    expect(attempt?.firstExposure).toBe(true);
  });

  it("moves the estimator on a first exposure", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const before = session.progress.proficiency;

    const after = submit(session, cfg, answer(false), T0 + 1000);

    expect(after.progress.proficiency.observations).toBe(1);
    expect(after.progress.proficiency.ability).toBeLessThan(before.ability);
  });

  it("leaves the estimator alone on a review", () => {
    // Once an item is in the box system, its result says something about that
    // item's rehearsal state, not about ability on unseen ones.
    const cfg = config();
    const seen = dueReview("3x4");
    const progress: SubjectProgress = { ...emptyProgress(), items: { "3x4": seen } };

    let session = advance(startSession(progress, T0), cfg, T0);
    expect(session.current?.itemId).toBe("3x4");
    const before = session.progress.proficiency;

    session = submit(session, cfg, answer(true), T0 + 2000);

    expect(session.progress.proficiency.observations).toBe(before.observations);
    expect(session.progress.proficiency.ability).toBe(before.ability);
    // The box still moved — correctness schedules, it just does not rate.
    expect(session.progress.items["3x4"]?.box).toBe(4);
  });

  it("credits a first exposure to the larger factor's table", () => {
    const cfg = config();
    const session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const question = session.current;
    const [a, b] = (question?.itemId ?? "1x1").split("x").map(Number);

    expect(question?.band).toBe(String(Math.max(a ?? 0, b ?? 0)));
  });
});

describe("timed questions", () => {
  /** Box 4+ is asked against the clock, and a timed miss must not demote. */
  function progressWithKnownFact(): SubjectProgress {
    let state = newItem("6x7", T0 - 100 * DAY);
    // Correct first exposure fast-tracks to box 5, which is timed.
    state = applyAttempt(state, {
      correct: true,
      mode: "untimed",
      at: T0 - 100 * DAY,
      elapsedMs: 2000,
    });
    return { ...emptyProgress(), items: { "6x7": state } };
  }

  it("asks a well-known fact against the clock", () => {
    const session = advance(startSession(progressWithKnownFact(), T0), config(), T0);
    expect(session.current?.itemId).toBe("6x7");
    expect(session.current?.mode).toBe("timed");
  });

  it("does not demote on a timed miss, and does not requeue it", () => {
    const cfg = config();
    const before = progressWithKnownFact();
    const session = advance(startSession(before, T0), cfg, T0);

    const after = submit(session, cfg, answer(false), T0 + 9000);

    expect(after.progress.items["6x7"]?.box).toBe(before.items["6x7"]?.box);
    expect(after.queue).not.toContain("6x7");
    // Still counted as a miss in the session readout — it just does not schedule.
    expect(after.correct).toBe(0);
    expect(after.asked).toBe(1);
  });
});

describe("the volume governor", () => {
  it("cycles a small set rather than piling on more when the child misses everything", () => {
    const cfg = config();
    // Miss everything, so every introduction lands in box 1 and stays there.
    const session = play(startSession(emptyProgress(), T0), cfg, () => false, 400);

    // The queue top-up is the binding gate here, well under the ceiling: a
    // child who is getting nothing right ends up working a handful of facts
    // rather than being handed fifteen unknowns.
    expect(session.introducedIds.length).toBeLessThanOrEqual(LOW_BOX_CEILING);
    expect(session.introducedIds.length).toBeLessThanOrEqual(8);
    expect(session.introducedIds.length).toBeGreaterThan(1);

    const inLowBoxes = Object.values(session.progress.items).filter(
      (s) => s.box === 1 || s.box === 2,
    );
    expect(inLowBoxes).toHaveLength(session.introducedIds.length);
  });

  it("never exceeds the ceiling on items churning in the low boxes", () => {
    const cfg = config(3);
    // Right two times in three: enough correct answers to keep draining the
    // queue and pulling more in, so the ceiling is what has to hold.
    const session = play(startSession(emptyProgress(), T0), cfg, (_, i) => i % 3 !== 0, 400);

    const inLowBoxes = Object.values(session.progress.items).filter(
      (s) => s.box === 1 || s.box === 2,
    );
    expect(inLowBoxes.length).toBeLessThanOrEqual(LOW_BOX_CEILING);
  });

  it("keeps introducing when everything is answered right, since nothing piles up", () => {
    const cfg = config();
    const session = play(startSession(emptyProgress(), T0), cfg, () => true, 200);

    // Every correct first exposure is fast-tracked straight to box 5, so the low
    // boxes never fill and the whole deck is reachable in one sitting.
    expect(session.introducedIds.length).toBe(cfg.deck.itemIds.length);
    expect(session.current).toBeNull();
  });

  it("never introduces the same fact twice", () => {
    const cfg = config();
    const session = play(startSession(emptyProgress(), T0), cfg, (_, i) => i % 3 !== 0, 400);
    const ids = Object.keys(session.progress.items);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("finishing", () => {
  it("writes a summary with the session's counts", () => {
    const cfg = config();
    const session = play(startSession(emptyProgress(), T0), cfg, (_, i) => i % 2 === 0, 8);

    const outcome = endSession(session, T0 + 300_000);
    const summary = outcome.progress.sessions.at(-1);

    expect(summary?.asked).toBe(session.asked);
    expect(summary?.correct).toBe(session.correct);
    expect(summary?.introduced).toBe(outcome.introduced);
    expect(summary?.startedAt).toBe(T0);
    expect(summary?.endedAt).toBe(T0 + 300_000);

    // Fewer facts were reached than were queued ahead of the child, and the
    // summary reports the ones actually met.
    expect(outcome.introduced).toBeLessThan(session.introducedIds.length);
  });

  it("leaves no summary when nothing was asked", () => {
    const outcome = endSession(startSession(emptyProgress(), T0), T0 + 1000);
    expect(outcome.progress.sessions).toHaveLength(0);
  });

  it("forgets facts that were queued up but never actually asked", () => {
    const cfg = config();
    // One question answered, with the queue topped up well beyond it.
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    const asked = session.current?.itemId ?? "";
    session = submit(session, cfg, answer(true), T0 + 2000);
    expect(session.introducedIds.length).toBeGreaterThan(1);

    const outcome = endSession(session, T0 + 3000);

    // Only the fact the child actually saw stays in the record. The rest were
    // queued ahead of them and would otherwise sit in box 1 for ever, counting
    // as met and throttling the governor.
    expect(Object.keys(outcome.progress.items)).toEqual([asked]);
    expect(outcome.introduced).toBe(1);
    expect(outcome.progress.sessions.at(-1)?.introduced).toBe(1);
  });

  it("does not count facts met in an earlier session as newly introduced", () => {
    const cfg = config();
    const old = dueReview("3x4");
    const progress: SubjectProgress = { ...emptyProgress(), items: { "3x4": old } };

    let session = advance(startSession(progress, T0), cfg, T0);
    expect(session.current?.itemId).toBe("3x4");
    session = submit(session, cfg, answer(true), T0 + 2000);

    const outcome = endSession(session, T0 + 3000);

    // It was asked, and it was the only thing asked — but it is not new.
    expect(outcome.asked).toBe(1);
    expect(outcome.introduced).toBe(0);
  });

  it("records no typing speed for multiplication — a two-digit product says nothing about typing", () => {
    const cfg = config();
    const session = play(startSession(emptyProgress(), T0), cfg, () => true, 5);
    const summary = endSession(session, T0 + 60_000).progress.sessions.at(-1);
    expect(summary?.correctChars).toBe(0);
    expect(summary?.typingMs).toBe(0);
  });

  it("counts typing when the subject tracks it, and only for correct answers", () => {
    const cfg = { ...config(), tracksTyping: true };
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);

    // Correct: 5 characters over 2 seconds.
    session = submit(
      session,
      cfg,
      { correct: true, answer: "rhythm", elapsedMs: 2000, keystrokes: [] },
      T0 + 2000,
    );
    session = advance(session, cfg, T0 + 2000);
    // Wrong: must not count, however much was typed.
    session = submit(
      session,
      cfg,
      { correct: false, answer: "wrongwrongwrong", elapsedMs: 9000, keystrokes: [] },
      T0 + 11_000,
    );

    expect(session.correctChars).toBe(6);
    expect(session.typingMs).toBe(2000);

    const summary = endSession(session, T0 + 20_000).progress.sessions.at(-1);
    expect(summary?.correctChars).toBe(6);
    expect(summary?.typingMs).toBe(2000);
  });

  it("leaves out items the subject says are not typing, even when right", () => {
    // Spelling's sentence words: the time includes reading the sentence.
    let asked = "";
    const cfg = {
      ...config(),
      tracksTyping: true,
      countsTowardTyping: (itemId: string): boolean => itemId !== asked,
    };
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    asked = session.current?.itemId ?? "";
    session = submit(
      session,
      cfg,
      { correct: true, answer: "their", elapsedMs: 4000, keystrokes: [] },
      T0 + 4000,
    );

    expect(session.correct).toBe(1);
    expect(session.correctChars).toBe(0);
    expect(session.typingMs).toBe(0);
  });

  it("turns characters and time into a rate a child can watch go up", () => {
    // 180 correct characters in 60 seconds is 180 a minute.
    expect(typingSpeed(180, 60_000)).toBeCloseTo(180);
    expect(typingSpeed(0, 60_000)).toBeNull();
    expect(typingSpeed(50, 0)).toBeNull();
  });
});

describe("a child who knows the easy tables and not the hard ones", () => {
  /**
   * The end-to-end check: play several sessions as a simulated child who gets
   * the small tables right and the large ones wrong, and see whether the system
   * ends up pointed at the right material.
   */
  it("learns where the child is weak and introduces from there", () => {
    const cfg = config(7);
    let progress = emptyProgress();
    const knowsUpTo = 6;

    for (let day = 0; day < 6; day += 1) {
      const now = T0 + day * DAY;
      let session = play(
        startSession(progress, now),
        cfg,
        (itemId) => {
          const [, b] = itemId.split("x").map(Number);
          return (b ?? 12) <= knowsUpTo;
        },
        300,
        now,
      );
      progress = endSession(session, now + 600_000).progress;
    }

    // The hard tables should now look harder than they did before any evidence
    // arrived, and easier tables should still rate above them.
    const model = multiplicationModel();
    const before = newProficiency();
    expect(predict(progress.proficiency, model, "11")).toBeLessThan(
      predict(before, model, "11"),
    );
    expect(predict(progress.proficiency, model, "3")).toBeGreaterThan(
      predict(progress.proficiency, model, "11"),
    );

    // And the facts actually being drilled — the ones stuck in the low boxes —
    // should be the ones from the tables the child does not know.
    const stuck = Object.values(progress.items)
      .filter((s) => s.box <= 2)
      .map((s) => Number(s.itemId.split("x")[1] ?? 0));
    expect(stuck.length).toBeGreaterThan(0);
    expect(stuck.every((table) => table > knowsUpTo)).toBe(true);
  });
});

describe("answer checking", () => {
  it("accepts the product, with or without stray spaces", () => {
    expect(isCorrect("7x8", "56")).toBe(true);
    expect(isCorrect("7x8", " 56 ")).toBe(true);
  });

  it("rejects a wrong number, a blank, and anything that is not one", () => {
    expect(isCorrect("7x8", "54")).toBe(false);
    expect(isCorrect("7x8", "")).toBe(false);
    expect(isCorrect("7x8", "   ")).toBe(false);
    expect(isCorrect("7x8", "5 6")).toBe(false);
    expect(isCorrect("7x8", "fifty-six")).toBe(false);
  });

  it("knows the products", () => {
    expect(correctAnswer("7x8")).toBe(56);
    expect(correctAnswer("12x12")).toBe(144);
    expect(correctAnswer("1x9")).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// Learning, not just being right — DESIGN.md, "Rewarding learning"
// ---------------------------------------------------------------------------

/** A deck of the given facts only, all in one band, so nothing else can be introduced. */
function smallDeck(ids: readonly string[]): Deck {
  return { itemIds: ids, bandOf: () => "1" };
}

function smallConfig(ids: readonly string[], extra: Partial<SessionConfig> = {}): SessionConfig {
  return { deck: smallDeck(ids), model: multiplicationModel(), rng: mulberry32(3), ...extra };
}

/** Missed in an earlier session and not recovered: due now, still being learned. */
function stuck(itemId: string, box: 1 | 2 = 1, seen = 1): ItemState {
  return { ...newItem(itemId, T0 - DAY), box, dueAt: T0 - DAY, timesSeen: seen, timesCorrect: 0 };
}

/** Known, and not due for a while. */
function known(itemId: string): ItemState {
  return { ...newItem(itemId, T0 - DAY), box: 5, dueAt: T0 + 10 * DAY, timesSeen: 1, timesCorrect: 1 };
}

function withItems(items: readonly ItemState[]): SubjectProgress {
  return { ...emptyProgress(), items: Object.fromEntries(items.map((s) => [s.itemId, s])) };
}

describe("learning, not just being right", () => {
  it("works on at most five stuck items at once, the furthest along and most practised first", () => {
    const items = [
      stuck("2x3", 1, 1),
      stuck("2x4", 1, 9),
      stuck("2x5", 2, 2),
      stuck("2x6", 1, 4),
      stuck("2x7", 1, 3),
      stuck("2x8", 2, 1),
      stuck("2x9", 1, 2),
      stuck("2x11", 1, 1),
    ];
    const session = startSession(withItems(items), T0);
    expect(session.queue).toHaveLength(LEARNING_SET);
    expect(new Set(session.queue)).toEqual(new Set(["2x5", "2x8", "2x4", "2x6", "2x7"]));
  });

  it("spaces stuck items out with known ones as breathers, and the breathers do not extend the session", () => {
    const ids = ["3x3", "3x4", "3x5", "4x4", "4x5", "4x6", "4x7", "4x8", "4x9"];
    const items = [stuck("3x3"), stuck("3x4"), stuck("3x5"), ...ids.slice(3).map(known)];
    const cfg = smallConfig(ids);
    let session = advance(startSession(withItems(items), T0), cfg, T0);
    const pattern: string[] = [];
    let i = 0;
    while (session.current !== null && i < 30) {
      pattern.push(session.current.filler ? "F" : "H");
      session = submit(session, cfg, answer(true), T0 + i * 1000);
      session = advance(session, cfg, T0 + i * 1000);
      i += 1;
    }
    expect(pattern.join("")).toBe("FFHFFHFFH");
  });

  it("leaves a breather alone when it is answered right", () => {
    const ids = ["3x3", "4x4"];
    const cfg = smallConfig(ids);
    let session = advance(startSession(withItems([stuck("3x3"), known("4x4")]), T0), cfg, T0);
    expect(session.current?.itemId).toBe("4x4");
    expect(session.current?.filler).toBe(true);
    expect(session.current?.mode).toBe("untimed");
    session = submit(session, cfg, answer(true), T0 + 1000);
    expect(session.progress.items["4x4"]).toEqual(known("4x4"));
    expect(session.progress.attempts.at(-1)?.filler).toBe(true);
  });

  it("treats a breather answered wrong as a real miss", () => {
    const ids = ["3x3", "4x4"];
    const cfg = smallConfig(ids);
    let session = advance(startSession(withItems([stuck("3x3"), known("4x4")]), T0), cfg, T0);
    session = submit(session, cfg, answer(false), T0 + 1000);
    expect(session.progress.items["4x4"]?.box).toBe(1);
    expect(session.queue).toContain("4x4");
  });

  it("marks a miss coming back as a repeat, and scores only first asks", () => {
    const cfg = smallConfig(["3x4"]);
    let session = advance(startSession(emptyProgress(), T0), cfg, T0);
    expect(session.current?.repeat).toBe(false);
    session = submit(session, cfg, answer(false), T0 + 1000);
    session = advance(session, cfg, T0 + 1000);
    expect(session.current?.itemId).toBe("3x4");
    expect(session.current?.repeat).toBe(true);
    session = submit(session, cfg, answer(true), T0 + 2000);

    expect(session.asked).toBe(2);
    expect(session.correct).toBe(1);
    expect(session.firstAsks).toBe(1);
    expect(session.firstAsksCorrect).toBe(0);
    // Right straight after being shown it is not learning.
    expect(session.lastLearned).toBeNull();
  });

  /** One session: ask whatever comes, answering with `responses` in turn, then close it. */
  function sessionAt(
    progress: SubjectProgress,
    cfg: SessionConfig,
    at: number,
    responses: readonly Response[],
  ): { session: Session; progress: SubjectProgress } {
    let session = advance(startSession(progress, at), cfg, at);
    for (const [i, r] of responses.entries()) {
      if (session.current === null) break;
      session = submit(session, cfg, r, at + (i + 1) * 1000);
      session = advance(session, cfg, at + (i + 1) * 1000);
    }
    return { session, progress: endSession(session, at + 60_000).progress };
  }

  it("counts an item learned when it is right first time in a later session, and says how many sessions it took", () => {
    const cfg = smallConfig(["3x4"]);
    const one = sessionAt(emptyProgress(), cfg, T0, [answer(false), answer(false), answer(true)]);
    // Missed twice in one session: that is one session of practice, not two.
    expect(one.progress.learning?.["3x4"]?.sessions).toBe(1);
    expect(one.session.learned).toEqual([]);

    const two = sessionAt(one.progress, cfg, T0 + 2 * DAY, [answer(false), answer(true)]);
    expect(two.progress.learning?.["3x4"]?.sessions).toBe(2);
    expect(two.session.learned).toEqual([]);

    const three = sessionAt(two.progress, cfg, T0 + 4 * DAY, [answer(true)]);
    expect(three.session.learned).toEqual([{ itemId: "3x4", after: 2 }]);
    const track = three.progress.learning?.["3x4"];
    expect(track?.learnedAt).toBeGreaterThan(T0 + 4 * DAY);
    expect(track?.learnedAfter).toBe(2);
    expect(track?.sessions).toBe(0);
  });

  it("counts a right answer too slow to be remembered as practice, not learning", () => {
    const cfg = smallConfig(["7x8"], { fluencyLimitMs: () => 3000 });
    const slow = answer(true, { elapsedMs: 9000 });
    const one = sessionAt(emptyProgress(), cfg, T0, [slow]);
    expect(one.progress.learning?.["7x8"]?.sessions).toBe(1);
    expect(one.progress.items["7x8"]?.box).toBe(1);

    const two = sessionAt(one.progress, cfg, T0 + DAY, [answer(true, { elapsedMs: 1500 })]);
    expect(two.session.learned).toEqual([{ itemId: "7x8", after: 1 }]);
  });

  it("keeps the first learning date when a forgotten item is learned again", () => {
    const cfg = smallConfig(["3x4"]);
    const one = sessionAt(emptyProgress(), cfg, T0, [answer(false), answer(true)]);
    const two = sessionAt(one.progress, cfg, T0 + 2 * DAY, [answer(true)]);
    const firstLearned = two.progress.learning?.["3x4"]?.learnedAt;
    expect(firstLearned).not.toBeNull();

    // Box 3 comes back in three days. Forgotten, then got back.
    const three = sessionAt(two.progress, cfg, T0 + 6 * DAY, [answer(false), answer(true)]);
    const four = sessionAt(three.progress, cfg, T0 + 8 * DAY, [answer(true)]);
    expect(four.session.learned).toEqual([{ itemId: "3x4", after: 1 }]);
    expect(four.progress.learning?.["3x4"]?.learnedAt).toBe(firstLearned);
    expect(four.progress.learning?.["3x4"]?.learnedAfter).toBe(1);
  });

  it("over the ceiling, brings in only items the child is very likely to know", () => {
    const cfg = config(7);
    const pile = multiplicationDeck()
      .itemIds.filter((id) => Number(id.split("x")[1]) >= 7)
      .slice(0, LOW_BOX_CEILING + 1)
      .map((id) => stuck(id));
    let session = advance(startSession(withItems(pile), T0), cfg, T0);
    let introducedSeen = 0;
    for (let i = 0; i < 40 && session.current !== null; i += 1) {
      const q = session.current;
      if (q.firstExposure) {
        introducedSeen += 1;
        expect(predict(session.progress.proficiency, cfg.model, q.band)).toBeGreaterThanOrEqual(
          EASY_FLOOR,
        );
      }
      session = submit(session, cfg, answer(true), T0 + i * 1000);
      session = advance(session, cfg, T0 + i * 1000);
    }
    expect(introducedSeen).toBeGreaterThan(0);
  });
});

describe("rebuilding learning from the archive", () => {
  it("recovers learned words and session counts from a real export", () => {
    const profiles = (example as unknown as Backup).profiles;
    const a = profiles.find((p) => p.profile.name === "Child A");
    const b = profiles.find((p) => p.profile.name === "Child B");
    const learnedIn = (p: SubjectProgress): number =>
      Object.values(backfillLearning(p).learning ?? {}).filter((t) => t.learnedAt !== null).length;

    // Child A's whole spelling history is inside the archive, so this is complete.
    expect(learnedIn(a!.subjects.spelling)).toBe(32);
    // "always": missed in seven sessions, then right first time on 10 December.
    expect(backfillLearning(b!.subjects.spelling).learning?.["always"]?.learnedAfter).toBe(7);
  });

  it("runs once: a subject that already has learning records is left alone", () => {
    const already: SubjectProgress = { ...emptyProgress(), learning: {} };
    expect(backfillLearning(already)).toBe(already);
  });

  it("does not count a miss against the clock as practice", () => {
    const progress: SubjectProgress = {
      ...emptyProgress(),
      learning: undefined,
      attempts: [
        { itemId: "3x4", band: "4", firstExposure: false, correct: false, mode: "timed", at: T0, elapsedMs: 2000, answer: "14", keystrokes: [] },
        { itemId: "3x4", band: "4", firstExposure: false, correct: true, mode: "timed", at: T0 + DAY, elapsedMs: 2000, answer: "12", keystrokes: [] },
      ],
    };
    expect(backfillLearning(progress).learning).toEqual({});
  });
});

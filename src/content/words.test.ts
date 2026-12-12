import { describe, expect, it } from "vitest";
import { mulberry32, newProficiency, predict } from "../core/index.js";
import { advance, endSession, startSession, submit } from "../game/index.js";
import { newRecord } from "../storage/index.js";
import SENTENCES from "./sentences.json";
import { ALTERNATE_SPELLINGS, SOUND_ALIKE_GROUPS } from "./sound-alikes.js";
import {
  BLANK,
  KINDERGARTEN_BAND,
  MAX_GRADE,
  askableWords,
  bandLabel,
  countsTowardTyping,
  isCorrectSpelling,
  sentenceFor,
  sentencesFor,
  soundAlikeTyped,
  soundAlikesOf,
  spellingDeck,
  spellingProficiencyModel,
  spellingWords,
  wordsInSet,
  wordsNeedingContext,
} from "./words.js";

describe("the word list", () => {
  it("has words", () => {
    expect(spellingWords().length).toBeGreaterThan(1000);
  });

  it("contains each word exactly once", () => {
    const words = spellingWords().map((w) => w.word);
    expect(new Set(words).size).toBe(words.length);
  });

  it("resolves a word in two grades to the higher one", () => {
    // "their" is a grade-2 reading sight word and a grade-4 spelling problem;
    // "contradict" appears at both grade 6 and grade 8.
    const byWord = new Map(spellingWords().map((w) => [w.word, w]));
    expect(byWord.get("their")?.band).toBe("4");
    expect(byWord.get("contradict")?.band).toBe("8");
    expect(byWord.get("children")?.band).toBe("4");
  });

  it("keeps set membership from every place a word appeared", () => {
    const their = spellingWords().find((w) => w.word === "their");
    expect(their?.sets).toContain("Homophones");
    expect(their?.sets).toContain("Dolch Second Grade");
  });

  it("stores words lowercase, so a missing capital is not marked wrong", () => {
    for (const w of spellingWords()) expect(w.word).toBe(w.word.toLowerCase());
    expect(spellingWords().some((w) => w.word === "christmas")).toBe(true);
  });

  it("puts kindergarten in band 0 and labels it K", () => {
    expect(spellingWords().some((w) => w.band === KINDERGARTEN_BAND)).toBe(true);
    expect(bandLabel(KINDERGARTEN_BAND)).toBe("K");
    expect(bandLabel("6")).toBe("Grade 6");
  });

  it("covers kindergarten through grade 8 and no further, for now", () => {
    const bands = [...new Set(spellingWords().map((w) => w.band))].sort(
      (a, b) => Number(a) - Number(b),
    );
    expect(bands).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("has most of its words where the children actually are", () => {
    // Grades 4-8 are the range that matters for a 6th and 8th grader; the K-3
    // Dolch words will fast-track out in a session or two.
    const upper = spellingWords().filter((w) => Number(w.band) >= 4).length;
    expect(upper).toBeGreaterThan(700);
  });
});

describe("the deck", () => {
  it("offers every askable word and knows each one's band", () => {
    const deck = spellingDeck();
    const words = askableWords();
    expect(deck.itemIds).toHaveLength(words.length);
    for (const w of words.slice(0, 50)) expect(deck.bandOf(w.word)).toBe(w.band);
  });

  it("asks the sound-alikes now that every one has a sentence", () => {
    const askable = new Set(spellingDeck().itemIds);
    for (const w of ["their", "there", "principal", "to", "too", "two", "for", "four"]) {
      expect(askable.has(w)).toBe(true);
    }
  });

  it("asks every word in the list", () => {
    // The hold on sound-alikes without a sentence is a safety net, not a
    // filter: if this fails, a group was added without writing its sentences.
    expect(spellingDeck().itemIds).toHaveLength(spellingWords().length);
  });

  it("refuses an item it does not have, rather than guessing a band", () => {
    expect(() => spellingDeck().bandOf("nonesuchword")).toThrow(/Not a spelling word/);
  });

  it("only offers items the proficiency model has bands for", () => {
    const model = spellingProficiencyModel();
    const known = new Set(model.bands);
    for (const w of spellingWords()) expect(known.has(w.band)).toBe(true);
  });

  it("keeps empty upper bands, so the chart does not change shape when the list grows", () => {
    const model = spellingProficiencyModel();
    expect(model.bands).toContain(String(MAX_GRADE));
    // An empty band still predicts, it simply has nothing to introduce from.
    expect(predict(newProficiency(), model, String(MAX_GRADE))).toBeGreaterThan(0);
  });
});

describe("running a session on it", () => {
  /**
   * The point of the import: the same engine that runs multiplication runs
   * spelling, with nothing changed but the deck.
   */
  it("plays through as a child who spells the easy grades and misses the hard ones", () => {
    const cfg = {
      deck: spellingDeck(),
      model: spellingProficiencyModel(),
      rng: mulberry32(5),
    };
    const T0 = Date.parse("2026-09-01T12:00:00Z");
    let session = advance(startSession(newRecord("Sam", T0).subjects.spelling, T0), cfg, T0);

    let asked = 0;
    while (session.current !== null && asked < 150) {
      const band = Number(session.current.band);
      const correct = band <= 4;
      session = submit(
        session,
        cfg,
        { correct, answer: "x", elapsedMs: 3000, keystrokes: [] },
        T0 + asked * 1000,
      );
      session = advance(session, cfg, T0 + asked * 1000);
      asked += 1;
    }

    expect(asked).toBeGreaterThan(20);
    const outcome = endSession(session, T0 + 600_000);

    // Every word the child met is a real word from the deck.
    const deckWords = new Set(spellingDeck().itemIds);
    for (const itemId of Object.keys(outcome.progress.items)) {
      expect(deckWords.has(itemId)).toBe(true);
    }
    // What is stuck in the low boxes should be the harder grades.
    const stuck = Object.values(outcome.progress.items).filter((s) => s.box <= 2);
    expect(stuck.length).toBeGreaterThan(0);
    for (const s of stuck) expect(Number(spellingDeck().bandOf(s.itemId))).toBeGreaterThan(4);
  });
});

describe("sets", () => {
  it("exposes the homophones", () => {
    const homophones = wordsInSet("Homophones").map((w) => w.word);
    for (const w of ["their", "there", "they're", "to", "too", "two"]) {
      expect(homophones).toContain(w);
    }
  });

  it("gathers everything a spoken prompt cannot distinguish, across both sets", () => {
    // The pairs are split between two sets at different grades: their/there is
    // "Homophones" at grade 4, principal/principle is "Commonly confused" at 7.
    // Both are the same problem, so the cloze feature needs the union.
    const needsContext = wordsNeedingContext().map((w) => w.word);
    for (const w of ["their", "there", "principal", "principle", "stationary", "stationery"]) {
      expect(needsContext).toContain(w);
    }
  });

  it("catches sound-alikes wherever they sit in the list, not just in the homophone sets", () => {
    // These were being asked bare: for/four and ate/eight are Dolch sight words
    // in different sets, colonel is "frequently misspelled", discrete is
    // academic vocabulary. Which set a word came from says nothing about how it
    // sounds.
    const needsContext = new Set(wordsNeedingContext().map((w) => w.word));
    for (const w of ["for", "four", "ate", "eight", "by", "buy", "i", "eye", "colonel", "discrete"]) {
      expect(needsContext.has(w)).toBe(true);
    }
  });

  it("still asks among/between with a sentence, though they sound nothing alike", () => {
    // Confused in meaning, not sound — but the set exists to practise exactly
    // that, and a sentence is how.
    expect(soundAlikesOf("among")).toEqual([]);
    expect(new Set(wordsNeedingContext().map((w) => w.word)).has("among")).toBe(true);
  });

  it("does not flag ordinary words as needing context", () => {
    const needsContext = new Set(wordsNeedingContext().map((w) => w.word));
    expect(needsContext.has("accommodate")).toBe(false);
    expect(needsContext.has("photosynthesis")).toBe(false);
  });
});

describe("sound-alikes", () => {
  it("pairs a word with everything it could be mistaken for", () => {
    expect(soundAlikesOf("for")).toEqual(expect.arrayContaining(["four", "fore"]));
    expect(soundAlikesOf("their")).toEqual(expect.arrayContaining(["there", "they're"]));
  });

  it("does not chain one sound-alike into another", () => {
    // "read" can be said "reed" or "red", but "red" sounds nothing like "reed".
    expect(soundAlikesOf("read")).toEqual(expect.arrayContaining(["red", "reed"]));
    expect(soundAlikesOf("red")).toContain("read");
    expect(soundAlikesOf("red")).not.toContain("reed");
  });

  it("only lists groups that touch the word list, lowercase, with no repeats", () => {
    const listed = new Set(spellingWords().map((w) => w.word));
    for (const group of SOUND_ALIKE_GROUPS) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      expect(new Set(group).size).toBe(group.length);
      for (const member of group) expect(member).toBe(member.toLowerCase());
      expect(group.some((member) => listed.has(member))).toBe(true);
    }
  });
});

describe("sentences", () => {
  const listed = new Set(spellingWords().map((w) => w.word));

  /** Words as a reader would see them: lowercase, quotes and punctuation off. */
  function wordsOf(sentence: string): string[] {
    return (sentence.toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) ?? [])
      .map((w) => w.replace(/^'+|'+$/g, ""))
      .filter((w) => w !== "");
  }

  it("gives every word that needs one at least two", () => {
    for (const w of wordsNeedingContext()) {
      expect(sentencesFor(w.word).length, w.word).toBeGreaterThanOrEqual(2);
    }
  });

  it("only has sentences for words that are in the list", () => {
    for (const w of Object.keys(SENTENCES)) expect(listed.has(w), w).toBe(true);
  });

  it("has exactly one gap in every sentence", () => {
    for (const [word, sentences] of Object.entries(SENTENCES)) {
      for (const s of sentences) expect(s.split(BLANK).length - 1, `${word}: ${s}`).toBe(1);
    }
  });

  it("never gives the answer away, or muddles it with a sound-alike", () => {
    // A sentence for "for" that contains "four" elsewhere would either give the
    // game away or set a trap; neither is the point.
    for (const [word, sentences] of Object.entries(SENTENCES)) {
      const banned = [word, ...soundAlikesOf(word)];
      for (const s of sentences) {
        const words = wordsOf(s.replace(BLANK, " "));
        const lower = s.toLowerCase();
        for (const b of banned) {
          const found = b.includes(" ") ? lower.includes(b) : words.includes(b);
          expect(found, `"${s}" contains "${b}"`).toBe(false);
        }
      }
    }
  });

  it("does not spell the answer inside a longer word", () => {
    // "sunscreen" in a sentence for "sun" hands over the spelling. Only for
    // words of three letters or more — "in" turns up inside half the language.
    for (const [word, sentences] of Object.entries(SENTENCES)) {
      if (word.length < 3) continue;
      for (const s of sentences) {
        for (const w of wordsOf(s.replace(BLANK, " "))) {
          expect(w.includes(word), `"${s}" spells "${word}" inside "${w}"`).toBe(false);
        }
      }
    }
  });

  it("keeps sentences short and finished", () => {
    for (const sentences of Object.values(SENTENCES)) {
      for (const s of sentences) {
        expect(s.length, s).toBeLessThanOrEqual(90);
        expect(s, s).toMatch(/[.!?]$/);
        expect(s, s).not.toMatch(/ {2}/);
      }
    }
  });

  it("picks a sentence from the question's own roll, and the same one every time", () => {
    const [first, second] = sentencesFor("their");
    expect(sentenceFor("their", 0)).toBe(first);
    expect(sentenceFor("their", 0.99)).toBe(second);
    expect(sentenceFor("their", 0.4)).toBe(sentenceFor("their", 0.4));
    expect(sentenceFor("accommodate", 0.4)).toBeNull();
  });
});

describe("marking an answer", () => {
  it("forgives case, surrounding space and doubled spaces", () => {
    expect(isCorrectSpelling("christmas", "  Christmas ")).toBe(true);
    expect(isCorrectSpelling("santa claus", "Santa  Claus")).toBe(true);
    expect(isCorrectSpelling("i", "I")).toBe(true);
  });

  it("accepts a curly apostrophe, but not a missing one", () => {
    expect(isCorrectSpelling("they're", "they’re")).toBe(true);
    expect(isCorrectSpelling("they're", "theyre")).toBe(false);
  });

  it("accepts a second standard American spelling", () => {
    expect(isCorrectSpelling("judgment", "judgement")).toBe(true);
    expect(isCorrectSpelling("dialogue", "dialog")).toBe(true);
    expect(isCorrectSpelling("good-bye", "goodbye")).toBe(true);
  });

  it("only offers alternates for words in the list", () => {
    for (const w of Object.keys(ALTERNATE_SPELLINGS)) expect(listed().has(w), w).toBe(true);
  });

  it("marks a sound-alike wrong, and says which one it was", () => {
    expect(isCorrectSpelling("for", "four")).toBe(false);
    expect(soundAlikeTyped("for", "Four")).toBe("four");
    expect(soundAlikeTyped("already", "all ready")).toBe("all ready");
    expect(soundAlikeTyped("for", "fro")).toBeNull();
    expect(soundAlikeTyped("for", "for")).toBeNull();
  });

  it("keeps sentence words out of the typing figure, and nothing else", () => {
    expect(countsTowardTyping("for")).toBe(false);
    expect(countsTowardTyping("among")).toBe(false);
    expect(countsTowardTyping("accommodate")).toBe(true);
  });

  function listed(): Set<string> {
    return new Set(spellingWords().map((w) => w.word));
  }
});

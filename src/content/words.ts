/**
 * The spelling word list, turned into something the session engine can run.
 *
 * `word-lists.json` is kept **verbatim** as it arrived, and every change to it
 * happens here in code with tests beside it. That is deliberate: the audit of
 * this list (DESIGN.md, "Spelling word lists") could not establish where its
 * grade-4-8 words came from, so the one thing worth guaranteeing is that the
 * input stays auditable and the transformation stays inspectable. Editing the
 * JSON by hand would destroy both.
 *
 * The list is bundled rather than fetched. At ~18KB that is simpler than a
 * network path that has to work offline, and it means there is no loading state
 * to design around. Audio is the thing that must never be bundled; a word list
 * is not.
 */

import { spellingModel } from "../core/index.js";
import type { BandId, ProficiencyModel } from "../core/index.js";
import type { Deck } from "../game/index.js";
import raw from "./word-lists.json";
import sentenceData from "./sentences.json";
import { ALTERNATE_SPELLINGS, SOUND_ALIKE_GROUPS } from "./sound-alikes.js";

/**
 * Kindergarten is band "0".
 *
 * Bands stay numeric so the estimator's difficulty formula and the chart's
 * ordering both keep working unchanged — `spellingModel` already takes a
 * starting grade, so this needs no special case in the core. Rendering "0" as
 * "K" is the display layer's job, and belongs there rather than here.
 */
export const KINDERGARTEN_BAND: BandId = "0";

export const MIN_GRADE = 0;

/**
 * The chart runs to grade 12 even though the list stops at 8.
 *
 * Bands with no unseen words left get zero introduction weight automatically, so
 * the empty upper bands cost nothing — and leaving them in place means the chart
 * does not silently change shape when the corpus is extended upward, which is
 * open question 11 and the first thing that will be wanted.
 */
export const MAX_GRADE = 12;

/** A word, the band it counts toward, and the sets it came from. */
export interface SpellingWord {
  readonly word: string;
  readonly band: BandId;
  /**
   * Set names, e.g. "Homophones". Carried because every word in the homophone
   * and commonly-confused sets is asked with a sentence — see `needsContext`.
   */
  readonly sets: readonly string[];
}

interface RawSet {
  readonly name: string;
  readonly words: readonly string[];
}

interface RawGrade {
  readonly grade: string;
  readonly sets: readonly RawSet[];
}

function bandFor(grade: string): BandId {
  return grade.toUpperCase() === "K" ? KINDERGARTEN_BAND : grade;
}

/**
 * Words are matched case-insensitively, so they are stored lowercase — except
 * that this also collapses proper nouns like "Christmas". That is the right
 * trade for a spelling game aimed at children: marking a word wrong for a
 * missing capital would teach nothing about spelling.
 */
function normalise(word: string): string {
  return word.trim().toLowerCase();
}

/**
 * Build the word list, resolving words that appear in more than one grade.
 *
 * **The higher grade wins.** 32 words appear twice in the source, and a word in
 * two bands has no valid reading: the scheduler keys an item by its word, and
 * the estimator takes exactly one band per first exposure. Taking the later
 * placement is not arbitrary — it is there because someone judged the word hard
 * enough to warrant it, and that judgement is spelling-specific. `their` is a
 * grade-2 *reading* sight word and a grade-4 *spelling* problem; `children`,
 * `feet`, `men` and `sheep` are all easy to read and hard to spell. Taking the
 * lower placement would systematically mark the tricky ones easy.
 *
 * Set membership is unioned across every appearance, since that is metadata
 * rather than a competing claim.
 */
function build(): SpellingWord[] {
  const byWord = new Map<string, { band: BandId; sets: Set<string> }>();

  for (const grade of raw.grades as readonly RawGrade[]) {
    const band = bandFor(grade.grade);
    for (const set of grade.sets) {
      for (const rawWord of set.words) {
        const word = normalise(rawWord);
        if (word === "") continue;
        const existing = byWord.get(word);
        if (existing === undefined) {
          byWord.set(word, { band, sets: new Set([set.name]) });
          continue;
        }
        existing.sets.add(set.name);
        if (Number(band) > Number(existing.band)) existing.band = band;
      }
    }
  }

  return [...byWord]
    .map(([word, { band, sets }]) => ({ word, band, sets: [...sets].sort() }))
    .sort((a, b) => Number(a.band) - Number(b.band) || a.word.localeCompare(b.word));
}

let cached: SpellingWord[] | null = null;

/** Every word, deduplicated, in band then alphabetical order. */
export function spellingWords(): readonly SpellingWord[] {
  cached ??= build();
  return cached;
}

/** Words belonging to a named set. */
export function wordsInSet(name: string): SpellingWord[] {
  return spellingWords().filter((w) => w.sets.includes(name));
}

// ---------------------------------------------------------------------------
// Words that need a sentence
// ---------------------------------------------------------------------------

/**
 * The sets that need a sentence whatever their words sound like.
 *
 * "Homophones" is grade 4, "Commonly confused" is grade 7. Most of their words
 * are also in a sound-alike group, but "Commonly confused" also holds pairs that
 * are confused in *meaning* rather than sound — `among`/`between`, `lay`/`lie`
 * — and a sentence is the whole point of practising those.
 */
const CONTEXT_REQUIRED_SETS: readonly string[] = ["Homophones", "Commonly confused"];

/** The gap in a sentence where the word goes. */
export const BLANK = "___";

/** Hand-written, two per word. See DESIGN.md, "Cloze sentences". */
const SENTENCES: Readonly<Record<string, readonly string[]>> = sentenceData;

let partnerMap: Map<string, ReadonlySet<string>> | null = null;

/**
 * Every spelling a word could be mistaken for, by sound.
 *
 * The union of every group it appears in, without the word itself. Groups are
 * not transitive — `read` sounds like `red` and like `reed`, but `red` does not
 * sound like `reed` — so this is computed per word rather than by merging
 * groups.
 */
export function soundAlikesOf(word: string): readonly string[] {
  if (partnerMap === null) {
    const map = new Map<string, Set<string>>();
    for (const group of SOUND_ALIKE_GROUPS) {
      for (const member of group) {
        const partners = map.get(member) ?? new Set<string>();
        for (const other of group) if (other !== member) partners.add(other);
        map.set(member, partners);
      }
    }
    partnerMap = map;
  }
  return [...(partnerMap.get(word) ?? [])];
}

/**
 * Whether a word cannot be asked by sound alone.
 *
 * True for a word with any sound-alike, and for every word in the homophone and
 * commonly-confused sets. Driven off pronunciation rather than set membership,
 * because the set a word came from says nothing about how it sounds — `for` and
 * `four` are kindergarten sight words in two different sets.
 */
export function needsContext(word: SpellingWord): boolean {
  return (
    soundAlikesOf(word.word).length > 0 ||
    word.sets.some((s) => CONTEXT_REQUIRED_SETS.includes(s))
  );
}

/** Every word in the list that is only asked with a sentence. */
export function wordsNeedingContext(): SpellingWord[] {
  return spellingWords().filter(needsContext);
}

/** The sentences for a word, each with one `BLANK` where the word goes. */
export function sentencesFor(word: string): readonly string[] {
  return SENTENCES[word] ?? [];
}

/**
 * The sentence to show with a word, or null when it is asked by sound alone.
 *
 * `roll` is the question's own random number, drawn once when the question was
 * made, so the sentence stays put for the life of the question: the feedback
 * screen shows the very sentence the child answered.
 */
export function sentenceFor(word: string, roll: number): string | null {
  const options = sentencesFor(word);
  if (options.length === 0) return null;
  const index = Math.min(options.length - 1, Math.floor(roll * options.length));
  return options[index] ?? null;
}

/**
 * The words the game may ask.
 *
 * A word that needs a sentence is **held back unless it has one.** A spoken
 * `their` is also a spoken `there`, so asking it bare marks a child wrong for
 * spelling a different word perfectly, which teaches nothing and which they
 * would be right to resent. Every such word has sentences today, and a test
 * insists on it, so this holds nothing back. It is here so that a sound-alike
 * group added later without sentences quietly drops out of the deck instead of
 * being asked unanswerably.
 */
export function askableWords(): SpellingWord[] {
  return spellingWords().filter((w) => !needsContext(w) || sentencesFor(w.word).length > 0);
}

/**
 * Whether an answer should feed the typing-speed measure.
 *
 * Not for a word shown with a sentence: the child reads the sentence before
 * typing, and that reading time would land in the typing figure. These are
 * mostly short words, where a second of reading would swamp the typing itself.
 */
export function countsTowardTyping(word: string): boolean {
  const entry = spellingWords().find((w) => w.word === word);
  return entry === undefined || !needsContext(entry);
}

// ---------------------------------------------------------------------------
// Marking an answer
// ---------------------------------------------------------------------------

/**
 * What was typed, with the differences that are not spelling removed.
 *
 * Case and surrounding space are forgiven, runs of spaces collapse to one (for
 * `santa claus`), and curly apostrophes become straight ones. Some keyboards and
 * phones type `they’re` with a curly apostrophe, and marking that wrong would
 * teach nothing about spelling. Everything else counts.
 */
export function normaliseAnswer(typed: string): string {
  return typed.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ");
}

/** Every spelling of a word that is marked right. */
export function acceptedSpellings(word: string): readonly string[] {
  return [word, ...(ALTERNATE_SPELLINGS[word] ?? [])];
}

export function isCorrectSpelling(word: string, typed: string): boolean {
  return acceptedSpellings(word).includes(normaliseAnswer(typed));
}

/**
 * The sound-alike the child wrote instead, or null if they did not.
 *
 * Writing `four` for `for` is still wrong — choosing the spelling is the whole
 * skill — but it is a different mistake from misspelling the word, and the
 * screen says so.
 */
export function soundAlikeTyped(word: string, typed: string): string | null {
  const answer = normaliseAnswer(typed);
  return soundAlikesOf(word).includes(answer) ? answer : null;
}

export function spellingDeck(): Deck {
  const words = askableWords();
  const bands = new Map(words.map((w) => [w.word, w.band]));
  return {
    itemIds: words.map((w) => w.word),
    bandOf(itemId: string): BandId {
      const band = bands.get(itemId);
      if (band === undefined) throw new Error(`Not a spelling word: ${itemId}`);
      return band;
    },
  };
}

export function spellingProficiencyModel(): ProficiencyModel {
  return spellingModel(MIN_GRADE, MAX_GRADE);
}

/** How a band is labelled on screen. Grade 0 is kindergarten. */
export function bandLabel(band: BandId): string {
  return band === KINDERGARTEN_BAND ? "K" : `Grade ${band}`;
}

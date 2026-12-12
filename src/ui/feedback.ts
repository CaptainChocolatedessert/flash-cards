/**
 * What the feedback card says, shared by both games. See DESIGN.md,
 * "Rewarding learning, not just being right".
 *
 * Three moments get words, because they are the three the game can tell apart
 * and that matter to learning:
 *
 * - **A miss.** The answer is shown and the child copies it into a box before
 *   moving on. Not a penalty — it is the learning step, and it takes away the
 *   shortcut of pressing Enter past an answer without looking at it.
 * - **Right, but only just shown it.** A miss coming back in the same session.
 *   Fine, and said plainly: next time is the test that counts.
 * - **Learned.** Missed in an earlier session, right first time now. This is the
 *   one the praise is for.
 *
 * The messages rotate so they stay worth reading, and never repeat twice
 * running. The tone is dry rather than cute, for the same reason the emoji are
 * absurd rather than congratulatory: these are eleven- and thirteen-year-olds,
 * and a hedgehog is still faintly funny at the hundredth question where "great
 * job, superstar" is insufferable by the tenth.
 */

import type { Rng } from "../core/index.js";
import { alignSpelling, differs } from "./align.js";
import { SETTLE_MS } from "./continue.js";

const COPY: readonly string[] = [
  "Copy it in. Your fingers are taking notes.",
  "Type it while you can see it. No peeking later.",
  "Take a good look, then type it. It's coming back in a few questions.",
  "One quick copy. Your brain is filing it under 'important'.",
  "Copy it over. Future you says thanks.",
  "Give it a good stare, then type it. Staring is allowed.",
  "Type it in. This is the part where it sticks.",
  "Copy it in. Muscles remember things too, even finger muscles.",
];

const JUST_SHOWN: readonly string[] = [
  "Got it. Next time's the real test.",
  "Nice. Let's see if it's still in there next time.",
  "Your brain has it for now. Will it stay? Find out next time.",
  "That's the one. It'll be back next time to check it stuck.",
  "Yep. Now don't let it leak out.",
  "Right. Next session will tell if it stuck.",
];

/** Learned, after one session of practice or an unknown number. */
const LEARNED: readonly string[] = [
  "Last time it got away. This time you caught it.",
  "That one's yours now.",
  "Remember when this one was hard? Neither do we.",
  "Brain: 1. Forgetting: 0.",
  "It stuck. Good brain.",
  "Look who learned something.",
];

/** Learned after `{n}` sessions, n of two or more. Persistence is the thing being praised. */
const LEARNED_AFTER: readonly string[] = [
  "That took {n} sessions to stick. It stuck.",
  "{n} sessions of practice, and now it's yours.",
  "It took {n} sessions. Worth every one.",
  "{n} sessions in the making. Nailed it.",
  "You kept at this one for {n} sessions. It paid off.",
];

/**
 * Spelling only: in spelling, practice means a miss. In times tables a session
 * of practice can also be a right answer that was too slow, and "missed" would
 * not be true.
 */
const LEARNED_AFTER_MISSES: readonly string[] = ["You missed this one in {n} sessions. Not anymore."];

export type MessageKind = "copy" | "justShown" | "learned";

/** Picks messages, never the same one twice running for the same moment. One per screen. */
export class MessagePicker {
  readonly #rng: Rng;
  readonly #last = new Map<string, string>();
  readonly #misses: boolean;

  /** `missesOnly`: practice in this game always means a miss — true for spelling. */
  constructor(rng: Rng, missesOnly: boolean) {
    this.#rng = rng;
    this.#misses = missesOnly;
  }

  copy(): string {
    return this.#pick("copy", COPY);
  }

  justShown(): string {
    return this.#pick("justShown", JUST_SHOWN);
  }

  /** `after` is how many sessions it took, when known. */
  learned(after: number | null): string {
    if (after === null || after < 2) return this.#pick("learned", LEARNED);
    const set = this.#misses ? [...LEARNED_AFTER, ...LEARNED_AFTER_MISSES] : LEARNED_AFTER;
    return this.#pick("learnedAfter", set).replaceAll("{n}", String(after));
  }

  #pick(kind: string, set: readonly string[]): string {
    const last = this.#last.get(kind);
    const options = set.length > 1 ? set.filter((m) => m !== last) : set;
    const choice = options[Math.floor(this.#rng() * options.length)] ?? set[0] ?? "";
    this.#last.set(kind, choice);
    return choice;
  }
}

// ---------------------------------------------------------------------------
// The copy step
// ---------------------------------------------------------------------------

export interface CopyStepOptions {
  /** The rotating line above the box. */
  readonly message: string;
  /** Whether what was typed is a faithful copy. */
  readonly accepts: (typed: string) => boolean;
  /** `numeric` for times tables, so a phone shows the number pad. */
  readonly inputMode: "numeric" | "text";
  /** Matches the answer box's own styling. */
  readonly inputClass: string;
  readonly onDone: () => void;
}

/**
 * After a miss: the answer is on screen, and the child types it once before
 * moving on. Only the answer — the product, or the word — never the whole
 * problem: a few keystrokes is a learning step, a sentence would be a chore.
 *
 * The box replaces the Next button, and Enter in it is how the card is left.
 * An empty Enter does nothing, which also swallows the keystroke that submitted
 * the answer as it arrives a moment after this box has taken focus; so does the
 * settle delay every newly drawn card already has.
 */
export function copyStep(options: CopyStepOptions): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "copy-step";

  const prompt = document.createElement("p");
  prompt.className = "copy-prompt";
  prompt.textContent = options.message;

  const form = document.createElement("form");
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = options.inputMode;
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.className = options.inputClass;
  input.setAttribute("aria-label", "Copy the answer");

  const go = document.createElement("button");
  go.type = "submit";
  go.textContent = "Next";

  const hint = document.createElement("p");
  hint.className = "copy-hint";
  hint.setAttribute("aria-live", "polite");

  const shownAt = Date.now();
  let done = false;
  const tryIt = (): void => {
    if (done || Date.now() - shownAt < SETTLE_MS) return;
    const typed = input.value;
    if (typed.trim() === "") return;
    if (options.accepts(typed)) {
      done = true;
      options.onDone();
      return;
    }
    hint.textContent = "Not quite. Copy it exactly, it's right there.";
    input.select();
  };

  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    tryIt();
  });
  input.addEventListener("input", () => {
    hint.textContent = "";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    tryIt();
  });

  form.append(input, go);
  wrap.append(prompt, form, hint);
  setTimeout(() => input.focus(), 0);
  return wrap;
}

// ---------------------------------------------------------------------------
// The spelling comparison
// ---------------------------------------------------------------------------

/**
 * What was typed above the word, letters lined up, the difference marked.
 *
 * One above the other rather than side by side, so the eye goes straight down a
 * column to the letter that is wrong. In the word, the letters the child needs
 * are highlighted; in what they typed, the wrong or extra ones are struck
 * through, and a missing letter leaves a marked gap.
 */
export function spellingComparison(typed: string, word: string): HTMLElement {
  const columns = alignSpelling(typed, word);
  const grid = document.createElement("div");
  grid.className = "spell-compare";

  const row = (label: string, side: "typed" | "word"): void => {
    const name = document.createElement("span");
    name.className = "spell-label";
    name.textContent = label;
    const letters = document.createElement("span");
    letters.className = `spell-letters spell-${side}`;
    for (const column of columns) {
      const cell = document.createElement("span");
      const ch = column[side];
      cell.className = "spell-cell";
      if (ch === null) cell.classList.add("spell-gap");
      else cell.textContent = ch === " " ? " " : ch;
      if (differs(column) && ch !== null) {
        cell.classList.add(side === "typed" ? "spell-wrong" : "spell-fix");
      }
      letters.append(cell);
    }
    grid.append(name, letters);
  };

  row("you wrote", "typed");
  row("the word", "word");
  return grid;
}

/**
 * Multiplication, as a subject the session engine can run.
 *
 * Everything specific to the game is here: which items exist, how a fact is
 * shown, and what counts as a right answer. The engine itself knows none of it.
 */

import {
  allFacts,
  bandForFact,
  fluencyLimitMs,
  multiplicationModel,
  parseFactId,
  present,
  product,
} from "../core/index.js";
import type { Fact, ProficiencyModel } from "../core/index.js";
import type { Deck } from "./session.js";

/**
 * The whole table, eligible from the first session. There is no ladder to climb
 * and no unlocking: 78 distinct facts is not enough material to ration, so the
 * volume governor in the engine is the only thing holding introductions back.
 */
export function multiplicationDeck(): Deck {
  const facts = allFacts();
  const bands = new Map(facts.map((f) => [f.id, bandForFact(f)]));
  return {
    itemIds: facts.map((f) => f.id),
    bandOf(itemId: string): string {
      const band = bands.get(itemId);
      if (band === undefined) throw new Error(`Not a multiplication fact: ${itemId}`);
      return band;
    },
  };
}

export function multiplicationProficiencyModel(): ProficiencyModel {
  return multiplicationModel();
}

/** `7 × 8`, in one order or the other. The scheduler never sees the difference. */
export function factPrompt(itemId: string, roll: number): string {
  const fact = parseFactId(itemId);
  const shown = present(fact, roll >= 0.5);
  return `${shown.left} × ${shown.right}`;
}

export function factOf(itemId: string): Fact {
  return parseFactId(itemId);
}

export function correctAnswer(itemId: string): number {
  return product(parseFactId(itemId));
}

/**
 * Whether what was typed is the right product.
 *
 * Strict about what it accepts: surrounding space is forgiven because a stray
 * space is a slip rather than a wrong answer, and everything else is not. "56 "
 * is right; "5 6", "fifty-six" and an empty box are all wrong, which is the
 * honest reading — an unanswered question is not a correct one.
 */
export function isCorrect(itemId: string, typed: string): boolean {
  const trimmed = typed.trim();
  if (!/^\d+$/.test(trimmed)) return false;
  return Number(trimmed) === correctAnswer(itemId);
}

/**
 * How long an answer to this fact may take and still move it up a box.
 *
 * This is the shape `SessionConfig.fluencyLimitMs` wants, and multiplication is
 * the only subject that supplies one. The point of the game is memorisation:
 * a product arrived at by counting is a product not yet known, however right it
 * is. See DESIGN.md, "Multiplication promotes on speed as well as correctness".
 */
export function multiplicationFluencyLimitMs(itemId: string): number {
  return fluencyLimitMs(parseFactId(itemId));
}

/** Another fact whose answer the child gave instead, as `left × right`. */
export interface MixUp {
  readonly left: number;
  readonly right: number;
}

/**
 * When a wrong answer is the answer to a different fact in the same table, that
 * fact — so the screen can say "48 is 6 × 8".
 *
 * This is the commonest kind of wrong answer in real play: in one child's
 * record, half of all misses were another fact's product from the same table
 * (6 × 7 answered 54, which is 6 × 9). Two facts tangled together are not
 * untangled by drilling them more; naming which one the answer belongs to is.
 *
 * Only facts sharing a factor with the one asked, since that is the confusion;
 * 32 for 6 × 7 is 4 × 8, but saying so would explain nothing. When more than
 * one shares a factor (72 for 6 × 9 is both 6 × 12 and 8 × 9), the one whose
 * other number is nearest the asked fact's is named — the likelier slip.
 */
export function mixUpFor(itemId: string, typed: string): MixUp | null {
  const trimmed = typed.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const given = Number(trimmed);
  const { a, b } = parseFactId(itemId);
  if (given === a * b) return null;

  let best: { fact: MixUp; distance: number } | null = null;
  for (const [shared, other] of [
    [a, b],
    [b, a],
  ] as const) {
    if (shared === 0 || given % shared !== 0) continue;
    const k = given / shared;
    if (k < 1 || k > 12) continue;
    const distance = Math.abs(k - other);
    if (best === null || distance < best.distance) {
      best = { fact: { left: Math.min(shared, k), right: Math.max(shared, k) }, distance };
    }
  }
  return best?.fact ?? null;
}

/**
 * Whether this answer was quick enough to count as remembered.
 *
 * The screen needs the same verdict the scheduler reached, so it can say so
 * rather than leaving a fact mysteriously stuck. One definition, read twice.
 */
export function answeredFromMemory(itemId: string, elapsedMs: number): boolean {
  return elapsedMs <= multiplicationFluencyLimitMs(itemId);
}

/**
 * The numbers behind the end-of-session progress views. Pure; the drawing is in
 * `src/ui/progress.ts`. See DESIGN.md, "Progress the child can see".
 */

import type { ItemState } from "../core/index.js";
import type { LearningTrack, SessionSummary } from "../storage/index.js";

/**
 * Where one times-tables fact stands, for its square on the grid.
 *
 * - **known**: box 5 and up — right on first sight, or right and quick on
 *   spaced reviews a week apart.
 * - **getting there**: boxes 3 and 4 — right on at least one later day.
 * - **practising**: boxes 1 and 2 — still being learned.
 * - **not met**: never asked.
 */
export type FactStanding = "known" | "getting" | "practising" | "unmet";

export function factStanding(state: ItemState | undefined): FactStanding {
  if (state === undefined || state.timesSeen === 0) return "unmet";
  if (state.box >= 5) return "known";
  if (state.box >= 3) return "getting";
  return "practising";
}

/** A calendar day in local time, as `YYYY-MM-DD`. The child's day, not UTC's. */
export function localDay(at: number): string {
  const d = new Date(at);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** One bar of the words-learned chart. */
export interface LearnedDay {
  readonly day: string;
  /** Words learned up to the end of this day, per group (grade bands, easiest first). */
  readonly counts: readonly number[];
}

/**
 * Words learned so far, as of the end of each day played, split into groups.
 *
 * **Counts learning, not knowing.** A word counts once it has stuck after being
 * missed — not words known on first sight, which mostly measure which words the
 * game happened to offer. Each word counts once, on the day it first stuck, so
 * the bars only ever go up.
 *
 * Days come from the session history, so a day played with nothing learned
 * still gets a bar. Leading days before anything was learned are dropped, and
 * only the last `maxDays` are kept.
 */
export function learnedHistory(
  learning: Readonly<Record<string, LearningTrack>> | undefined,
  sessions: readonly SessionSummary[],
  groupOf: (itemId: string) => number,
  groups: number,
  maxDays = 10,
): LearnedDay[] {
  const learned = Object.entries(learning ?? {})
    .filter(([, t]) => t.learnedAt !== null)
    .map(([itemId, t]) => ({ day: localDay(t.learnedAt as number), group: groupOf(itemId) }));

  const days = [...new Set([...sessions.map((s) => localDay(s.startedAt)), ...learned.map((l) => l.day)])].sort();

  const history = days.map((day) => {
    const counts = new Array<number>(groups).fill(0);
    for (const l of learned) {
      if (l.day <= day) counts[Math.min(groups - 1, Math.max(0, l.group))]! += 1;
    }
    return { day, counts };
  });

  const firstUseful = history.findIndex((h) => h.counts.some((c) => c > 0));
  if (firstUseful < 0) return [];
  return history.slice(firstUseful).slice(-maxDays);
}

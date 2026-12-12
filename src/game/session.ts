/**
 * The session engine: what to ask next, and what an answer does.
 *
 * Pure, with no DOM and no storage, for the same reason `src/core` is — this is
 * where the bugs would be, and it has to be testable without a browser. The
 * screen above it does three things only: show the question the engine hands it,
 * collect what the child typed, and hand back a result.
 *
 * Deliberately subject-agnostic. Multiplication is the first game built, but
 * nothing here knows about it: a subject supplies a `Deck` — a set of item ids
 * and which band each belongs to — and everything else is the same machinery
 * spelling will use. See DESIGN.md, "Build order", where multiplication is
 * chosen first precisely because everything it proves, spelling reuses.
 */

import {
  applyAttempt,
  bandWeights,
  chooseBand,
  dueItems,
  introductionSlots,
  isFirstExposure,
  lowBoxCount,
  newItem,
  recordFirstExposure,
  requeueMissed,
  SESSION_REINSERT_GAP,
  targetSuccess,
  TIMED_FROM_BOX,
  timingMode,
  wasFluent,
} from "../core/index.js";
import type {
  AttemptResult,
  BandId,
  ItemState,
  ProficiencyModel,
  Rng,
  TimingMode,
} from "../core/index.js";
import { appendAttempt, appendSession } from "../storage/index.js";
import type { Keystroke, LearningTrack, SubjectProgress } from "../storage/index.js";

/**
 * What a subject offers. The engine never learns what an item id means — for
 * multiplication it is a normalised fact like `7x8`, for spelling it will be a
 * word — only which band it belongs to, which is what the introduction
 * weighting and the estimator both need.
 */
export interface Deck {
  readonly itemIds: readonly string[];
  bandOf(itemId: string): BandId;
}

export interface SessionConfig {
  readonly deck: Deck;
  readonly model: ProficiencyModel;
  readonly rng: Rng;
  /**
   * Whether answers to this subject are typing worth measuring.
   *
   * True for spelling, where building typing speed is a wanted outcome and needs
   * a number the child can watch go up. False for multiplication: a two-digit
   * product says nothing about typing, and pooling it in would drag the rate
   * toward meaninglessness. See DESIGN.md, "Typing speed as a goal".
   */
  readonly tracksTyping?: boolean;
  /**
   * Whether this particular item's answers count toward typing speed, when the
   * subject tracks it at all. Every item does if this is absent.
   *
   * Spelling leaves out words shown with a sentence: the child reads the
   * sentence before typing, and that time is reading, not typing.
   */
  countsTowardTyping?(itemId: string): boolean;
  /**
   * How long a correct answer to an item may take and still move it up a box.
   *
   * Supplied by multiplication, where the whole point is recall from memory and
   * a product worked out laboriously is not yet known. Absent for spelling,
   * where time is reported and never scheduled on — a slow speller may be a slow
   * typist, and that is a motor-skill problem that has no business in the
   * learning signal. See DESIGN.md, "Timed and untimed".
   */
  fluencyLimitMs?(itemId: string): number;
}

export interface Question {
  readonly itemId: string;
  readonly band: BandId;
  readonly mode: TimingMode;
  /** Never asked before. The only kind of answer the estimator reads. */
  readonly firstExposure: boolean;
  /**
   * A random number drawn when the question was made, for a subject to present
   * with. Multiplication uses it to decide whether to show `7×8` or `8×7`.
   *
   * It lives here rather than in the screen so that presentation is fixed for
   * the life of the question — a re-render must not flip the fact around while
   * the child is halfway through answering it — and so a seeded run is
   * reproducible end to end.
   */
  readonly presentationRoll: number;
  /**
   * Already asked earlier in this session — in practice, a miss coming back.
   *
   * The child has just been shown the answer, so getting it right now is
   * short-term memory rather than learning. The screen says so, and it neither
   * earns the emoji nor counts in the score.
   */
  readonly repeat: boolean;
  /**
   * A known item asked as a breather between two hard ones, not because it was
   * due. A right answer changes nothing about it; a wrong one is a real miss.
   */
  readonly filler: boolean;
}

/** Something that stuck: not answered well in one session, right first time in a later one. */
export interface LearnedEvent {
  readonly itemId: string;
  /** How many sessions it was practised in first. Null when that is not known. */
  readonly after: number | null;
}

/** What the screen hands back when the child submits. */
export interface Response {
  readonly correct: boolean;
  /** What was typed. Kept verbatim so a near-miss stays distinguishable from a blank. */
  readonly answer: string;
  readonly elapsedMs: number;
  readonly keystrokes: readonly Keystroke[];
}

export interface Session {
  readonly progress: SubjectProgress;
  /** Item ids waiting to be asked, in order. */
  readonly queue: readonly string[];
  /** The question on screen, or null when the session has run out. */
  readonly current: Question | null;
  readonly asked: number;
  readonly correct: number;
  /**
   * Items brought in during this session, in order. Kept as ids rather than a
   * count because the top-up runs ahead of the child: at the end, the ones that
   * were never reached are removed again, and only a list can say which those
   * were.
   */
  readonly introducedIds: readonly string[];
  readonly startedAt: number;
  /**
   * Correct characters typed, and the time they took.
   *
   * Only correct answers count, and they are kept as two raw numbers rather than
   * a rate so sessions can be pooled without averaging averages. Correct
   * characters per minute across a whole session is the typing-tutor measure:
   * robust to one slow word, and needing no separation of retrieval from typing
   * — which DESIGN.md establishes cannot be done for spelling anyway.
   */
  readonly correctChars: number;
  readonly typingMs: number;
  /** Every item asked so far this session, so a re-ask can be recognised as one. */
  readonly askedIds: readonly string[];
  /**
   * Questions asked and answered right, counting each item's first ask in the
   * session only. This is the score the child sees: a miss coming back and
   * answered from short-term memory is not a second right answer.
   *
   * `asked` and `correct` above still count everything, and are what the stored
   * session summary keeps.
   */
  readonly firstAsks: number;
  readonly firstAsksCorrect: number;
  /** What stuck this session, in order. */
  readonly learned: readonly LearnedEvent[];
  /** Whether the answer just submitted made something stick. Cleared by the next answer. */
  readonly lastLearned: LearnedEvent | null;
  /**
   * Questions since the last one on an item still being learned. Drives the
   * spacing of hard items — see `KNOWN_BETWEEN`.
   */
  readonly sinceHard: number;
}

/** Everything the readout at the end of a session shows. */
export interface SessionOutcome {
  readonly asked: number;
  readonly correct: number;
  /** First asks only, the same score the child saw during the session. */
  readonly firstAsks: number;
  readonly firstAsksCorrect: number;
  readonly introduced: number;
  readonly learned: readonly LearnedEvent[];
  readonly progress: SubjectProgress;
}

/**
 * How many items still being learned are worked on in one session.
 *
 * The rest wait, untouched, until one of these has stuck. A child with sixteen
 * facts they cannot do, all coming up every session and each one coming back
 * after every miss, spends the session failing — two answers in three, in one
 * real case — and a child failing that often looks for a way out rather than at
 * the answer. Five at a time is learnable where sixteen is not. See DESIGN.md,
 * "Rewarding learning, not just being right".
 */
export const LEARNING_SET = 5;

/**
 * How many other questions, at least, come between two questions on items still
 * being learned — when there is something else to ask.
 *
 * The standard method for drilling facts a child does not know (incremental
 * rehearsal) puts a few unknowns among many knowns: success keeps the child
 * going, and each unknown gets spaced recall rather than back-to-back failure.
 * The others come from what is due, then easy new items, then known items asked
 * as breathers.
 */
export const KNOWN_BETWEEN = 2;

/**
 * Over the low-box ceiling, new items still come in, but only easy ones.
 *
 * The governor stops new *hard* material while unfinished business piles up,
 * which is right. But stopping everything left a struggling child with nothing
 * new and nothing they could do — sessions made entirely of the facts they were
 * stuck on. Items the child will almost certainly know cost one question each,
 * fill the progress grid, and add almost nothing to the pile.
 */
export const EASY_TARGET = 0.92;
/** No band predicted below this is drawn from while over the ceiling. */
export const EASY_FLOOR = 0.85;

/** Asked before, and not yet past box 2: missed, or for times tables too slow, and not since recovered. */
export function isLearning(state: ItemState): boolean {
  return state.timesSeen > 0 && state.box <= 2;
}

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

function states(progress: SubjectProgress): ItemState[] {
  return Object.values(progress.items);
}

/**
 * Which items still being learned get worked on this session: at most
 * `LEARNING_SET` of them.
 *
 * Chosen to keep working on the same few until they stick rather than rotating
 * through the pile: the ones furthest along first (box 2 before box 1), then the
 * ones practised most. Ordering by due time instead would cycle a different five
 * in every session, which is the pile again, just slower.
 */
function workingSet(learning: readonly ItemState[]): Set<string> {
  const ordered = [...learning].sort(
    (a, b) => b.box - a.box || b.timesSeen - a.timesSeen || a.itemId.localeCompare(b.itemId),
  );
  return new Set(ordered.slice(0, LEARNING_SET).map((s) => s.itemId));
}

/**
 * A new session: everything already due, soonest first — except that only
 * `LEARNING_SET` of the items still being learned are included. The rest wait.
 *
 * New items are not put in the queue here. They are introduced one at a time,
 * on demand, once the review queue is empty — see `advance`.
 */
export function startSession(progress: SubjectProgress, now: number): Session {
  const due = dueItems(states(progress), now);
  const working = workingSet(due.filter(isLearning));
  return {
    progress,
    queue: due.filter((s) => !isLearning(s) || working.has(s.itemId)).map((s) => s.itemId),
    current: null,
    asked: 0,
    correct: 0,
    introducedIds: [],
    startedAt: now,
    correctChars: 0,
    typingMs: 0,
    askedIds: [],
    firstAsks: 0,
    firstAsksCorrect: 0,
    learned: [],
    lastLearned: null,
    sinceHard: 0,
  };
}

// ---------------------------------------------------------------------------
// Introducing
// ---------------------------------------------------------------------------

/** Deck items this child has never met, grouped by band. */
function unseenByBand(progress: SubjectProgress, deck: Deck): Map<BandId, string[]> {
  const byBand = new Map<BandId, string[]>();
  for (const itemId of deck.itemIds) {
    if (progress.items[itemId] !== undefined) continue;
    const band = deck.bandOf(itemId);
    const bucket = byBand.get(band);
    if (bucket === undefined) byBand.set(band, [itemId]);
    else bucket.push(itemId);
  }
  return byBand;
}

/**
 * Bring one new item in, or null if nothing should come in right now.
 *
 * Two separate gates, kept separate on purpose (DESIGN.md, "How many new words"):
 * the governor decides *what kind* — nothing new and hard while too many items
 * are still churning in the low boxes, only easy items then — and the weighting
 * decides *where from*.
 *
 * The weighting is used for multiplication too, which departs from the original
 * "multiplication is exempt" note. The exemption was about not *building* an
 * introduction policy for 78 facts; the policy exists and is generic over bands,
 * so the choice here is only whether to use it or to invent a second, worse
 * ordering. Using it also keeps the harder/easier control meaningful in both
 * games, which a fixed order would not.
 */
function introduce(session: Session, config: SessionConfig, now: number): Session | null {
  // Over the ceiling, only easy items come in — see `EASY_TARGET`.
  const easyOnly = introductionSlots(lowBoxCount(states(session.progress))) <= 0;

  const unseen = unseenByBand(session.progress, config.deck);
  if (unseen.size === 0) return null;

  const available: Record<BandId, number> = {};
  for (const [band, items] of unseen) available[band] = items.length;

  const weights = bandWeights(
    session.progress.proficiency,
    config.model,
    available,
    easyOnly ? EASY_TARGET : targetSuccess(session.progress.difficulty),
  ).map((w) => (easyOnly && w.p < EASY_FLOOR ? { ...w, weight: 0 } : w));
  const band = chooseBand(weights, config.rng);
  if (band === null) return null;

  const candidates = unseen.get(band);
  if (candidates === undefined || candidates.length === 0) return null;
  const itemId = candidates[Math.floor(config.rng() * candidates.length)] ?? candidates[0];
  if (itemId === undefined) return null;

  return {
    ...session,
    progress: {
      ...session.progress,
      items: { ...session.progress.items, [itemId]: newItem(itemId, now) },
    },
    queue: [...session.queue, itemId],
    introducedIds: [...session.introducedIds, itemId],
  };
}

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

function questionFor(
  session: Session,
  config: SessionConfig,
  itemId: string,
  filler = false,
): Question | null {
  const state = session.progress.items[itemId];
  if (state === undefined) return null;
  return {
    itemId,
    band: config.deck.bandOf(itemId),
    // A breather is never against the clock: it is there to be an easy win,
    // and a timer is the opposite of that.
    mode: filler ? "untimed" : timingMode(state.box),
    firstExposure: isFirstExposure(state),
    presentationRoll: config.rng(),
    repeat: session.askedIds.includes(itemId),
    filler,
  };
}

/** Whether the queued item is one the child is still learning. */
function isHard(session: Session, itemId: string): boolean {
  const state = session.progress.items[itemId];
  return state !== undefined && isLearning(state);
}

/**
 * A known item to ask as a breather, or null if there is none.
 *
 * Known means box 4 and up — where the game already treats an item as
 * effectively learned. Never one already asked this session, and never one that
 * is due (that one is in the queue already, and asked properly).
 */
function pickFiller(session: Session, config: SessionConfig): string | null {
  const known = states(session.progress).filter(
    (s) => s.box >= TIMED_FROM_BOX && !session.askedIds.includes(s.itemId) && !session.queue.includes(s.itemId),
  );
  if (known.length === 0) return null;
  return known[Math.floor(config.rng() * known.length)]?.itemId ?? null;
}

/**
 * How much material the queue is kept topped up with.
 *
 * This exists to make the intra-session gap real. A missed item is put back
 * roughly five questions later, and "five later" in an empty queue means
 * *immediately* — which is echo, not recall, and is the one thing box 1 is
 * defined to avoid. Keeping a question more than the gap in front means there
 * is always something to put between an item and its repeat.
 *
 * It is a second, tighter gate on introductions than the volume governor, and
 * it is the one that binds when a child is missing a lot: they end up cycling
 * around six unknowns rather than meeting fifteen. That is the better failure
 * mode of the two, and the ceiling still binds when reviews are plentiful.
 */
const QUEUE_TARGET = SESSION_REINSERT_GAP + 1;

/**
 * Put the next question on screen, topping the queue up with new material first
 * if there is room under both gates.
 *
 * `current` comes back null when there is nothing left to ask: no reviews due,
 * and either the deck is exhausted or the low boxes are full.
 */
export function advance(session: Session, config: SessionConfig, now: number): Session {
  let topped = session;
  while (topped.queue.length < QUEUE_TARGET) {
    const next = introduce(topped, config, now);
    if (next === null) break;
    topped = next;
  }

  const next = topped.queue[0];
  if (next === undefined) return { ...topped, current: null };

  // Spacing the hard ones out. If the next item is one still being learned and
  // the child has not had `KNOWN_BETWEEN` other questions since the last one,
  // ask something else first: anything already queued that is not hard, or
  // failing that a known item as a breather. If there is nothing, the hard one
  // goes ahead — spacing is a preference, never a reason to stall.
  let pick = 0;
  if (isHard(topped, next) && topped.sinceHard < KNOWN_BETWEEN) {
    const easier = topped.queue.findIndex((id) => !isHard(topped, id));
    if (easier > 0) {
      pick = easier;
    } else {
      const filler = pickFiller(topped, config);
      const question = filler === null ? null : questionFor(topped, config, filler, true);
      if (question !== null) return { ...topped, current: question };
    }
  }

  const itemId = topped.queue[pick] ?? next;
  const rest = topped.queue.filter((_, i) => i !== pick);
  const question = questionFor(topped, config, itemId);
  // A queued id with no state is not reachable today; skipping rather than
  // throwing means a damaged record costs one question, not the session.
  if (question === null) return advance({ ...topped, queue: rest }, config, now);
  return { ...topped, queue: rest, current: question };
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

/**
 * Fold one answer in: scheduling, proficiency, and the archive.
 *
 * The three are deliberately driven off different things. The box moves down on
 * correctness alone, and moves up on correctness plus — where the subject asks
 * for it — being quick enough to have remembered rather than worked it out. The
 * estimator reads *only* first exposures, and reads them on correctness alone:
 * it answers "would this child get an unseen item right", which a slow right
 * answer still is. The archive takes everything, including the keystroke
 * timeline, which nothing interprets yet and which cannot be recovered later if
 * it is not recorded now.
 */
export function submit(
  session: Session,
  config: SessionConfig,
  response: Response,
  now: number,
): Session {
  const question = session.current;
  if (question === null) return session;

  const state = session.progress.items[question.itemId];
  if (state === undefined) return { ...session, current: null };

  const attempt: AttemptResult = {
    correct: response.correct,
    mode: question.mode,
    at: now,
    elapsedMs: response.elapsedMs,
  };

  const fluencyLimit = config.fluencyLimitMs?.(question.itemId) ?? null;

  // A breather answered right changes nothing: it was asked early, on purpose,
  // and promoting it on that answer would retire it ahead of its interval. A
  // breather answered wrong is a real miss and is treated as one.
  const scheduled =
    question.filler && response.correct ? state : applyAttempt(state, attempt, fluencyLimit);

  const { track, learned } = trackLearning(
    session.progress.learning?.[question.itemId],
    state,
    question,
    response.correct && wasFluent(attempt, fluencyLimit),
    session.startedAt,
    now,
  );

  let progress: SubjectProgress = {
    ...session.progress,
    items: { ...session.progress.items, [question.itemId]: scheduled },
    ...(track === null
      ? {}
      : { learning: { ...session.progress.learning, [question.itemId]: track } }),
  };

  if (question.firstExposure) {
    progress = {
      ...progress,
      proficiency: recordFirstExposure(
        progress.proficiency,
        config.model,
        question.band,
        response.correct,
      ),
    };
  }

  progress = appendAttempt(progress, {
    itemId: question.itemId,
    band: question.band,
    firstExposure: question.firstExposure,
    correct: response.correct,
    mode: question.mode,
    at: now,
    elapsedMs: response.elapsedMs,
    answer: response.answer,
    keystrokes: response.keystrokes,
    ...(question.filler ? { filler: true } : {}),
  });

  // A missed item comes back within the session, far enough away that answering
  // it is recall rather than echo. A timed miss did not demote, so it is not
  // unfinished business and is left on its existing interval.
  const requeue = !response.correct && question.mode === "untimed";

  // Only correct answers count toward typing speed. A misspelling has a length
  // that says nothing about how fast the child types, and counting attempts
  // would reward typing gibberish quickly.
  const counted =
    config.tracksTyping === true &&
    response.correct &&
    (config.countsTowardTyping?.(question.itemId) ?? true);

  const first = !question.repeat;

  return {
    ...session,
    progress,
    queue: requeue ? requeueMissed(session.queue, question.itemId) : session.queue,
    current: null,
    asked: session.asked + 1,
    correct: session.correct + (response.correct ? 1 : 0),
    correctChars: session.correctChars + (counted ? response.answer.trim().length : 0),
    typingMs: session.typingMs + (counted ? response.elapsedMs : 0),
    askedIds: first ? [...session.askedIds, question.itemId] : session.askedIds,
    firstAsks: session.firstAsks + (first ? 1 : 0),
    firstAsksCorrect: session.firstAsksCorrect + (first && response.correct ? 1 : 0),
    learned: learned === null ? session.learned : [...session.learned, learned],
    lastLearned: learned,
    sinceHard: isLearning(state) ? 0 : session.sinceHard + 1,
  };
}

/**
 * A gap longer than this between two answers starts a new session, when
 * sessions have to be recovered from the archive. The archive does not record
 * which session an answer belonged to, and play is in sittings: a pause of
 * twenty minutes is a break, not thinking time.
 */
export const SESSION_GAP_MS = 20 * 60 * 1000;

/**
 * Work out the learning records for a subject saved before they existed, from
 * whatever the attempt archive still holds. Runs once: a subject that already
 * has a `learning` field, even an empty one, is returned unchanged.
 *
 * The same rules as `trackLearning`, read from history instead of live. Two
 * differences, both forced by the archive. Sessions are recovered from gaps in
 * the timestamps. And an item counts as being learned only once the archive has
 * seen it go wrong — anything that went wrong before the archive's window began
 * is invisible, so its practice count, and sometimes its learning, are missing.
 * The rebuilt history is as complete as the window: all of it for a child with
 * fewer than 500 answers, the most recent part for one with more.
 */
export function backfillLearning(
  progress: SubjectProgress,
  fluencyLimitMs?: (itemId: string) => number,
): SubjectProgress {
  if (progress.learning !== undefined) return progress;

  const learning: Record<string, LearningTrack> = {};
  const askedThisSession = new Set<string>();
  let sessionAt = 0;
  let previousAt = Number.NEGATIVE_INFINITY;

  for (const a of progress.attempts) {
    if (a.at - previousAt > SESSION_GAP_MS) {
      sessionAt = a.at;
      askedThisSession.clear();
    }
    previousAt = a.at;
    const repeat = askedThisSession.has(a.itemId);
    askedThisSession.add(a.itemId);

    const track = learning[a.itemId] ?? NO_TRACK;
    const limit = fluencyLimitMs?.(a.itemId) ?? null;
    const good = a.correct && (limit === null || a.elapsedMs <= limit);

    if (!good) {
      if (a.mode === "timed" || track.lastSessionAt === sessionAt) continue;
      learning[a.itemId] = { ...track, sessions: track.sessions + 1, lastSessionAt: sessionAt };
    } else if (!repeat && a.filler !== true && track.sessions > 0) {
      const firstTime = track.learnedAt === null;
      learning[a.itemId] = {
        ...track,
        sessions: 0,
        learnedAt: firstTime ? a.at : track.learnedAt,
        learnedAfter: firstTime ? track.sessions : track.learnedAfter,
      };
    }
  }

  return { ...progress, learning };
}

const NO_TRACK: LearningTrack = {
  sessions: 0,
  lastSessionAt: null,
  learnedAt: null,
  learnedAfter: null,
};

/**
 * Update an item's learning record for one answer. Returns the new record, or
 * null when nothing changed, and the event if this answer made the item stick.
 *
 * **Practice** is a session in which the item was asked and not answered well —
 * a miss, or a right answer too slow to count as remembered. It counts once per
 * session however many times the item comes back in it. A timed miss does not
 * count, for the same reason it does not demote: it is not evidence of a gap.
 *
 * **Sticking** is an item still being learned answered well on its first ask in
 * a later session. Not a breather, and not a repeat: a re-ask in the same
 * session comes straight after being shown the answer. `learnedAt` records the
 * first time only, so a word forgotten and relearned is still one word learned;
 * the practice count starts again, so the message for the relearning tells the
 * truth about how long *that* took.
 *
 * An item can be in the low boxes with no practice on record — it got there
 * before this was tracked, or before the archive reaches. It still sticks when
 * it sticks; the count is just not known.
 */
function trackLearning(
  existing: LearningTrack | undefined,
  state: ItemState,
  question: Question,
  good: boolean,
  sessionAt: number,
  now: number,
): { track: LearningTrack | null; learned: LearnedEvent | null } {
  const track = existing ?? NO_TRACK;

  if (!good) {
    if (question.mode === "timed" || track.lastSessionAt === sessionAt) {
      return { track: null, learned: null };
    }
    return {
      track: { ...track, sessions: track.sessions + 1, lastSessionAt: sessionAt },
      learned: null,
    };
  }

  if (!isLearning(state) || question.repeat || question.filler) {
    return { track: null, learned: null };
  }

  const after = track.sessions > 0 ? track.sessions : null;
  const firstTime = track.learnedAt === null;
  return {
    track: {
      ...track,
      sessions: 0,
      learnedAt: firstTime ? now : track.learnedAt,
      learnedAfter: firstTime ? after : track.learnedAfter,
    },
    learned: { itemId: question.itemId, after },
  };
}

// ---------------------------------------------------------------------------
// Finishing
// ---------------------------------------------------------------------------

/**
 * Drop items that were introduced but never actually asked.
 *
 * The queue is topped up ahead of the child, so a session that ends mid-queue
 * leaves several items sitting in box 1 having never been on screen. Left in the
 * record they are phantoms: they count as met, they show up in the readout as
 * "just learning", and — worst — they count toward the low-box total, so the
 * governor throttles introductions because of material the child has never seen.
 *
 * Removing them restores the invariant the rest of the system assumes, that an
 * item in the record is one the child has actually met. Nothing is lost: they go
 * back to being unseen deck items and can be introduced again next time.
 */
function forgetUnasked(progress: SubjectProgress): SubjectProgress {
  const items: Record<string, ItemState> = {};
  for (const [itemId, state] of Object.entries(progress.items)) {
    if (state.timesSeen > 0) items[itemId] = state;
  }
  return { ...progress, items };
}

/**
 * Close the session and write its summary into the record.
 *
 * A session where nothing was asked leaves no summary — an empty row would
 * otherwise show up in the trend lines as a session with no accuracy at all.
 *
 * `correctChars` and `typingMs` carry through from the session, and stay zero
 * unless the subject tracks typing — see `SessionConfig.tracksTyping`.
 */
export function endSession(session: Session, now: number): SessionOutcome {
  const progress = forgetUnasked(session.progress);

  if (session.asked === 0) {
    return {
      asked: 0,
      correct: 0,
      firstAsks: 0,
      firstAsksCorrect: 0,
      introduced: 0,
      learned: [],
      progress,
    };
  }

  // Only the introductions the child actually reached count — the rest were
  // just queued ahead of them and have been removed again.
  const introduced = session.introducedIds.filter(
    (itemId) => progress.items[itemId] !== undefined,
  ).length;

  return {
    asked: session.asked,
    correct: session.correct,
    firstAsks: session.firstAsks,
    firstAsksCorrect: session.firstAsksCorrect,
    introduced,
    learned: session.learned,
    progress: appendSession(progress, {
      startedAt: session.startedAt,
      endedAt: now,
      asked: session.asked,
      correct: session.correct,
      introduced,
      correctChars: session.correctChars,
      typingMs: session.typingMs,
    }),
  };
}

/** Correct characters per minute across a session. Null when nothing countable was typed. */
export function typingSpeed(correctChars: number, typingMs: number): number | null {
  if (typingMs <= 0 || correctChars <= 0) return null;
  return (correctChars / typingMs) * 60_000;
}

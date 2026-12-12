/**
 * The multiplication game screen.
 *
 * Thin on purpose. It shows the question the engine hands it, collects what was
 * typed along with the keystroke timeline, and hands back a result — every
 * decision about what to ask, what a miss does and when to stop belongs to the
 * engine, which is testable without a browser. Anything clever appearing in this
 * file is in the wrong place.
 */

import {
  advance,
  answeredFromMemory,
  backfillLearning,
  correctAnswer,
  endSession,
  factPrompt,
  isCorrect,
  mixUpFor,
  multiplicationDeck,
  multiplicationFluencyLimitMs,
  multiplicationProficiencyModel,
  startSession,
  submit,
} from "../game/index.js";
import type { MixUp, Session, SessionConfig, SessionOutcome } from "../game/index.js";
import {
  EmojiParade,
  POP_SETTLE_MS,
  celebration,
  emojiEnabled,
  emojiToggle,
  randomEmoji,
} from "./celebrate.js";
import { SETTLE_MS, continueControl } from "./continue.js";
import { MessagePicker, copyStep } from "./feedback.js";
import { factGrid, learnedList } from "./progress.js";
import { markPlayed, withSubject } from "../storage/index.js";
import type { Keystroke, ProgressRecord, ProgressStore } from "../storage/index.js";

export interface MultiplicationScreenOptions {
  readonly store: ProgressStore;
  readonly root: HTMLElement;
  readonly record: ProgressRecord;
  readonly onExit: () => void;
}

type Phase = "asking" | "feedback" | "over";

/**
 * What the feedback card shows. Held separately from the engine's state because
 * submitting an answer clears the current question — by the time this is on
 * screen, the question it describes is already answered and gone.
 */
interface AnswerFeedback {
  readonly correct: boolean;
  readonly expected: number;
  readonly typed: string;
  /** The fact as it was shown, so the answer has something to attach to. */
  readonly prompt: string;
  /** Chosen when the answer was judged, so a re-render cannot reshuffle it. */
  readonly emoji: string | null;
  /** Quick enough to have been recalled rather than worked out. Only read when correct. */
  readonly fromMemory: boolean;
  readonly elapsedMs: number;
  /** For a wrong answer that is another fact's product: that fact. */
  readonly mixUp: MixUp | null;
  /** What the card says, picked when the answer was judged so a re-render keeps it. */
  readonly message: string | null;
}

export class MultiplicationScreen {
  readonly #store: ProgressStore;
  readonly #root: HTMLElement;
  readonly #onExit: () => void;
  readonly #config: SessionConfig;

  #record: ProgressRecord;
  #session: Session;
  #phase: Phase = "asking";
  #lastAnswer: AnswerFeedback | null = null;

  /** When the current question went on screen, and what has been typed since. */
  #shownAt = 0;
  #keystrokes: Keystroke[] = [];
  #clock: number | null = null;
  /** Tears down the "press Enter to carry on" listener. One at a time, always. */
  #continueKey: AbortController | null = null;
  #ended = false;
  /** True when the engine ran out of material, false when the child chose to stop. */
  #ranOut = false;
  /** So the same silly picture never turns up twice running. */
  #lastEmoji: string | null = null;
  /** Everything won this session, and the parade that shows it off. */
  readonly #parade = new EmojiParade();
  /** Set once the session is closed. The summary reads this, not the live counters. */
  #outcome: SessionOutcome | null = null;
  /**
   * The rotating lines on the feedback card. Not "misses only": a times-tables
   * fact can be practised by getting it right too slowly, so "you missed this"
   * would not always be true.
   */
  readonly #messages = new MessagePicker(Math.random, false);

  constructor({ store, root, record, onExit }: MultiplicationScreenOptions) {
    this.#store = store;
    this.#root = root;
    this.#record = record;
    this.#onExit = onExit;
    this.#config = {
      deck: multiplicationDeck(),
      model: multiplicationProficiencyModel(),
      // Not seeded: a real session wants genuinely varied presentation order.
      // The engine takes the source as an argument precisely so tests can pin it.
      rng: Math.random,
      // Times tables are a memorisation game, so speed gates promotion here in a
      // way it does not in spelling.
      fluencyLimitMs: multiplicationFluencyLimitMs,
    };
    // A record saved before learning was tracked gets it worked out once from
    // the answers it still has. Saved with the first answer of this session.
    this.#session = startSession(
      backfillLearning(record.subjects.multiplication, multiplicationFluencyLimitMs),
      Date.now(),
    );
  }

  start(): void {
    this.#next();
  }

  /** Stop the clock. Called before leaving, so a stray timer cannot outlive the screen. */
  #stopClock(): void {
    if (this.#clock !== null) {
      clearInterval(this.#clock);
      this.#clock = null;
    }
  }

  /** Stop listening for the carry-on key. Idempotent, and safe to call when nothing is listening. */
  #stopContinueKey(): void {
    this.#continueKey?.abort();
    this.#continueKey = null;
  }

  #next(): void {
    this.#stopContinueKey();
    // A parade belongs to the answer it was celebrating. Whatever is still
    // crossing goes when the next question is drawn.
    this.#parade.cancel();
    this.#session = advance(this.#session, this.#config, Date.now());
    if (this.#session.current === null) {
      // Ran out of material — everything due is done and the governor will not
      // let more in. That is a finished session and has to be closed like one,
      // or it leaves no summary behind.
      this.#ranOut = true;
      void this.#conclude();
      return;
    }
    this.#phase = "asking";
    this.#lastAnswer = null;
    this.#render();
  }

  // -------------------------------------------------------------------------
  // Answering
  // -------------------------------------------------------------------------

  async #answer(typed: string): Promise<void> {
    const question = this.#session.current;
    if (question === null || this.#phase !== "asking") return;

    // The same guard from the other direction: an empty box submitted the
    // instant the question appears is a stray repeat from the keystroke that
    // dismissed the last answer, not a considered "I don't know". A deliberate
    // blank — sat and thought about it, no idea — still goes through, and still
    // counts as a miss, which is honest and is what teaches the fact.
    if (typed.trim() === "" && Date.now() - this.#shownAt < SETTLE_MS) return;

    this.#stopClock();
    const now = Date.now();
    const correct = isCorrect(question.itemId, typed);
    const elapsedMs = now - this.#shownAt;
    // The same verdict the engine is about to reach, read from the same
    // definition — this only decides what the screen says about it.
    const fromMemory = answeredFromMemory(question.itemId, elapsedMs);

    this.#session = submit(
      this.#session,
      this.#config,
      {
        correct,
        answer: typed,
        elapsedMs,
        keystrokes: this.#keystrokes,
      },
      now,
    );

    // Not for a miss coming back: right just after being shown the answer is
    // short-term memory, and the picture is for the real thing.
    const emoji =
      correct && !question.repeat && emojiEnabled(this.#record.profile.id)
        ? randomEmoji(Math.random, this.#lastEmoji ?? undefined)
        : null;
    if (emoji !== null) {
      this.#lastEmoji = emoji;
      this.#parade.add(emoji);
    }

    this.#lastAnswer = {
      correct,
      expected: correctAnswer(question.itemId),
      typed,
      prompt: factPrompt(question.itemId, question.presentationRoll),
      emoji,
      fromMemory,
      elapsedMs,
      mixUp: correct ? null : mixUpFor(question.itemId, typed),
      message: this.#messageFor(correct, fromMemory, question.repeat),
    };
    this.#phase = "feedback";
    this.#render();
    this.#startParade();

    await this.#persist(now);
  }

  /**
   * Let the new emoji bounce where it landed, then send it off to lead the line.
   *
   * The delay is the whole point of the effect: it appears in the card as it
   * always has, and only then leaves. Guarded on the phase because a child who
   * hits Next inside half a second has moved on, and a parade for a question
   * already gone would be celebrating nothing.
   */
  #startParade(): void {
    const node = this.#root.querySelector<HTMLElement>(".celebration");
    if (node === null) return;
    setTimeout(() => {
      if (this.#phase === "feedback" && node.isConnected) this.#parade.run(node);
    }, POP_SETTLE_MS);
  }

  /**
   * Write the record after every answer.
   *
   * More often than strictly needed, and deliberately: children close tabs. The
   * record is a few kilobytes and the write is off the critical path, so the
   * cost is invisible and the alternative is losing a session to a stray click.
   */
  async #persist(now: number): Promise<void> {
    this.#record = markPlayed(
      withSubject(this.#record, "multiplication", this.#session.progress),
      now,
    );
    try {
      await this.#store.save(this.#record, now);
    } catch (error) {
      this.#showError(error);
    }
  }

  /**
   * Close the session and show what it came to.
   *
   * Both ways out land here — the Stop button and running out of material —
   * because they are the same event as far as the record is concerned, and a
   * session that ends without writing its summary is one the trend lines will
   * never know happened.
   *
   * Guarded so it cannot run twice: `endSession` appends a summary, and a second
   * call would append a second one for a session that happened once.
   */
  async #conclude(): Promise<void> {
    this.#stopClock();
    this.#stopContinueKey();
    this.#parade.cancel();
    if (this.#ended) {
      this.#phase = "over";
      this.#render();
      return;
    }
    this.#ended = true;

    const now = Date.now();
    const outcome = endSession(this.#session, now);
    this.#outcome = outcome;
    this.#session = { ...this.#session, progress: outcome.progress, current: null };
    this.#record = markPlayed(withSubject(this.#record, "multiplication", outcome.progress), now);
    this.#phase = "over";
    this.#render();

    try {
      await this.#store.save(this.#record, now);
    } catch (error) {
      this.#showError(error);
    }
  }

  #showError(error: unknown): void {
    const box = this.#root.querySelector<HTMLElement>(".message");
    if (box === null) return;
    box.dataset["tone"] = "error";
    box.textContent = `Could not save progress: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  #render(): void {
    this.#root.replaceChildren();
    this.#root.append(this.#header());

    if (this.#phase === "over") this.#root.append(this.#summary());
    else if (this.#phase === "feedback") this.#root.append(this.#feedbackCard());
    else this.#root.append(this.#questionCard());

    const message = document.createElement("p");
    message.className = "message";
    this.#root.append(message);
  }

  #header(): HTMLElement {
    const header = document.createElement("header");
    header.className = "game-header";

    const who = document.createElement("div");
    who.textContent = `${this.#record.profile.name} · times tables`;
    who.className = "game-who";

    const score = document.createElement("div");
    score.className = "game-score";
    // First asks only: a miss coming back and copied from short-term memory is
    // not a second right answer.
    score.textContent =
      this.#session.firstAsks === 0
        ? "just starting"
        : `${this.#session.firstAsksCorrect} of ${this.#session.firstAsks} right`;

    const stop = document.createElement("button");
    stop.type = "button";
    const over = this.#phase === "over";
    stop.textContent = over ? "Back" : "Stop";
    stop.addEventListener("click", () => {
      if (over) this.#onExit();
      else void this.#conclude();
    });

    header.append(who, score, emojiToggle(this.#record.profile.id, () => undefined), stop);
    return header;
  }

  #questionCard(): HTMLElement {
    const question = this.#session.current;
    const card = document.createElement("section");
    card.className = "card";
    if (question === null) return card;

    const prompt = document.createElement("p");
    prompt.className = "prompt";
    prompt.textContent = `${factPrompt(question.itemId, question.presentationRoll)} =`;
    card.append(prompt);

    const form = document.createElement("form");
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.className = "answer";
    input.setAttribute("aria-label", "Answer");

    this.#shownAt = Date.now();
    this.#keystrokes = [];
    input.addEventListener("keydown", (event) => {
      // Every keydown, corrections included. Nothing interprets these yet —
      // they are recorded because they cannot be recovered later if they are not.
      this.#keystrokes.push({ t: Date.now() - this.#shownAt, key: event.key });

      // Submit on Enter explicitly rather than leaning on the form's implicit
      // submission. Enter is how this game is actually played — a child types a
      // number and hits return, hundreds of times a session — and implicit
      // submission is exactly the sort of browser default that quietly does not
      // fire in some contexts. Not worth being clever about.
      if (event.key === "Enter") {
        event.preventDefault();
        void this.#answer(input.value);
      }
    });

    const go = document.createElement("button");
    go.type = "submit";
    go.textContent = "Enter";

    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#answer(input.value);
    });
    card.append(form);

    // The clock appears only where speed is the thing left to improve. In
    // untimed mode there is no clock at all — not a hidden one, not a score
    // against time.
    if (question.mode === "timed") card.append(this.#clockElement());

    setTimeout(() => input.focus(), 0);
    return card;
  }

  #clockElement(): HTMLElement {
    const clock = document.createElement("p");
    clock.className = "clock";
    clock.textContent = "0.0s";
    this.#stopClock();
    this.#clock = window.setInterval(() => {
      clock.textContent = `${((Date.now() - this.#shownAt) / 1000).toFixed(1)}s`;
    }, 100);
    return clock;
  }

  /** Shown between questions. Keeps the fact on screen so the answer has something to attach to. */
  #feedbackCard(): HTMLElement {
    const card = document.createElement("section");
    card.className = "card";
    const result = this.#lastAnswer;
    if (result === null) return card;
    card.append(result.correct ? this.#rightFeedback(result) : this.#wrongFeedback(result));
    return card;
  }

  #rightFeedback(result: AnswerFeedback): HTMLElement {
    const wrap = document.createElement("div");
    const prompt = document.createElement("p");
    prompt.className = "prompt";
    prompt.textContent = `${result.prompt} =`;

    const box = document.createElement("div");
    box.className = "feedback";
    box.dataset["tone"] = "right";
    box.append(text("p", `${result.expected} — yes`));
    // Right but worked out rather than remembered.
    //
    // Praise and a target, in that order, and not a word about being slow.
    // The child did the harder thing — they got there — and the only useful
    // next instruction is what to aim for, not what was wrong with the
    // attempt. The time is stated as a plain fact rather than a verdict,
    // because DESIGN.md's rule is that the clock is never scored invisibly:
    // a fact that quietly refuses to move up is worse than one that says why.
    //
    // Said *after* the answer rather than shown as a clock during it — a timer
    // running on a fact a child is still learning adds pressure exactly where
    // it does the most harm.
    if (!result.fromMemory) {
      box.append(
        text(
          "p",
          `Nice work — ${(result.elapsedMs / 1000).toFixed(1)}s. ` +
            "Now try to learn it by heart, so next time it comes straight off.",
        ),
      );
    } else if (result.message !== null) {
      box.append(note(result.message));
    }
    // Below the answer, not above it. Same reason as the spelling game.
    if (result.emoji !== null) box.append(celebration(result.emoji));
    box.append(this.#continue());
    wrap.append(prompt, box);
    return wrap;
  }

  /**
   * A miss. What they said goes on a small line of its own — and if it is
   * another fact's answer, which fact — then the right fact on its own line in
   * full, then they copy the answer in to move on. Separate lines, because "48
   * is 6 × 8" and "7 × 8 = 56" run together are hard to read at a glance.
   */
  #wrongFeedback(result: AnswerFeedback): HTMLElement {
    const box = document.createElement("div");
    box.className = "feedback";
    box.dataset["tone"] = "wrong";

    const said = result.typed.trim();
    const aside = document.createElement("p");
    aside.className = "feedback-aside";
    aside.textContent =
      said === ""
        ? "You left it blank."
        : result.mixUp !== null
          ? `${said} is ${result.mixUp.left} × ${result.mixUp.right}`
          : `You said ${said}.`;

    const fact = document.createElement("p");
    fact.className = "prompt feedback-fact";
    fact.textContent = `${result.prompt} = ${result.expected}`;

    this.#stopContinueKey();
    box.append(
      aside,
      fact,
      copyStep({
        message: result.message ?? "",
        accepts: (copied) => copied.trim() === String(result.expected),
        inputMode: "numeric",
        inputClass: "answer",
        onDone: () => this.#next(),
      }),
    );
    return box;
  }

  /**
   * The line for this answer, or null when the card needs none: a plain right
   * answer has the emoji, and a slow one has its own sentence already.
   */
  #messageFor(correct: boolean, fromMemory: boolean, repeat: boolean): string | null {
    if (!correct) return this.#messages.copy();
    if (!fromMemory) return null;
    if (repeat) return this.#messages.justShown();
    const learned = this.#session.lastLearned;
    if (learned !== null) return this.#messages.learned(learned.after);
    return null;
  }

  /** The control that ends a feedback card — the same one whatever the answer was. */
  #continue(): HTMLElement {
    this.#stopContinueKey();
    const { button, keys } = continueControl(() => this.#next());
    this.#continueKey = keys;
    return button;
  }

  #summary(): HTMLElement {
    const section = document.createElement("section");
    section.className = "card";

    const outcome = this.#outcome;
    if (outcome === null || outcome.asked === 0) {
      if (this.#ranOut) {
        section.append(text("h2", "Nothing to practise right now"));
        section.append(
          text(
            "p",
            "Everything is either already learned or not due yet. Come back tomorrow and there will be more.",
          ),
        );
      } else {
        section.append(text("h2", "Stopped"));
        section.append(text("p", "No questions answered, so nothing has changed."));
      }
      return section;
    }

    section.append(text("h2", "Session done"));
    section.append(
      text(
        "p",
        `${outcome.firstAsksCorrect} right out of ${outcome.firstAsks}` +
          (outcome.introduced > 0
            ? `, and ${outcome.introduced} new fact${outcome.introduced === 1 ? "" : "s"} met.`
            : "."),
      ),
    );

    // The whole table, filled in as facts are learned. See DESIGN.md,
    // "Progress the child can see".
    section.append(text("h3", "Your times tables"));
    const fresh = new Set(outcome.learned.map((e) => e.itemId));
    section.append(factGrid(outcome.progress.items, fresh));
    if (outcome.learned.length > 0) {
      section.append(
        text("p", "Learned this session:"),
        learnedList(outcome.learned, (id) => factPrompt(id, 0)),
      );
    }
    return section;
  }
}

/** A line of feedback meant to be read: not muted like the small print around it. */
function note(content: string): HTMLElement {
  const node = text("p", content);
  node.className = "feedback-note";
  return node;
}

function text(tag: string, content: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

# Design — Flash Cards

A question-and-answer study game for two kids: **spelling** (spoken word, typed answer) and
**multiplication facts**. Spaced repetition underneath both, per-child progress, runs in a browser
with no backend.

Status: **both games are playable end to end** (253 tests). Pick a child, play times tables or
spelling. Words are spoken by human recordings from Wikimedia, with the browser's synthesiser as the
fallback, and every word that sounds like another comes with a sentence that has the word blanked
out. The boxes, the estimator, the typing-speed measure and the attempt archive all move. Progress
persists across a browser restart and can be exported to a file and restored from it. All 1,113
words are asked.

**Since 2026-12-12 the game rewards learning rather than only being right** — a miss ends with the
child copying the answer, a word that sticks after being missed is named and praised, at most five
stuck items are worked on at once with easier questions between them, and the end of every session
shows a times-table grid or a words-learned chart. See "Rewarding learning, not just being right".

Still missing: the **PWA**, and the parent-facing half of the progress readout — the grade-level
estimate chart, which is the one remaining thing that would answer "is she behind?", and whether
the children should see it at all is now open question 13.

Build order steps 0-7 done; step 9 partly (the child-facing views). Next is the rest of step 9.

This file is the design record and the thing that carries context between sessions. Keep it current
as work lands. When a decision is superseded, **replace it and say it was replaced** — do not stack
a new layer on top and leave the old one to be scanned past.

---

## Who it is for

Two kids, going into **6th and 8th grade** in New Jersey (autumn 2026). Both may be below grade
level in spelling. The useful discrimination range is therefore roughly **grade 3 through early
high school** — the ladder has to reach well below their nominal grade without being condescending
at the start, and well above it so a strong session still has somewhere to go.

A secondary goal the parent asked for: **the game should build typing speed too.** That is not a
side effect to tolerate, it is a wanted outcome, and it shapes the measurement design below.

---

## Scope

**Two games behind a picker**, not one unified game. Spelling and multiplication share the
scheduler, the profile store and the session shell, and nothing else. Mixing the two subjects in a
single session is a possible future feature, deliberately not designed for now.

**No parent view.** The kids see the same progress readout a parent would. There is no separate
authenticated surface, no gating, no hidden metrics.

**No placement test.** Decided in conversation: both kids start easy and get wins in the first
session. Proficiency is inferred continuously from ordinary play instead — see "Progression".

---

## Platform and persistence

### The shape

A static site — Vite + TypeScript, no framework — built to plain files and served from **GitHub
Pages**. All state lives in the browser. There is no server, no account, no network dependency at
runtime.

### Why local-only is enough

The deciding question was how many devices need to see the same progress. The answer is **one
family desktop**, so the entire class of cloud-persistence problems (auth, security rules, free-tier
projects that pause after a week of inactivity, API keys in public client code) is avoided rather
than solved.

That is a decision about *today's* requirement, not a bet that it will never change — hence the
storage interface below.

### The storage interface

All persistence goes through one narrow interface, something like:

```
ProgressStore
  load(profileId)   -> Progress
  save(profileId, p) -> void
  listProfiles()    -> ProfileSummary[]
```

**One implementation to start: IndexedDB.** If cross-device sync is ever wanted, a second
implementation (Firestore is the path of least resistance) slots in behind the same interface and
nothing else in the app changes. Do not let storage concerns leak past this boundary — the moment
game code knows it is talking to IndexedDB, the option is gone.

IndexedDB rather than `localStorage`: the progress record is structured and will grow (per-word
history for two kids across thousands of words), `localStorage` is synchronous and string-only, and
the 5MB-ish quota is a real ceiling here. Use a thin wrapper (`idb-keyval` or similar) rather than
raw IndexedDB, which is a famously unpleasant API.

### Storage durability — the part that will bite

**Browsers evict script-writable storage.** Two mechanisms matter, and only one applies here today:

- **Safari's ITP** deletes local storage after 7 days without a visit. Not a concern on a Windows
  desktop, but it is why the PWA decision below is not purely cosmetic.
- **Storage-pressure eviction** applies everywhere including Chrome/Edge on Windows. Best-effort
  storage can be cleared when the disk fills.

Two mitigations, both cheap, both should be built:

1. **Call `navigator.storage.persist()`** on first run. It asks the browser to mark the origin's
   storage as persistent — exempt from pressure eviction. Chrome grants it based on engagement
   heuristics, and an installed PWA is one of the strongest signals. It can be refused; check the
   return value and don't assume.
2. **Export / import as a JSON file.** A button that downloads the whole progress record, and one
   that reads it back. This is the actual backup story and it is the only one that survives a
   reinstalled OS. It is also the manual sync path if a second device ever shows up before a real
   backend does.

### PWA — installable, offline

Ship a web app manifest and a service worker. Two payoffs: a real desktop shortcut and its own
window (which is how the kids should launch it, not by finding a bookmark), and full offline
operation.

**Do not precache the audio.** The word audio will run to tens of megabytes; precaching it makes
install slow and pointless. Precache the app shell and the word lists; cache audio on demand as
words are encountered.

### Running it locally

The kids should not need a dev server. Installing the PWA once gives them an offline app with a
desktop icon, which is strictly better than a terminal window they have to remember to open.

For development, `npm run dev` (Vite on :5473 — the port is claimed centrally across the sibling
projects, and the config refuses to start rather than drift to another number). If a
double-clickable local launch is ever wanted
anyway, a `start.cmd` that opens the browser and runs the dev server is a three-line file — but
treat it as a fallback, not the plan.

---

## The scheduler — Leitner boxes

Chosen over SM-2/FSRS deliberately. A real scheduler is more efficient; **Leitner is visible**, and
for children that is worth more. Boxes can be drawn on screen, and moving a word up a box is a
reward in itself. Efficiency is not the binding constraint when the hard part is getting them to
play at all.

### Boxes and intervals

| Box | Next review | Meaning |
|---|---|---|
| 1 | later this session | just missed, or brand new |
| 2 | 1 day | |
| 3 | 3 days | |
| 4 | 7 days | effectively known; timed from here on |
| 5 | 21 days | |
| 6 | retired | stops appearing; still counted in the readout |

Box 1's "later this session" means re-asked after roughly five other items — near enough to still
be learnable, far enough that it is recall rather than echo.

### Promotion and demotion

Correct → up one box. Incorrect → **down to box 1**.

For multiplication there is a third outcome: **correct but slow → stays put.** See "Multiplication
promotes on speed as well as correctness". Spelling has only the two.

Straight to box 1 rather than back one box is the classic Leitner rule and is the right default for
spelling, where a misspelling is a genuine gap rather than a slip. **Flagged as tunable**: if it
proves demoralising in practice, "back one box" is the gentler variant. Decide from observation, not
in advance.

### First-exposure fast-track — an already-known word costs one question

**A word answered correctly on its very first exposure goes straight to box 5, not box 2.**

Load-bearing, and easy to leave out. Without it, every already-known word has to be ground up through
the full 1→3→7-day ladder — eleven days minimum before it stops being asked — and a kid working
below their level would spend weeks re-proving vocabulary they already have. That would kill it.

With the fast-track, an already-known word costs about one question and never comes back. Only
genuinely unknown words enter the Leitner cycle. **This is what makes "no placement test" a viable
decision rather than a slow one**, and it is also what lets the introduction weighting afford the
occasional wasted probe into an easy grade.

It has a second role in the progression model: a first-exposure result is the *only* kind that
carries information about a grade, so the fast-track and the proficiency estimator read the same
event. Neither should be changed without checking the other.

**For multiplication the fast-track requires a quick answer as well as a right one** — a fact worked
out on first sight is not a fact already known, and the fast-track's whole justification is that it
is. This is the one deliberate split between the fast-track and the estimator, which still counts a
slow right answer as right; the reasoning is under "Multiplication promotes on speed as well as
correctness".

---

## Progression — a proficiency profile, not a ladder

**Levels are gone.** No bands, no units, no advancing, no unlocking. **Superseded 2026-08-08** by the
user's reframing, which is better and which dissolves rather than solves the problem the ladder kept
running into.

### The reframing

**The Leitner boxes already decide what to review.** Everything a kid has met is scheduled by its
box, and that machinery needs no concept of level at all. So the only question a progression system
actually has to answer is:

> **Which new words should enter the queue next?**

That is a much smaller question than "what level are they on", and it does not need the word list
carved into bands to answer it. Two prior designs — the probing frontier, then sequential bands
taught to completion — were both attempts to make a ladder produce that answer. The ladder was never
the requirement.

**Explicitly rejected: capping the word list to make progression tracking feasible.** That is putting
the measurement in front of the task (the user's phrase, and the right call). The ~120-word band cap
from the previous draft is dropped; the corpus should be as large as can be sourced. See "Costs" at
the end of this section — this is not free.

### Estimating proficiency per grade

Track, per child, an estimate of **the probability they would correctly spell a word they have never
seen before, at each grade level.** That is the quantity the whole system needs, and it is what the
display shows.

**Estimate from first-exposure results only** — the starting position, not a settled one.

The reasoning for it: once a word is in the box system, getting it right tells you about *that word's
rehearsal state*, not about underlying grade-N ability. Feeding review outcomes into the estimator
would make every grade drift toward 100% as words got learned, and the chart would report practice
history instead of ability while looking entirely plausible.

**The user's objection, 2026-08-08, and it is a real one:** learning words at a level may *transfer*
to unseen words at that level, because what is being learned is partly a generalisable pattern
(orthographic conventions, morphology, common roots) rather than a set of unrelated facts. If so,
true ability at a grade genuinely rises as words there are learned. But some words are simply
irregular and teach nothing beyond themselves, so transfer is at best partial. **Which of those
dominates is a pedagogical question nobody here knows the answer to** — see open question 9, where
it is parked for research rather than guessed at.

**One consequence is clear enough to build on now: the rating must keep moving, not converge.** A
conventional estimator of a *fixed* quantity shrinks its update size toward zero as data accumulates.
If ability at a grade genuinely rises with learning, that is exactly wrong — the estimator would lock
onto a stale value and the chart would go flat while the kid kept improving. Keep the update size
floored so the estimate tracks a moving target. This is the right call under either answer, since a
child's ability is not static regardless of why.

Note the estimate is self-consistently about *untried* words, which is the quantity needed for
deciding what to introduce.

#### The small-sample problem, and the way through

Early on there will be a handful of data points per grade, and a bar computed from three answers
must not look as authoritative as one computed from two hundred.

**Use one latent ability estimate plus per-grade difficulty, rather than twelve independent
counters.** An Elo-style rating is the pragmatic form: the child carries a rating, each grade carries
a difficulty, the predicted success probability is the logistic of the difference, and every
first-exposure answer nudges the rating by an amount proportional to how surprising it was. This is
essentially online Rasch estimation, and it has three properties that matter here:

- **Every answer informs every grade.** A miss at grade 7 lowers the whole curve, so grades with
  little direct data still get a sensible estimate.
- **The profile is monotone by construction** — higher grade, lower predicted success — which is
  almost always true and is exactly the prior worth encoding.
- **It is online.** No batch fitting, no history replay, one number to store.

**Allow per-grade deviation from the pooled curve only as evidence accumulates.** A kid can be
genuinely non-monotone — strong on technical vocabulary, weak on common irregulars — and a pure
single-parameter model cannot express that. The principled version is hierarchical shrinkage: each
grade gets a residual that starts pinned at zero and is allowed to move as its own sample grows.

**Built that way directly**, rather than pooled-first with residuals added later as an increment.
Shrinkage makes the staging unnecessary: a grade's residual is multiplied by how much of its own
evidence exists, so with no samples it contributes exactly nothing and the model *is* the pooled one.
There is no second version to write. A slow decay pulls each residual back toward zero as well,
which is what stops the shared ability and the per-grade offsets from drifting into an
indistinguishable pair — they are otherwise not separately identifiable.

**Track uncertainty and show it.** A grade with few samples should render faded or with a visible
interval. A confident-looking bar built from nothing is the same class of error as a diagnostic that
cannot distinguish its outcomes.

#### What the floored update actually costs — measured, 2026-08-08

Building it surfaced a consequence of the floor that was not obvious when the floor was decided: **a
filter that never stops moving never stops wobbling.** Its resting spread is `sqrt(step / 2I)`
logits, where `I` is the information one answer carries (about 0.2 near the operating point). That is
a permanent noise floor on the estimate, and it is the price of tracking a rising ability.

Measured against simulated children over thirty seeds, an update floor of 0.12 left the estimate
wandering by up to half a logit even after six hundred answers — enough to shift the introduction
zone by a whole grade between sessions for no reason. **The floor is now 0.05**, which cuts the
wobble to about 0.35 logits while still crossing two logits of genuine improvement in a few hundred
first exposures. Both ends of that trade are real: raise it and the chart is visibly noisy week to
week, lower it and a child's actual progress takes a term to appear.

**The reported interval has to include that wobble, not just the sample count.** Otherwise the bars
tighten with experience while the value underneath them keeps jumping around — a bar that looks
certain and is not. So the interval is the wider of two things: ordinary lack of data early on, and
the filter's own restlessness thereafter. It has a floor it never goes below, which is correct.

If the chart still reads as jittery in practice, the remedy is to display a smoothed ability
alongside the fast one used for updating. Not built: the chart and the introduction weighting must
read the *same* number, and smoothing the number that feeds back into item selection is a change
worth making deliberately rather than as a display tweak.

### Choosing where new words come from

Weight each grade by **how much value a new word from it would have**, and sample the introduction
pool from that distribution.

The weight is a **peaked function of the estimated success probability** — near zero where the kid
is already proficient (nothing left to teach) and near zero where they are far out of their depth
(nothing but frustration), with the mass concentrated where they are actually learning. A Gaussian
bump in probability space is enough: one parameter for where the peak sits, one for how wide it is.

#### Where the peak belongs, and why it is not 50%

Two pressures point in opposite directions, and the target is the compromise:

- **Learning value peaks at a low success rate.** A word answered correctly on first exposure teaches
  nothing — the fast-track retires it immediately. Only words the kid gets *wrong* enter the Leitner
  cycle and get learned. Pure information-efficiency would introduce words they will almost certainly
  miss.
- **Morale peaks at a high success rate.** A stream of failures is how a kid stops playing.

**Start the target around 70% predicted success** and expect to tune it. High enough that most of a
session feels like competence, low enough that roughly one introduction in three is a word they
actually needed. This is a knob, not a finding — it should be revisited after watching them play.

**The width of the bump has to be narrower than it first looks**, and the reason is worth recording
because it is easy to get wrong twice. The bump is measured in *probability*, but the logistic is
flat near its ends, so several grades a child has effectively mastered all pile up together at 85-90%
predicted success. At a width of 0.15 they collectively took about a fifth of all introductions. At
0.12 that tail is small without vanishing — and it should not vanish, because the fast-track makes a
probe into an easy grade cost one question, which is exactly what buys the occasional cheap check
that a grade is still solid.

### How many new words — a separate question

Keep **volume** and **mix** apart. The weighting above decides *where* new words come from; it should
not also decide *how many*.

**Gate introductions on unfinished business: count the words currently sitting in boxes 1-2, and
introduce new ones only while that count is below a ceiling.** A kid with thirty words churning in
the low boxes does not need more; they need to finish those. Without this governor a run of misses
at the frontier compounds — misses put words in box 1, and a system that keeps introducing regardless
buries them.

**The ceiling is 15 to start with.** A guess of the same kind as the 70% target, and it will show
itself wrong in an obvious direction: too low and sessions run out of new material and turn into pure
drill; too high and the kid is drowning in half-learned words.

**Amended 2026-12-12: over the ceiling, only *easy* new items come in**, rather than none. The first
failure mode above is exactly what happened — one child's sessions became pure drill on sixteen facts
he could not do, with 31 trivial facts never asked. And the pile itself is no longer all asked at
once: only five stuck items are worked on per session. See "Rewarding learning, not just being
right".

#### A second gate, found by building it — 2026-08-08

The ceiling turned out not to be enough on its own, and the reason is worth recording because it is
invisible on paper.

A missed item goes back into the running session *about five questions later*. With introductions
gated only on the ceiling, a session that starts from nothing introduces one item, the child misses
it, and "five questions later" in a queue holding nothing means **immediately** — the same fact,
straight back, which is echo rather than recall and is precisely what box 1 is defined to avoid.

So the session keeps a small buffer of upcoming questions topped up — one more than the reinsert gap
— and introduces to fill it. That guarantees there is always something to put between an item and
its repeat.

It is a *tighter* gate than the ceiling, and it binds in the case that matters: a child getting
everything wrong ends up cycling around six unknowns instead of being handed fifteen. The ceiling
still binds when reviews are plentiful. Both are wanted; neither replaces the other.

**Consequence, also found by building it: introductions run ahead of the child, so a session that
ends mid-queue leaves items that were introduced and never actually asked.** Left in the record they
are phantoms — they count as met, they show in the readout as "just learning", and they count toward
the low-box total, so the governor throttles introductions because of material the child has never
seen. They are therefore **dropped when the session closes**, restoring the invariant the rest of
the system assumes: an item in the record is one the child has actually met. Nothing is lost — they
go back to being unseen and can come round again next time.

### The kid's difficulty control

The user asked for a way for the kids to say they want harder or easier words. **This maps to exactly
one thing: it shifts the target success rate.** Lower target, harder words.

Elegant because it makes the control genuinely meaningful rather than cosmetic, and because it needs
no new machinery. **Label it "harder"/"easier", never expose the number** — the direction is
inverted (a *lower* success target means *harder* words) and that is a guaranteed source of
confusion.

### The display

A **bar chart across grade levels, showing estimated probability of getting a new word right.** The
user's suggestion, and it is the natural readout for the model above — the thing the system computes
is the thing the kid sees, with no translation layer.

Two additions worth building:

- **Render uncertainty**, per the estimator note above.
- **Mark the zone new words are currently coming from.** Then the chart shows both what they know and
  where the game is working, which makes the difficulty control legible — move the slider, watch the
  highlighted zone shift.

**One thing the ladder had and this does not: a discrete moment of celebration.** "You unlocked Grade
5!" has no equivalent when nothing unlocks. Replace it with milestones fired off the chart — a grade
crossing 80%, a personal best — rather than letting the reward disappear.

**A small down-payment on that is built**: a random silly emoji on a correct answer, behind a toggle
in the question screen's header. It is decoration and touches nothing — not scheduling, not scoring,
not the record. Two details are deliberate. The emoji are absurd rather than congratulatory, because
a rocket and a party popper get old by the twentieth question while a hedgehog is still faintly funny
at the hundredth — the joke is the randomness, not the praise. And the same one never appears twice
running, since a repeat reads as a broken feature rather than a coincidence.

The preference is per child, in `localStorage` rather than the record: it is a display setting, it
means nothing on another device, and it should not travel in a backup. Per child rather than global
because two children share the machine and one of them turning it off should not turn it off for the
other.

The toggle deliberately **does not re-render the screen** — in the spelling game that would restart
the question and say the word again from the top — and it hands focus straight back to the answer
box, which is the mistake this project has already made twice.

### The parade — collecting them over a session

**Added 2026-08-12 at the user's request**, and it is the down-payment growing into something closer
to what the ladder used to provide. Every right answer's emoji is kept for the rest of the session,
and each new one throws a parade: it bounces into the feedback card exactly as before, then swoops
down to the left edge of the screen and leads everything won so far across and off the right side.

**A haul, not a set.** Repeats are kept — two octopuses are two right answers, and collapsing them
would make a good session look shorter than it was. It is session-scoped and never persisted: the
collection is the fun of one sitting, and a parade resuming from last Tuesday would be a different
and stranger feature.

Why it works now and would not have a week ago: the feedback card **waits for a keypress**. When a
right answer vanished after half a second there was nowhere to put a three-second parade. That
change paid for this one.

Details that were decisions:

- **The newest emoji leads.** The line travels rightward, so the leader is the rightmost, which
  means the row is laid out oldest-first and shifted left by exactly the run behind the leader. That
  arithmetic is the one part that decides whether the parade actually crosses the screen, so it is
  pulled out as a pure function and tested without a browser.
- **It marches low**, at about three-quarters of the way down, so it never crosses the answer the
  child is reading.
- **The emoji comes home.** It flies out of the card and the space is held open, then it fades back
  in when the parade is over. The first build left the card with a hole in it, which reads as the
  prize being taken away rather than taken for a lap.
- **Longer lines take longer, within bounds.** Between 1.6 and 7 seconds, so a first win does not
  crawl and a fiftieth does not hold the screen hostage. Pressing Next cancels whatever is crossing:
  a parade belongs to the answer it was celebrating.
- **The whole sequence is declared up front** rather than starting the march when the swoop's
  `finish` event arrives. Animation events are delivered on a rendering frame, so anywhere frames
  stop — a backgrounded tab — the flight would land and the march would never begin. Handing the
  browser the entire timeline removes the moment where the effect depends on a callback arriving.
- **Reduced motion means no parade at all**, not a smaller one. A screen-crossing line of emoji is
  exactly what that setting is asking not to see; the bounce in the card is already suppressed by
  the same query, so what is left is a still emoji, which is the honest answer.

### Costs of dropping the cap

Stated plainly, because the previous draft claimed the opposite as a benefit:

- **The corpus goes back to thousands of words**, not ~1,100. Audio returns to roughly 60MB, and the
  licensing research covers the full lists rather than a subset.
- **Grade labels are still required** — the chart and the weighting are both indexed by grade. So the
  sourcing work is unchanged in kind, only larger.

One genuine improvement, though: **label noise at the seams stops mattering.** The ladder was brittle
at band boundaries because progression gated on them. Here a mislabelled word slightly perturbs one
estimate and nothing else. A later refinement, if the data ever justifies it, is letting the Elo
learn per-word difficulty and correct the published labels — plausible over a year with two kids,
not a plan.

### Multiplication is exempt from the *ladder*, not from the weighting

**Load the whole table to 12 at once and let Leitner handle it.** There are no bands to climb and
nothing to unlock: all 78 facts are eligible from the first session, and the volume governor is what
stops them all landing in box 1 at once.

**Amended 2026-08-08, when the game was built.** The original wording said multiplication needed no
introduction policy at all, on the grounds that building one for 78 facts would be machinery in
search of a problem. That was about *building* it. The weighting already exists and is generic over
bands, so the real choice at build time was between using it and inventing a second, worse ordering
for picking which unseen fact comes next. It is used. Two reasons: a fixed order would have to be
either arbitrary (12×12 before 2×3 for a struggling child) or a hand-made easy-to-hard sequence,
which is a ladder by another name; and the harder/easier control is defined as a shift in the target
success rate, so without the weighting that control would do nothing at all in this game.

Same reasoning as the estimator being shared between the two subjects: writing it twice would have
been duplication, not separation.

**`a×b` and `b×a` are the same fact for scheduling**, presented in both orders. 1-12 is 144 ordered
pairs but only 78 distinct facts, and treating them separately doubles the deck for no learning gain.

**Corrected 2026-08-08**: this said 91 of 169, which is the count for 0-12. The 0s are not drilled
and there is no 0s bar on the chart, so the range starts at 1 and the deck is 78.

**Track proficiency by times table — 1s, 2s, 3s … 12s.** *(For what the child sees, replaced
2026-12-12 by a grid of all 78 facts — see "Progress the child can see". The per-table estimate is
still kept and still drives introductions; it is just not the display, not least because it stops
moving once every fact has been met.)* Twelve bars, parallel to the spelling grade
chart, so the two games' progress displays read as siblings. A fact belongs to two tables (7×8 counts
toward both the 7s and the 8s); count it in both for the chart, keep it single for scheduling.

**As built, the two subjects do share the estimator.** The earlier note that they should share
"nothing else" beyond scheduler, store and session shell has been relaxed: the estimator turned out
to be generic over a set of *bands* with per-band difficulties, and school grades and times tables
are both just band sets. Two instances, two difficulty tables, one piece of code. Writing it twice
would have been duplication, not separation.

**A first-exposure result is credited to the larger factor's table.** The estimator takes one band
per event and a fact spans two, so 7×8 informs the 8s — the harder of the two is the one the child
was actually up against. The chart's *counts* still show the fact under both tables.

The starting difficulty prior for the tables is the conventional ordering — 1s, 2s, 5s and 10s nearly
free, 6s through 9s and the 12s where children stall. It is not derived from these children, and the
per-band residuals exist to correct it.

For the 8th grader this is likely all fluent already, so the fast-track will clear it quickly and the
real value is the **timed fluency** mode rather than learning. If the subject is exhausted, the
natural extensions are squares past 12, or division facts as the inverse.

### Spelling word lists — resolved 2026-08-08

**The finding that decides everything: no grade-labelled spelling list can be licensed, because the
grade labelling is exactly what publishers sell.** New Jersey publishes no statewide word list; the
NJSLS-ELA define *skills* per grade ("recognize and read grade-appropriate irregularly spelled
words", "spell grade-appropriate words correctly") and leave the words to districts. Common Core
does the same by design. The only words the standards enumerate are ten kindergarten examples. So
districts adopt a commercial program — in New Jersey overwhelmingly Wilson Fundations, copyrighted —
and every graded list that exists is somebody's product.

#### What was checked, and what it said

- **Scripps "Words of the Champions"** — **cannot use.** No permission grant in the PDF's front
  matter or on the study-list page, which carries only "© The E.W. Scripps Company. All rights
  reserved." It is not even freely downloadable: teachers at enrolled schools log in, everyone else
  buys the book. Under *Feist* (1991) the individual words are unprotectable facts, but the
  **selection** of 4,000 words out of Merriam-Webster Unabridged and their sorting into three tiers
  is the original selection-and-arrangement that carries a thin compilation copyright — and copying
  the list whole is the central case that thin right covers.
- **Fry's 1000 Instant Words** — **cannot use.** A modern published work, most cited from Fry's 1996
  book, with no permissive terms. Ubiquitous photocopying in schools is tolerance, not a licence,
  and a PDF hosted by a school district licenses nothing. If high-frequency words are wanted, derive
  a ranking from a licensed frequency source instead of copying Fry's.
- **Dolch (1936)** — **low risk, but not verified.** Universally treated as public domain; no
  renewal record found either way, and a renewed 1936 work runs to 2031. 220 words chosen by raw
  frequency is about as thin as a compilation claim gets, so the practical risk is small. Recorded
  as low-risk-unverified rather than public domain, because those are not the same claim.
- **SCOWL / English Speller Database** — **usable.** MIT-like: "Permission to use, copy, modify,
  distribute and sell these word lists... for any purpose is hereby granted without fee", conditional
  on preserving copyright notices. Some bundled components add conditions (the UK Advanced Cryptics
  Dictionary requires its notice verbatim; WordNet requires its notices kept), so it needs a bundled
  notices file — which the audio pipeline was already going to generate.
- **SUBTLEX-US** word frequencies — **usable**, CC-BY-SA.
- **Kuperman et al. age-of-acquisition norms** — usable (CC-BY-4.0 via NoRaRe) but **rejected as the
  difficulty signal.** Raters were asked for the age they would have *understood* a word "if somebody
  had used it in front of you, EVEN IF YOU DID NOT use, read or write it at the time." That is
  receptive spoken vocabulary, which is close to the worst-matched signal available for a game about
  typing words correctly. The user caught this; it is recorded because it is an easy mistake to make
  twice.

#### The seed list, and why its provenance cannot be taken on trust

A K-8 bank of ~1,145 words exists from an earlier session, built against the NJSLS skill progression:
Dolch for K-3, and for grades 4-8 sets organised around what the standards name at each grade —
homophones, `-tion`/`-sion`, irregular plurals, prefixes and suffixes, Greek and Latin roots,
academic vocabulary, and frequently-misspelled words. Its metadata states that grades 4-8 are "not a
transcription of any published or copyrighted spelling program."

**That claim is self-reported by the session that produced the words, and was audited 2026-08-08
rather than believed.** What the audit found:

- **Nothing was transcribed from a document.** That session had no outbound network — every fetch
  failed — so every word came out of the model's memory.
- **The Dolch sets corroborate that**: near-verbatim but with real errors (`giving` where Dolch has
  `going`; `left`, `goat`, `woman`, `women` dropped). Transcription would be exact; recall produces
  exactly this pattern.
- **Scripps is ruled out specifically.** Overlap with the 2024 *Words of the Champions* text is low
  and *falls* as grade rises — 3-20% across grades 5-8 — the opposite of what lifting from Scripps
  would produce, since its hard end is where those grades would have come from.
- **But none of that establishes independent creation.** A model can reproduce a memorised list, and
  the sources that would matter most — Fundations, Wonders, Words Their Way, Sitton — are paywalled.
  The same fact that makes them unusable makes them unverifiable. This is weak evidence of absence.

**The exposure is narrower than the whole file, though.** Homophones, irregular plurals,
`-tion`/`-sion` and root families are closed classes fixed by the *category*, not by editorial
judgement — any competent homophone list is nearly the same list, because that is the language, and
under *Feist* there is essentially nothing protectable to copy. Genuine selection judgement lives
only in "academic vocabulary" and "frequently misspelled": about 400 of the 1,145 words. That is
where residual risk actually sits.

**Two defects found in the same audit, unrelated to licensing.** No misspellings — all 1,145 are real
words, which is the check that most needed passing for a spelling teacher. But **32 words appear in
two grades at once** (`their` in both grade-2 Dolch and grade-4 homophones; `contradict` in grades 6
and 8), which the scheduler cannot accept: an item is keyed by its word and the estimator takes
exactly one band per first exposure, so duplicates need a resolution rule before import. And since
the Dolch portion demonstrably contains recall errors, the 4-8 portion should be assumed to carry
comparable slips — real words placed in the wrong grade.

#### The decision — user's call, 2026-08-08

**Ship the seed list, with its errors fixed. Generating more words is a later feature, not a
precondition.**

The residual risk is small and the alternative was disproportionate: individual words are not
protectable, most of the file is closed-class categories where there is nothing to copy, and the
judgement-heavy remainder is a few hundred words in a private family game. Blocking a working
spelling game on a corpus-generation pipeline would be putting the measurement in front of the task
— the same error the word-list cap made, rejected for the same reason.

**What the generation pipeline would have been, kept because it is the growth path** (see open
question 11): vocabulary drawn from SCOWL so every word traces to a licensed source; the
closed-class sets regenerated mechanically — homophones from a pronunciation dictionary (same
phonemes, different spelling), `-tion`/`-sion` by suffix match, irregular plurals from morphology;
grade and difficulty from our own formula over frequency and computed **orthographic irregularity**,
which is what makes `colonel` and `receipt` hard for children who know both words perfectly well and
is the thing every comprehension-based norm misses. That last idea is the valuable one and should
survive whatever else changes.

#### What "with its errors fixed" means, concretely

- **The 32 duplicate words must be resolved before import.** The scheduler keys an item by its word
  and the estimator takes exactly one band per first exposure, so a word in two grades has no valid
  interpretation. **Rule: the higher grade wins.** A word placed in a later grade is there because
  someone judged it hard enough to warrant it, and that judgement is spelling-specific — `their` is a
  grade-2 *reading* sight word and a grade-4 *spelling* problem, and `children`, `feet`, `men` and
  `sheep` are all easy to read and hard to spell.
- **The Dolch recall errors need correcting against a second source**, not against the single
  reference used in the audit. `giving` should almost certainly be `going`, and `left`, `goat`,
  `woman` and `women` appear to be missing — but `good-bye` may well be legitimate, and "fixing"
  something already correct is its own error.
- **Grade misplacement in 4-8 cannot be verified**, since there is no reference to check against.
  What *can* be done cheaply is a frequency sanity pass: flag any word whose corpus frequency is
  wildly out of line with its assigned grade — a very common word sitting at grade 8, a rare one at
  grade 4. That catches gross misplacement without pretending to validate the rest.

#### What will run out first

- **There is no headroom above grade 8**, and the older child is *in* grade 8. That gap will be felt
  before any other.
- **~830 words across grades 4-8 is a few months of regular play, not a year.** The fast-track
  retires an already-known word after one question, which is what makes the list feel generous at
  first and is also what empties it: most of what either child already knows is gone in a couple of
  sessions. Exhaustion is not a failure — reviews continue and the "nothing to practise right now"
  screen already exists — but it is when the generation work stops being optional.

The remaining gaps are the build work:

- **Only ~830 words sit in grades 4-8**, which is the range that matters for a 6th and 8th grader.
  The K-3 portion is Dolch *reading* sight words (`the`, `said`, `look`) — the fast-track will clear
  those in a session or two, which is correct behaviour but leaves the effective corpus small against
  a design that dropped a word cap specifically to get thousands.
- **It stops at grade 8**, so the older child has no headroom. The design calls for reach into early
  high school.
- **The grade assignments are one model's judgement and are unvalidated.** This matters far less than
  it would have under the old ladder: a mislabelled word now perturbs one estimate slightly, and the
  per-band residuals exist to correct a systematically wrong prior.

**How to grow it: use the written list as calibration anchors for a computed difficulty model.** The
curated words give grade-anchored points; frequency (SCOWL, or SUBTLEX if share-alike is acceptable)
plus computed orthographic irregularity — how unpredictable a word's spelling is from its sound, from
a pronunciation dictionary — can then place thousands more words on the same scale, and extend it
past grade 8. That marries the two halves honestly: the anchor comes from human judgement about
grades, the reach comes from computation, and neither copies anyone's list.

**What the chart may honestly claim.** The grade labels mean "organised around the skills New Jersey
names at that grade", not "New Jersey expects a sixth-grader to spell this" — nobody publishes the
latter in usable form. The distinction belongs somewhere in the app, because the chart is what gets
read to answer "is she behind?", and a bar labelled *Grade 6* that corresponds to no real grade-6
expectation is the same class of error as a diagnostic that cannot distinguish its outcomes.

**Note the split that remains:** the code's licence is not the data's licence. MIT code, CC-BY-SA
audio, and a word list that is ours except for the Dolch portion — each labelled.

---

## Timed and untimed — what the data actually support

The parent asked for a mix so that spelling ability can be told apart from recall speed and typing
speed. An earlier draft proposed decomposing an answer into *latency to first keystroke* (retrieval)
and *characters per minute thereafter* (typing).

**That decomposition was wrong and is dropped** — the user's objection, 2026-08-08: a fast first
letter followed by a slow finish is just as likely to mean the first letter was obvious and the rest
was not. The pause that reveals ignorance is usually *inside* the word, not before it. Splitting at
the first keystroke assumes retrieval completes before typing begins, and for spelling it plainly
does not.

So: **record what is observed, and infer nothing.** Did they get it right, and how long did it take.

### Correctness schedules; time is only reported

**Amended 2026-08-10 for multiplication only** — see "Multiplication promotes on speed as well as
correctness" below. Everything in this subsection still holds for spelling, which is the subject it
was written about.

**Time never feeds the scheduler.** A word moves between boxes on whether it was spelled correctly
and on nothing else. Elapsed time is a *reported metric* — shown to the kid, trended across sessions
— with no influence on what gets asked next. That keeps a motor-skill problem out of the learning
signal, and it is simpler than the asymmetric rule it replaces.

One rule survives from that draft: **a timed miss does not demote.** Time pressure produces errors
on words a kid genuinely knows, so a wrong answer against the clock is not evidence of a gap. Only
untimed results push a word down.

### Store the keystroke timeline anyway

Capturing per-keystroke timestamps costs nothing — the input events are already there — and storing
them keeps every later analysis open. If the interval *shape* turns out to be informative (the
plausible version: median interval as typing rate, longest pause as where they hesitated, wherever
in the word that falls), it can be computed later from data already collected.

**The asymmetry that justifies it: timings not recorded cannot be recovered, and timings recorded
but unused cost a few bytes.** Build no inference on top of them until there is a reason. This is
storage, not a feature.

### Typing speed as a goal

Typing practice is a wanted outcome, so it needs a number the kid can watch go up. Use **correct
characters per minute across a whole session**, not anything per-word — it is what typing tutors
use, it is robust to one slow word, and it requires no separation of retrieval from typing.

**Built, and only for spelling.** The session engine takes it as a per-subject switch: a two-digit
product says nothing about typing, and pooling multiplication in would drag the rate toward
meaninglessness. Only *correct* answers count, since a misspelling's length says nothing about typing
speed and counting attempts would reward typing gibberish quickly.

**Words asked with a sentence are left out too** (2026-12-12). The child reads the sentence before
typing, and that reading time would land in the figure — on what are mostly two-to-five-letter words,
where a second of reading swamps the typing. The engine takes this as an optional per-item test
alongside the per-subject switch.

**The clock starts when the word has finished being spoken**, not when it starts. Timing from the
start would fold the synthesiser's speaking rate into the child's typing speed, and a slower voice
would read as a slower typist.

**But the answer box takes focus immediately, and that distinction cost a bug.** The first build tied
focus to the same moment as the clock, so anything typed before the synthesiser reported finishing
went nowhere — reported from real use as losing the first letter of a word. Nobody waits for a voice
to stop before spelling a word they recognised on the first syllable. The same mistake was in the
repeat button, which took focus on click and only handed it back once the repeat had finished.

The rule that resolves it: **focus at once, start the clock at the end of the word — unless they have
already started typing, in which case leave it alone.** Rebasing the clock under someone mid-word
would credit them with letters typed before the clock existed.

### Which mode when

**The timing mode follows the box.** Low-box words (still being learned) are asked untimed; box 4+
words (effectively known) are asked timed as a fluency check. Plus an explicit "speed round" the kid
can choose. The clock lands only on words where speed is the remaining thing to improve, with no
mode switch anyone has to think about.

**Never show a clock in untimed mode**, and don't score against time invisibly either.

One confound to stay alert to: for the younger kid, spelling accuracy will be entangled with typing
ability regardless of mode. If that shows up, letter tiles or a click-to-build input is the remedy
for the easiest words.

### Multiplication promotes on speed as well as correctness

**Decided 2026-08-10, at the user's direction.** The two subjects want different things from the
clock, and the rule above — time is reported and never scheduled on — was written about spelling.

**A times-table fact is only learned when it is *recalled*.** A child who arrives at 7×8 by counting
up in sevens has answered correctly and has not memorised anything; the whole point of drilling the
tables is to replace that computation with retrieval. So for multiplication, and only for
multiplication:

> **A correct answer moves the fact up a box only if it was quick. A correct-but-slow answer holds
> the fact exactly where it is.**

Three consequences worth stating separately, because each is a decision:

- **It is a hold, not a demotion.** Nothing was answered wrongly, so nothing goes down. The fact
  keeps its box and comes round again on that box's own interval — the same shape as the existing
  "a timed miss does not demote" rule, arrived at from the other direction.
- **It withholds the first-exposure fast-track.** A slow first answer holds the item at box 1, which
  is where a new item already sits, so a fact worked out on first sight starts the ladder instead of
  skipping it. This is the one place the change has real reach: the fast-track is what makes "no
  placement test" viable, and it now requires fluency rather than mere correctness. That is the
  intent — for an 8th grader who genuinely knows the tables, quick answers still clear the deck in
  one pass, and for one who is still computing, the deck was never actually clear.
- **The estimator is untouched.** A slow right answer is still recorded as *right* for the
  proficiency chart, which answers "would this child get an unseen fact correct" — a question about
  correctness. Speed governs the box; it does not govern the chart. This is the one place the
  fast-track and the estimator, which DESIGN.md otherwise insists read the same event, deliberately
  read it differently.

**It is still not scored invisibly.** The rule above — never show a clock in untimed mode, and never
score against time silently — survives, and is satisfied *after* the answer rather than during it. A
slow right answer carries the time and what to do about it, and the card waits for a keypress like
every other, so there is as long to read it as they want. No ticking clock is added to the low
boxes: a timer running on a fact a child
is still learning applies pressure exactly where it does the most damage, and the box-4+ clock
already covers the case where speed is the only thing left to improve.

**Praise and a target, never a complaint.** Set 2026-08-10 at the user's direction, replacing a first
draft that opened with "A bit slow". The wording is:

> **Nice work — 4.1s. Now try to learn it by heart, so next time it comes straight off.**

The child did the harder thing — they got there — and the useful instruction is the goal, not a
fault. The elapsed time stays, as a plain fact rather than a verdict: it is what keeps the hold from
being invisible, and it is the only signal of how close they were. The word "slow" does not appear
anywhere on the screen.

**The emoji still fires.** They were right, and the reward is for being right. Withholding it would
turn a hold into a punishment, which is not what a hold is.

#### Where the line is

Not a flat number: `3500ms + 700ms per digit of the product after the first`. So 2×3 allows 3.5s,
7×8 allows 4.2s, 12×12 allows 4.9s.

**Raised from 2.5s to 3.5s on 2026-12-12**, the user's call ("at least 3 seconds"), with the number
set from four months of real play in the example export. The guess below was wrong in exactly the
direction it warned about:

- **At 2.5s, only half of the right answers on facts nobody counts up to counted as remembered** —
  2 × 4, 10 × 6, 5 × 5: 53% for one child, 49% for the other. The other half were held back a box and
  told to learn by heart a fact they plainly knew.
- **The time goes on starting, not typing.** About 1.9s to the first keystroke even on single-digit
  facts asked against the clock, 2.3-3.4s on two-digit ones; then 0.3-0.4s per further digit. The
  per-digit allowance was already generous; the base was what misjudged.
- **3.5s is the knee.** Share of right answers counted as remembered, easy facts against the hard
  middle (both numbers from 6-9 and 12):

  | Base | Child A easy / hard | Child B easy / hard |
  |---|---|---|
  | 2.5s | 53% / 25% | 49% / 18% |
  | 3.0s | 71% / 40% | 66% / 27% |
  | 3.5s | 85% / 46% | 76% / 39% |
  | 4.0s | 87% / 59% | 77% / 50% |

  From 3.5s to 4.0s the easy facts gain a point or two and the hard ones a dozen: that is worked-out
  answers starting to get through, which is what the limit is for. The easy-fact answers still over
  3.5s are mostly very long pauses — a child looking away, not a limit in the wrong place.

The younger child is markedly slower to the first keystroke (3.4s against 2.7s on two-digit facts).
A limit fitted to each child's own speed on easy facts would be fairer still; not built, until 3.5s
has been seen in play.

The per-digit part is an allowance for typing, not for thinking. A flat limit would quietly penalise
the large products — three digits to type where the small facts need one — and on a child's keyboard
that is most of a second of pure motor work. Scaling it keeps the limit measuring memory rather than
hand speed, which is the same reason multiplication is excluded from the typing-speed measure
entirely.

**Both numbers are guesses and both are knobs**, deliberately generous. The failure mode of a limit
set too tight is a child who *does* know the fact watching it refuse to move up, and that is the kind
of thing that makes someone stop playing. Being too loose costs a few extra reviews.

**Not applied to spelling**, and it should not be. A slow speller may simply be a slow typist — that
is precisely the motor-skill confound the original rule exists to keep out of the learning signal,
and spelling has no equivalent of "recall versus compute" that speed cleanly separates.

---

## Rewarding learning, not just being right

**Built 2026-12-12, at the user's direction**, after reading four months of real play out of an
exported backup (`examples/`, names replaced). The user's observation from watching the younger
child: *he isn't pausing to try to learn the fact, just going on to the next one.* The records
agreed, and showed the game paying for exactly that.

### What the records showed

Measured on the **first try of each day** — later tries the same day come straight after being shown
the answer and test short-term memory, not learning.

- **The game rewarded skipping.** Half of one child's wrong times-tables answers (111 of 230) were
  blank, 62 entered in under three seconds. A blank showed the answer, the fact came back five
  questions later, the child copied it from short-term memory, and that copy was marked right, won
  an emoji, scored a point and moved the fact up a box. Skip, glance, copy, collect.
- **Sessions were mostly failure.** All sixteen stuck facts came up every session, each coming back
  after every miss: sessions of 20 right in 60. The volume governor had shut off new material, so 31
  of the 78 facts — many trivial — had never been asked.
- **The other child's misses were tangled facts, not unknown ones.** Half of all wrong answers (102
  of 194) were another fact's product from the same table: 6 × 7 answered 54 eleven times, 11 × 12
  answered 121 ten times. Some facts got *worse* with drilling: 6 × 7 was right its first three
  days and wrong on 13 of the next 16.
- **Learning happens, slowly, word by word.** A word missed is usually missed again the next day
  (27 of 40, 22 of 37 for the two children), and right later the same session. It typically takes
  three to six separate sessions to stick. The younger child's stubborn misspellings were rules,
  not slips — a silent e added (*alwayse*, *owne*), long o as "ou" (*hould*, *thouse*).

### The feedback card

**A miss ends with the child copying the answer.** The card shows the answer; a box asks for it; the
box replaces the Next button, and typing the answer is how the card is left. Only the answer — the
product or the word — never the whole problem: the user's worry was that copying out "6 × 7 = 42"
would feel like a punishment, and a few keystrokes is a learning step where a sentence is a chore.
This is "copy, cover, compare", a standard intervention for both times tables and spelling with
children who struggle. A message alone was rejected: a child who presses Enter past the answer will
press Enter past a message. The copy takes away the shortcut's payoff — skipping is no longer quicker
than trying — without being a penalty.

**Separate lines for what was said and what is right** — the user's call, after "48 is 6 × 8, 7 × 8
is 56" on one line proved hard to parse:

- Times tables: a small line with what they said — and when it is another fact's answer, which fact
  ("48 is 6 × 8") — then the right fact on its own large line. Only a fact sharing a factor is
  named, since that is the confusion; when two fit, the one whose other number is nearer.
- Spelling: what they typed **above** the word, letters lined up in columns, the difference marked —
  wrong or extra letters struck through, a missing letter a dotted gap, the letters to learn
  highlighted. Stacked rather than side by side so the eye runs straight down to the wrong letter.
  The alignment makes a swap cost more than one added or dropped letter and less than two, so a
  single wrong letter is one swapped column (*bitter*/*better*) but shared letters stay lined up
  (*bye*/*buy* is a missing u and an extra e, not two wrong letters).

**Three moments get words, from rotating sets that never repeat twice running.** The user asked for
them encouraging and sometimes funny, "we want a kid to want to read it". The tone is dry rather
than cute: these are an 11- and a 13-year-old, and the emoji were made absurd rather than
congratulatory for the same reason.

- **A miss** — above the copy box: "Copy it in. Your fingers are taking notes."
- **Right, but only just shown it** (a miss coming back in the same session): "Got it. Next time's
  the real test." **No emoji, and it does not count in the score** at the top or at the end. Today
  that copy was rewarded exactly like real recall; that was the loop.
- **Learned** — missed in an earlier session, right first time now: "You kept at this one for 7
  sessions. It paid off." The emoji goes here. The session count is in the message because it
  praises persistence, which is the behaviour worth rewarding. "You missed this one in N sessions"
  is spelling only: in times tables a session of practice can be a right answer that was too slow.

The times-tables "right but slow" sentence (2026-08-10) is unchanged and takes precedence: it
already explains why the fact did not move.

### Learned, defined

**Not answered well in one session, then right first time in a later one.** "Not well" is a miss, or
for times tables a right answer too slow to count as remembered. Sessions, not days — the user's
correction: "days" read as elapsed time, and *always* took four weeks. A session counts once however
often the item is missed in it. A miss against the clock does not count, for the same reason it does
not demote. A re-ask in the same session never counts.

Each item keeps a small record — sessions practised since it last stuck, when it first stuck, and
how many sessions that took — in a new `learning` field per subject. A word forgotten and relearned
is still one word learned; its practice count starts again, so the message for the relearning tells
the truth about that time.

**Records from before this had their learning rebuilt once from the attempt archive**, sessions
recovered from twenty-minute gaps in the timestamps. Complete for a child whose history fits in the
500-answer window, partial otherwise; the field's presence, even empty, marks it as done. Checked
against the analysis it replaces: the rebuild finds the same 32 learned words for one child and the
same seven sessions for *always*.

### The session: a few stuck items at a time, with easy questions between

Changes to the engine, each answering one of the findings:

- **At most five items still being learned (`LEARNING_SET`) are worked on per session.** The rest
  wait until one of these has stuck. Chosen to keep working on the same few — furthest along first,
  then most practised — rather than rotating through the pile.
- **At least two other questions between two hard ones (`KNOWN_BETWEEN`), when there is anything
  else to ask:** what is due, then new items, then **breathers** — known items (box 4 and up) asked
  early, untimed. A breather answered right changes nothing, since promoting it on an early answer
  would retire it ahead of its interval; answered wrong it is a real miss. Breathers never extend a
  session, they only space it. This is incremental rehearsal, the standard method for drilling facts
  a child does not know: unknowns among many knowns.
- **Over the low-box ceiling, new items still come — but only easy ones** (bands predicted at 85% or
  better). Replaces "nothing new over the ceiling", which left a struggling child with sessions made
  entirely of what they could not do. An easy item costs one question, fills a square on the grid,
  and almost never adds to the pile.
- A session now starts with a warm-up when its first items are stuck ones, since they wait behind
  two easier questions. Reviews still come before new material.

### Progress the child can see

**The user's request**: direct feedback on facts learned — a chart of progress through the times
tables, and for spelling something that goes up over time. Both are at the end of every session.

- **Times tables: the whole table as a grid**, one square per fact, coloured known (box 5-6), getting
  there (3-4), practising (1-2) or not met, with facts learned this session ringed. **Replaces the
  twelve per-table bars planned under "Multiplication is exempt"** for the child-facing view, for
  three reasons: every square is a fact, so filling it in rewards the facts themselves instead of
  adding a game on top of them; the facts still to learn show as themselves — "these six" — where a
  bar per table would count 7 × 8 twice and hide which facts; and the per-table *estimate* stops
  moving once every fact has been met, which one child's already has.
- **Spelling: words learned, stacked by grade, one bar per day played.** The user's own correction
  shaped this twice. A count of words *known* was rejected as "polluted by what words the system has
  offered" — most of it is words right on first sight, which measures which words came up. A
  percentage of each grade's list was rejected because the game deliberately skips grades a child
  has outgrown: one child would read 7% of kindergarten words, having been asked 6 of 86 while
  predicted to get 95% of them. Words *learned* — missed, then stuck — counts something the child
  did. On it the younger child, who looked far behind on words known, was learning as fast as his
  sibling: 31 words to 28 over the same weeks.
- **Learned this session, by name, with the sessions each took** ("always · 7 sessions") — on both
  screens.
- **Not an average "repetitions to learn" over time.** Measured on the real data, it rose for both
  children in every subject — not because they were learning worse but because quick words are
  counted early and hard ones only once they finally stick, weeks later. A trend of it would tell a
  child he is getting worse when he is not.

The old "where the facts are" list of box counts is gone from both summaries; the grid and the chart
replace it.

---

## Audio

Spelling questions are spoken. Decided: **use real human recordings where they exist, synthesis as
the fallback.**

### Each word is said three times

A short word is over almost before it registers — a synthesised "cut" is perhaps a third of a second
of signal, and asking a child to spell what they only half heard tests their hearing rather than
their spelling. So every word is said three times, with a short silence between.

**Built as a wrapper around any speaker, not inside the synthesiser**, because this is not a synthesis
problem: a short *recording* of "cut" will be exactly as easy to miss, so the repetition needs to
survive the arrival of human recordings rather than being written a second time.

Long words get the repeats too. A rule that decided what counts as "short" would be one more thing to
tune and get wrong, and the cost of over-repeating is a few seconds of sound the child can type
straight through — because:

**Saying the word resolves after the *first* pass, not the last.** The timing clock starts there,
since that is when the child could actually begin; waiting for reinforcement they may not have needed
would push the clock several seconds late and make everyone look like a slow typist. The remaining
repeats continue in the background and are cut off the moment the question is answered, so a stale
repeat can never talk over the next word.

### Source: Wikimedia

**Lingua Libre** (a Wikimedia project of volunteer-recorded single words, CC-BY-SA, bulk
downloadable) plus the older `En-us-*.ogg` pronunciation files on **Wikimedia Commons** that
Wiktionary uses. Explicitly redistributable with attribution, which is what rules out the
alternatives — Forvo's licensing is restrictive, and Merriam-Webster's API audio is better quality
but its terms don't clearly permit bundling into a public repo.

Quality varies word to word, since these are volunteer recordings in assorted accents. That is the
price of the licence, and it is the direct reason for the blacklist feature below.

### Fetched at build time, not at runtime

The word list is fixed, so **none of this happens in the browser.** A build-time script fetches the
recordings once, transcodes to MP3 or M4A, and commits the result. Consequences worth stating:

- No API key ever ships to the client.
- No network call during a question — the audio is a static asset the service worker can cache.
- **Transcoding is not optional.** Commons files are largely Ogg Vorbis, which Safari has
  historically not played. MP3 removes an entire class of platform bug for one build step.

Rough size: a few thousand words at ~15KB is on the order of 60MB. Fine for a Pages repo (the soft
limit is 1GB) but firmly in the territory where the PWA note applies: **cache on demand, never
precache.** Most of that corpus will never be reached by either child.

**Store multiple recordings per word where Commons has them.** This is what makes the blacklist
degrade gracefully instead of falling straight to synthesis.

#### As built, 2026-08-12 — `scripts/fetch-audio.mjs`

Three things came out differently from the plan above, all in the same direction:

**Nothing is transcoded here, because Commons already did it.** Its TimedMediaHandler generates an
MP3 derivative for every audio file and serves it, so the script asks for that URL instead of
running a converter. The rule "transcoding is not optional" survives intact — what changed is who
performs it, and the repo needs no ffmpeg and no binary dependency for it.

**Coverage is far better than assumed.** A sample across the whole grade range hit a recording for
every word tried, at ~17KB each. The list is 1,113 words rather than "a few thousand", so three
recordings each lands near 55MB — inside the original estimate for a third of the assumed corpus.

**Discovery is two passes, not a search.** English Wiktionary's naming convention makes accent and
word both predictable — `En-us-cat.ogg` — so existence is asked by exact title, 25 at a time, which
is cheap and unambiguous. Only Lingua Libre needs a search, because its filenames put the speaker in
the middle (`LL-Q1860 (eng)-Vealhurl-water.wav`) and there is no prefix to ask for; those results
are filtered against a strict pattern locally, since search matches loosely and hands back "water
vapor" for "water".

**Accent ordering is free where the filename carries it** — US first, then UK, GB, AU, CA, NZ — and
unavailable where it does not. Lingua Libre encodes the speaker rather than their accent, and its
speaker database is no longer queryable: lingualibre.org's wiki API serves an application shell as
of 2026-08-11. Those recordings rank last with accent recorded as `unknown`. The user's instruction
(2026-08-12) was not to worry much about accents, and this is what "not much" costs.

**Politeness is a load-bearing feature, learned the hard way.** The first full run throttled its API
calls and not its downloads, ran four-wide with no delay, and lost 2,452 of 2,476 files to HTTP 429
in one burst. Both paths are now serialised, spaced, and retried with exponential backoff, honouring
`Retry-After` when the server sends one. The API results are cached to a gitignored file so a re-run
costs only the downloads it has not made — which is what turned that failure into a restart rather
than starting over.

#### Two files out, not one

The fetcher writes a **tiny index** the app bundles — word, filename stem, how many recordings —
and a **separate credits file** carrying author and licence for every single recording. The credits
are a legal requirement and are far larger than the rest of the app; the credits page fetches them
when someone opens it. Nobody should download three thousand attributions in order to spell "cat".

### "I can't understand it" — the blacklist

The kid gets a button on any spoken word meaning *this recording is unintelligible*. The word is
re-asked with the **next available recording**; when those run out, with **speech synthesis**.

The blacklist is stored in the progress record (there is nowhere else to put it without a server).
Open question: whether a blacklist is per-child or shared. A bad recording is objectively bad, which
argues for shared — but one kid's "can't understand it" may be the other's fine. Shared is the
simpler default; revisit if it causes friction.

This feature exists because volunteer recordings *will* include some duds, and without an escape
hatch a single bad file makes a word permanently unanswerable.

**Built 2026-08-12**, alongside the recordings, which is when it first had anything to fall through
to. Details that were decisions rather than mechanics:

- **The button appears only when a recording is playing.** A synthesised word has nothing to reject,
  and a visible control that does nothing when pressed is worse than no control.
- **It is styled quieter than "say it again"**, which is the opposite of the usual instinct to make
  a new button findable. Rejecting is the rarer thing to want, and a child who presses it out of
  curiosity loses the human voice for that word.
- **Pressing it does not re-render the screen.** Redrawing restarts the question — it would say the
  word from the top and reset the state around it — so the button removes itself in place once the
  last recording for that word is gone, and hands focus straight back to the answer box. This is the
  third time that particular trap has been hit in this project.
- **The clock is not restarted.** Consistent with "say it again", which also does not, and for the
  same reason: rebasing the clock under a child who has already started typing would credit them
  with the letters they typed before it existed. It does mean a rejected recording costs the child
  some elapsed time, which is a fair complaint and would be fixed for both controls together.
- **The id stored is the filename.** Stable across re-fetches for a given word and position, unique,
  and readable in a backup file — which matters, because the blocked list travels in the export.

### Cloze sentences — the homophone answer

A bare spoken word cannot disambiguate `their`/`there`/`they're`, `to`/`too`/`two`,
`principal`/`principle`. Real spelling bees solve this by speaking a sentence; the parent's
suggestion — **show a sentence on screen with the target word blanked out** — is better here,
because it needs no additional audio and it reads naturally as part of the question.

#### Hand-written, not Tatoeba — user's call, 2026-12-12

**This replaces the earlier plan**, which was Tatoeba (a CC-BY crowd-sourced sentence corpus) first
with hand-writing as the fallback. Inverted, for four reasons:

- **A sentence that merely contains the word does not necessarily say which word it is.** A
  hand-written one is built so only one of the sound-alikes fits.
- **Tatoeba contains adult material**, and filtering it was recorded here as a non-optional
  precondition. Writing the sentences removes the problem rather than solving it.
- No download, no build step, no attribution to carry.
- **The scope is small.** A sentence is only strictly necessary for a sound-alike, and those are
  about 160 words, not thousands.

The cost is that the sentences are one writer's judgement. The user declined to review them, and
asked that they be **a little funny sometimes** — roughly one in three is ("Our cat runs an ___
business selling stolen socks"). Two per word, so a word coming back for review is not always the
same sentence.

#### The hold was keyed on the wrong thing — found 2026-12-12

The first build withheld the 98 words in the "Homophones" and "Commonly confused" sets and asked
everything else bare. **The children then met sound-alikes regularly anyway**, because which set a
word came from says nothing about how it sounds. Eight pairs had *both* spellings in the list and
both being asked — `for`/`four`, `ate`/`eight`, `by`/`buy`, `no`/`know`, `would`/`wood`, `I`/`eye`,
`red`/`read`, `very`/`vary` — so a child could be marked wrong for writing a word the game itself
asks. And 48 more had a partner outside the list: Dolch sight words (`one`/won, `blue`/blew,
`which`/witch), and grade 4-8 words filed under something else entirely (`colonel`, `discrete`,
`assistance`, `dissent`, `alter`). 64 words in all, on top of the 98 already held.

Those answers are in the children's records: some first exposures were marked wrong unfairly, which
nudged the low-grade estimates down slightly. Not corrected — the estimator self-corrects with more
data, and rewriting stored history to second-guess it would be worse.

#### As built, 2026-12-12

- **The hold is now driven off pronunciation.** `src/content/sound-alikes.ts` lists groups of
  spellings a child could write for one sound, written by hand from knowledge rather than checked
  against a pronunciation dictionary. A word needs a sentence if it is in any group, *or* in either
  of the two sets — "Commonly confused" also holds pairs confused in meaning rather than sound
  (`among`/`between`, `lay`/`lie`, `imply`/`infer`), and a sentence is the point of practising those.
- **Partners need not be in the word list.** `won` is never asked, but it is listed with `one`,
  because a child who hears "one" may write it.
- **Groups are not transitive.** `read` can be said "reed" or "red", so it is in a group with each;
  `red` and `reed` do not sound alike. Partners are computed per word, never by merging groups.
- **Near-misses are grouped too** where ordinary speech loses the difference — `accept`/`except`,
  `precedent`/`president`, `censure`/`censor`.
- **A sentence is chosen by the question's own random roll**, the number the engine already draws
  when it makes a question for presentation. It therefore stays fixed for the life of the question,
  and the feedback card shows the very sentence that was answered, with the word filled in.
- **The gap is a drawn line of fixed width**, never underscores of the word's length, so it does not
  hint at the answer.
- **A sound-alike answer is still wrong**, since choosing the spelling is the skill. But it gets its
  own message: the child wrote a real word, just not the one this sentence needs.
- **A word that needs a sentence and has none is held back**, not asked bare. Every one has two
  today and a test insists on it, so this holds nothing back. It is a safety net so that a group
  added later without sentences drops out of the deck instead of being asked unanswerably.
- **The tests check the sentences, not just the code.** Every sentence has exactly one gap. No
  sentence contains its own answer or any sound-alike of it — a sentence for `for` containing
  `four` would either give the game away or set a trap. No sentence spells a three-letter-plus
  answer inside a longer word (`sunscreen` in a sentence for `sun`). Every sentence is short and
  finished. The first three, plus the check that no sentence belongs to a word missing from the list,
  were each made to fail on a planted bad sentence before being trusted.

#### Marking, changed in the same pass

Answer comparison moved out of the screen and into `src/content/words.ts` beside the list, with
tests. Beyond case and surrounding space it now also forgives **runs of spaces** (`santa  claus`) and
**curly apostrophes** (`they’re`, which some keyboards type, and which matters now that the
contractions are asked). And it accepts **a second standard American spelling** for the six words
that have one — `judgment`/`judgement`, `acknowledgment`/`acknowledgement`, `dialogue`/`dialog`,
`monologue`/`monolog`, `demagogue`/`demagog`, `good-bye`/`goodbye`. British spellings are
deliberately not accepted: a New Jersey school would mark them wrong.

### Attribution

Lingua Libre and Commons audio are CC-BY-SA and require attribution. The app needs an attributions
page listing sources and contributors, generated by the same build script that fetches the assets —
hand-maintaining it will not survive the first re-fetch. (Tatoeba, CC-BY, was planned for sentences
and is no longer used; the sentences are written for this project.)

Note the split: **the code's licence is not the data's licence.** MIT code, CC-BY-SA data, both in
one repo, each labelled.

---

## What gets stored

Per profile (one per child):

- **Profile**: id, display name, created date.
- **Per-subject proficiency state**: the ability rating, per-grade (or per-times-table) residuals and
  their sample counts, and the kid's difficulty-control setting.
- **Per-item scheduling state**: box, due date, times seen, times correct, last result. Keyed by
  word, or by the normalised `min×max` form for multiplication facts.
- **Performance history**: per attempt — the result, the elapsed time, and the keystroke timeline.
  **Cap it.** Keystroke timelines grow without bound and nothing needs three years of them; a rolling
  window of recent attempts plus retained per-session aggregates is the shape. **As built: 500
  attempts and 1,000 session summaries per subject per child.** The attempt number is set by the
  export file having to stay emailable — at roughly 300 bytes an attempt it is about 150KB per
  subject per child. Summaries survive the trim, so the long-run trends do not depend on the window.
  Each stored attempt also carries which band it came from and whether it was a first exposure,
  without which the archive would not support the recomputation it exists to make possible (open
  question 9).
- **Audio blacklist**: recording ids the kid could not understand. **Stored outside any profile**,
  since the current default is that it is shared — see open question 3.
- **Learning records** (added 2026-12-12), per subject per child: for each item practised, the
  sessions it has been practised in since it last stuck, when it first stuck, and how many sessions
  that took. Never trimmed — at most one small entry per word — because the history it feeds cannot
  be rebuilt once the attempt archive has rolled past it. Optional in the record: a record without
  it is one saved before it existed, and the game rebuilds it once from the archive. Adding it did
  not change the schema version; an older app reading a newer file ignores the field.
- **A breather marker** on archived attempts: `filler: true` on an answer to a known item asked as a
  breather rather than because it was due, which changes nothing when right. Written only when true.

Every stored record carries a **schema version**, and so does the export file. Nothing needs
migrating yet; the point is that the first incompatible change has something to key off instead of
having to infer what it is looking at. A file from a *newer* version is refused rather than read on
a best-effort basis.

The word lists and audio are **build artefacts, not user data** — they ship with the app and never
enter the progress record. Only references to them do. This matters for the export file: it should
be small enough to email, which it is not if it embeds the corpus.

---

## Repo and deployment

- Repo: [CaptainChocolatedessert/flash-cards](https://github.com/CaptainChocolatedessert/flash-cards), public
- Local: `C:\Users\order\Documents\Claude\Projects\W - flash-cards`
- Pages: <https://captainchocolatedessert.github.io/flash-cards/>
- **Public because free-tier Pages requires it.** No progress data lives in the repo, so this costs
  nothing in privacy — but it is why the licensing questions above have to be answered honestly
  rather than waved through.

**Pages builds from GitHub Actions**, not branch-deploy. `.github/workflows/deploy.yml` runs on push
to `main`: tests, builds, publishes `dist/`. Requires Settings → Pages → Source: "GitHub Actions".
Set up this way from the start deliberately — the sibling project had to migrate branch-deploy →
Actions once Vite landed, and there is no reason to repeat that.

**Pushing deploys.** Get separate confirmation before pushing.

### The subpath

Project Pages serve from `/flash-cards/`. `vite.config.ts` sets `base` accordingly, and Vite
rewrites it into the built HTML. Anything in `public/` is copied verbatim and is **not** rewritten —
so a manifest, a service worker registration path, or any hardcoded asset URL there is a manual copy
of the same string. Nothing in `src/` should hardcode it; build paths from `import.meta.env.BASE_URL`.

**The service worker's scope must match the subpath** or offline will silently not work. This is the
single most likely thing to be wrong on first deploy.

### `.nojekyll`

Present at the repo root and in `public/` (so it survives into `dist/`). Pages runs Jekyll by
default, which silently discards files and directories beginning with `_`. Vite build output will
eventually contain some.

---

## Stack

- **Vite + TypeScript**, no framework to begin with. The sibling project reached a real settings UI
  in plain TS and never wanted React; start the same way and revisit if the UI becomes stateful
  enough to earn a framework.
- **vitest** for the pure logic. The scheduler, the proficiency estimator, the introduction weighting
  and the fact normalisation are all pure functions with no DOM and no storage, and they are where
  the bugs will be. Keep them importable without a browser. The estimator in particular is worth
  testing against *simulated* children — a synthetic kid with a known true ability, checked for
  whether the estimate converges to it — since that is the only way to know it works before a real
  child has generated a year of data.
- Node 24 / npm 11.

**After adding any dependency**, regenerate the lockfile rather than accreting it:
`rm -rf node_modules package-lock.json && npm install && npm ci`. Incremental installs resolve
optional dependencies for the current platform only, which passes on Windows and fails on the Linux
CI runner.

---

## The core, as built

A map, not a second copy of the reasoning — the *why* for everything below is in the sections above,
and if the two ever disagree the sections above are the ones that were argued.

Everything lives in `src/core/`, is pure, and imports nothing from the DOM or from storage. Each
module keeps its tuning constants at the top of its own file, commented with what moving them costs;
that is the one place to look for a knob, and the numbers are deliberately not repeated here.

- **`types.ts`** — the shared vocabulary. A box, a timing mode, one attempt, one item's scheduling
  state, and a band (a grade for spelling, a times table for multiplication).
- **`scheduler.ts`** — the Leitner ladder. Box intervals, promotion and demotion, the first-exposure
  fast-track, the optional speed gate on promotion (a limit the caller supplies per subject; absent
  means promote on correctness alone), whether a question is asked against the clock, what is due
  now, where a missed item goes back into the running session, and the box counts the governor and
  the readout both need.
- **`proficiency.ts`** — the estimator. The child's ability, each band's difficulty and residual, the
  predicted chance on an unseen item, and the interval around it. Also the two band sets: grades for
  spelling, times tables for multiplication.
- **`introduction.ts`** — what to introduce and how much of it. The weighting over bands, drawing
  from it, which bands the chart should highlight as active, the harder/easier control, and the
  volume governor.
- **`multiplication.ts`** — facts. Normalising `a×b` and `b×a` to one item, the deck, which tables a
  fact counts toward, and which band a first exposure is credited to.
- **`rng.ts`** — a seedable random source, injected rather than reached for, so anything that samples
  can be tested.

**Tests sit beside each module.** The estimator's are the ones worth knowing about: a synthetic child
with a known true ability, answering by coin flip, checked both for settling on a fixed ability and
for following one that rises mid-run — each across several seeds, because a single seed passing says
nothing. The tolerances are set above the worst case of a thirty-seed sweep.

**What those tests do not prove.** The simulated child answers according to the same model the
estimator assumes, so they establish that the machinery converges and tracks. Whether the model
describes a real 12-year-old is a different question, and it is open question 9.

---

## The storage layer, as built

Everything lives in `src/storage/`. The record shapes are in one file, the interface and the pure
record-manipulating functions in another, the IndexedDB implementation in a third, and the export
file's reader and writer in a fourth. `src/main.ts` is the **only** file that names the IndexedDB
implementation; everything else takes the interface, which is what keeps a different implementation
a drop-in rather than a rewrite.

**Profiles are found by scanning keys, not from a separate index.** An index would be one fewer read
and a second copy of a fact that can drift — a profile that exists but is not listed, or is listed
and is not there. At two children the scan is free, so the failure mode is worth more than the read.

**The export file is everything, not one profile.** It is the backup that has to survive a wiped
machine, and a backup that silently omits the other child is worse than none. Restoring offers two
modes: *replace*, which makes the database match the file and deletes anything not in it, and
*merge*, which matches profiles by id and keeps whichever was **written most recently**. The merge
is deliberately whole-record rather than field-by-field — reconciling two divergent box states for
the same word has no correct answer without knowing which session really happened later, and a rule
that is easy to explain beats a clever one that invents a history neither device had.

**Import validation goes deeper than it looks worth.** A file that is obviously wrong throws on the
first field and costs nothing to handle. The one that matters is a file that is *nearly* right,
where one number has become null or text, lands in the estimator, and turns every prediction into
NaN with no error raised anywhere. So every number in an imported file is checked for being finite,
and the error names the exact field.

**Which profile is selected lives in `localStorage`, not in the record.** It is a UI preference, it
means nothing on another device, and it should not travel in a backup.

The profile screen reports whether the browser has marked storage as persistent, but does **not**
request it — `navigator.storage.persist()` stays at build order step 8, where it belongs alongside
the PWA install that makes a grant likely. Reporting the current answer costs nothing and is the
fastest way to tell an eviction from a bug.

**Testing.** The storage tests run against `fake-indexeddb`, and the round-trip cases write a fully
populated record — items across several boxes, a moved ability with per-band residuals, attempts
with keystroke timelines, session summaries — because an empty record round-trips through almost any
bug. They reopen the database through a second connection, which is the closest an automated test
gets to quitting the browser and coming back. **It is not a substitute for actually restarting the
browser**: only that shows the origin's storage was not evicted, so that check is done by hand — and
was, on 2026-08-08, along with an export and a restore from the resulting file.

---

## The multiplication game, as built

The session engine lives in `src/game/` and is pure — no DOM, no storage — for the same reason the
core is. **It is deliberately subject-agnostic:** a subject hands it a *deck* (a set of item ids and
which band each belongs to) and nothing else, so spelling will run on the same engine with a
different deck. Everything multiplication-specific — the 78 facts, how one is shown, what counts as
a right answer — is one small file beside it.

The engine's shape: start a session from what is due, hand out one question at a time, take a result
back, and close with a summary. The three things a result touches are driven off different inputs
on purpose — the box moves down on correctness alone and up on correctness plus, where the subject
asks for it, being quick enough to count as recalled; the estimator reads *only* first exposures and
reads them on correctness alone; and the archive takes everything including the keystroke timeline.
The speed gate is a per-subject function on the session config, supplied by multiplication and left
out by spelling, so the engine itself still knows nothing about either.

**The screen writes after every answer**, not at the end. Children close tabs; the record is a few
kilobytes and the write is off the critical path, so the cost is invisible and the alternative is
losing a whole session to a stray click.

**Both ways out of a session are the same event** — the Stop button and running out of material both
close the session and write its summary. An earlier version only wrote a summary when the child
pressed Stop, which would have silently lost every session that simply ran to the end.

**Enter is handled explicitly rather than through the form's implicit submission**, and likewise for
carrying on from a feedback card, which accepts Enter from anywhere on the page rather than only from
the focused button. Enter is how this game is played — a number and a return, hundreds of times a
session — and it is not worth leaving to a browser default that quietly does not fire in some
contexts. It also means the rhythm never depends on where focus happens to be.

**Every answer waits for the child, right or wrong.** Changed 2026-08-10 at the user's direction,
from a version where only a wrong answer waited and a right one moved on by itself after about half
a second.

The original reasoning was that a right answer has nothing to read. It has: the word or the product
is on screen, and there is a silly picture to enjoy. Half a second is enough to register that
something happened and not enough to *look* at it, so the moment was being spent rather than given —
and for a fact that was right but too slow to move up, there is now a sentence to read as well.

Two things follow from making it uniform. The rhythm of the game becomes one thing instead of two,
so nothing is ever whipped away mid-glance and there is no rule for a child to learn about which
kinds of answer they are allowed to look at. And the timing constants that used to decide how long
each kind of card lingered are gone entirely, along with the question of what they should be.

The cost is one keypress per question — the same keypress they just made to answer.

**The "Next" control is one shared piece**, used by both games and by both outcomes: the button, the
Enter-from-anywhere listener, and the settle delay below. It was duplicated in the two screens
before, which is exactly how the two would drift apart.

**A newly drawn screen ignores Enter for a moment, and that is load-bearing.** Handling Enter
explicitly created a way for one physical keypress to do two things: the keystroke that submits an
answer is still travelling up to the document while the next screen is being built, so the listener
attached during that handler receives the very same keystroke — and a wrong answer was dismissed the
instant it appeared, which is the one thing stopping on an answer exists to prevent. Key repeat
from a child holding Enter down does the same a moment later. Both are handled by ignoring Enter for
a few hundred milliseconds after a screen is drawn, from both directions: the feedback card will not
be dismissed that soon, and an *empty* answer will not be submitted that soon. A deliberate blank
still goes through and still counts as a miss.

**Found by the user playing it, not by the tests**, and it would not have been caught by them: the
engine is where the tests are, and this was entirely in the wiring between a keystroke and the
screen. Worth remembering when the spelling game reuses the same input handling.

**The speed round is not built.** DESIGN.md lists it as a mode the child can choose, and it is
deliberately left out for now because of an interaction that needs thinking about first: a timed miss
does not demote, so a child who plays every session as a speed round can never be demoted at all.
The clock following the box needs no such decision and covers the fluency case already.

### What is not in this game yet

The proficiency chart and the harder/easier control are build order step 9. The estimator is being
fed and the difficulty setting is being stored; nothing shows either yet. The end of a session now
shows the times-table grid in place of the old box-count list — see "Progress the child can see".

---

## Open questions

1. ~~**Word list licensing.**~~ **Closed 2026-08-08** — see "Spelling word lists" above. Scripps and
   Fry are both out; Dolch is low-risk but unverified; SCOWL and SUBTLEX are usable. The resolution
   is to use a written list rather than a copied one, because grade labelling is the very thing
   publishers sell and so the very thing no free source provides.
2. ~~**Sentence corpus filtering.**~~ **Closed 2026-12-12** — no corpus. The sentences are
   hand-written; see "Cloze sentences" under Audio.
3. **Blacklist scope** — per-child or shared. Shared is the default; unresolved. Built that way: it
   sits outside any profile and an import unions the two sides rather than picking one. Moving it
   per-child later means moving it into each child's record and dropping that union rule.
4. **Demotion severity** — box 1 or back one box. Decide from watching them play.
5. **Custom weekly lists.** No parent view was wanted, but "type in this week's actual spelling list
   from school" is the feature most likely to be asked for later. It has no recordings and no cloze
   sentences, which makes speech synthesis load-bearing again rather than a fallback. Not designed
   for; worth not painting into a corner.
6. **The target success rate for introductions** — 70% is a starting guess, not a finding. Needs
   watching them play. Its two failure modes look different: too high and nothing new gets learned
   because everything introduced is already known; too low and they stop playing.
7. **When per-grade residuals should be allowed to move**, and how much. Too eager and the chart is
   noise; too reluctant and a genuinely non-monotone kid is misread all year. A starting answer is
   built — a grade is trusted halfway at eight of its own first exposures — but that number is a
   guess and nothing has tested it against a real child.
8. **Whether the difficulty control should persist or decay.** A kid who picks "harder" during a good
   session may not want it a week later, and a stuck setting is indistinguishable from a broken
   estimator.
9. **Does learning words at a grade transfer to unseen words at that grade?** Raised by the user
   2026-08-08 and deliberately parked — **do the pedagogical research before tuning the estimator**,
   rather than guessing from first principles.

   The question: is spelling ability at a level partly a *generalisable* skill (orthographic
   patterns, morphology, roots — so learning some grade-6 words makes other grade-6 words easier),
   or mostly a pile of individually-memorised irregulars? Almost certainly both, and the ratio is
   what matters.

   **What turns on the answer.** If transfer is substantial, review outcomes carry real information
   about grade-level ability and excluding them wastes most of the data — and the introduction
   weighting should expect a grade to get easier as it is worked, rather than treating each word as
   independent. If transfer is weak, the current first-exposure-only rule is right and the estimate
   should barely move except when new words are met.

   **Worth searching for:** transfer effects in spelling instruction, orthographic pattern
   generalisation, and whether standardised spelling assessments model a grade as a latent trait or
   as word-specific knowledge. The psychometric literature on Rasch-modelling spelling tests is
   likely the fastest route to a defensible answer.

   Meanwhile: build first-exposure-only, keep the estimator's update size floored so it can track a
   rising ability either way, and **keep the raw attempt history** — if the answer arrives later, the
   estimator can be re-derived from data already collected. Same reasoning as storing the keystroke
   timeline: cheap now, unrecoverable later.
10. **Mixing subjects in one session.** Wanted eventually, deliberately unplanned.
11. **Growing the word corpus past the seed list.** Deferred 2026-08-08, deliberately: the seed bank
    ships first and this comes when it runs dry — which it will, and the design above says roughly
    when and why.

    Two distinct pieces of work, and the first is much more urgent than the second. **Extending above
    grade 8** matters immediately, because the older child is in grade 8 and has no headroom at all.
    **Deepening grades 4-8** matters within a few months of regular play.

    The approach is sketched under "Spelling word lists": SCOWL for vocabulary, closed-class sets
    regenerated mechanically, and grade assigned from frequency plus **computed orthographic
    irregularity** — how unpredictable a word's spelling is from its sound. That last measure is the
    part worth keeping hold of. It is the only signal examined that is actually about *spelling*
    rather than about vocabulary knowledge, and it is computable from a pronunciation dictionary with
    no licensing question at all.

    It would also make provenance re-derivable rather than asserted, which the seed list's audit
    showed is worth something. The same dictionary would check the sound-alike groups, which are
    currently written from knowledge.
12. **A local neural voice is available, and unused.** The sibling project `W - voice audio
    generation` runs Kokoro (American English, Apache-2.0 weights) offline on this laptop's CPU, at
    about twice real time, from a text file to an MP3. Mentioned by the user 2026-12-12 as there if
    useful. Two candidate uses, neither needed yet: **speaking the cloze sentence** aloud, spelling-bee
    style; and **replacing the browser synthesiser as the fallback**, which today covers the ten words
    with no recording (`to`, `benches`, `halves`, `loaves`, `tomatoes`, `subheading`, `abstract`,
    `deviate`, `foreshadowing`, `legitimate`) and any word whose recordings have all been rejected.
    It would be generated once at build time and committed, like the recordings.
13. **Should the children see the grade-level estimate at all?** Raised 2026-12-12 while building
    the child-facing views. "No parent view" was decided early, so the chart was always going to be
    the kids'. But the estimate answers a parent's question, it wobbles and can fall, and for the
    younger child it currently reads 31% at grade 4 — the opposite of what the learning-focused
    views were built to say. The grid and the words-learned chart may be the right thing for the
    children, with the estimate somewhere a parent goes. Not decided.
14. **The new session numbers are guesses**, like the 70% target before them: five stuck items at a
    time, two easier questions between hard ones, 85% as "easy" over the ceiling, twenty minutes as
    a session gap when rebuilding history. The export that showed the problem is also the baseline:
    a fresh export after a few weeks should show whether blank answers drop (nearly half of one
    child's wrong answers), whether stuck facts start sticking (7 of about 20), and whether the pile
    in the bottom boxes shrinks (16).

---

## Build order

0. **Repo, toolchain, Pages deploy.** Done — placeholder page only, no application code.
1. **The pure core, tested, with no UI.** Done. `src/core/` — Leitner scheduler with the
   first-exposure fast-track, the proficiency estimator, the introduction weighting and volume
   governor, and multiplication fact normalisation. 59 tests, including simulated children checked
   for both convergence on a fixed ability and tracking of a rising one, each across several seeds.
   No DOM, no storage, no content.
2. **`ProgressStore` over IndexedDB**, plus profile create/select, plus JSON export/import. Done.
   `src/storage/` behind one interface, with the record shape, its caps and its schema version
   pinned down; a deliberately plain profile screen that creates, selects and deletes children and
   prints the counts that would be wrong if a save were dropping part of the record; and
   export/restore/merge over a validated JSON file. 38 tests against `fake-indexeddb`, plus the
   by-hand check that neither a fake nor a page reload can stand in for: **verified 2026-08-08 that
   profiles survive quitting and reopening the browser, and that an exported file restores.** That
   was the precondition for building anything on top of the store, and it is met.
3. **Multiplication game end to end.** Done. `src/game/` — a subject-agnostic session engine over a
   deck, plus the facts themselves — and a game screen that asks, times where the box says to, keeps
   the keystroke timeline, saves after every answer and closes with a summary. 26 engine tests,
   including a simulated child who knows the small tables and not the large ones, checked for whether
   the system ends up drilling the right material. Played end to end in a browser.

   Chosen before spelling deliberately: it needs no audio, no corpus and no licensing research, so it
   exercises the scheduler, the store, the session shell and the readout against the simplest
   possible content. That paid off — three real defects surfaced only by playing it, all recorded
   above: the missed-item echo, sessions that ended without writing a summary, and phantom items left
   by introductions that ran ahead of the child.
4. **Word lists.** Done. The ~1,145-word seed bank is in `src/content/`, kept **verbatim** as JSON
   with every change made in code beside it, so the input stays auditable and the transformation
   stays inspectable. Duplicates resolved higher-grade-wins, words lowercased, kindergarten carried
   as band `0` and displayed as "K", set membership preserved. `NOTICES.md` records provenance, the
   two lists deliberately not used, and the known defects. 16 tests, including a session played
   end to end on the spelling deck — the same engine as multiplication, with nothing changed but the
   deck, which is what step 3 was ordered first to prove.

   **Deliberately not done** (user's call — tune later, get the game working first): the Dolch recall
   errors are uncorrected and the grade-4-8 placements are unchecked. Both are recorded in
   `NOTICES.md`. Growing the corpus is open question 11.
5. **Audio pipeline.** Done. **Speech synthesis** (`src/audio/speech.ts`) sits behind a one-method
   interface, so the game worked with no corpus at all and the recordings became an upgrade rather
   than a prerequisite — which is exactly why this half was ordered first. It picks an English voice,
   preferring one that lives on the device so the spelling game is not the one part of an offline app
   that stops working without a network, and it never blocks the game: a synthesiser that fails to
   report finishing is released after a few seconds rather than hanging the question.
   **Human recordings** (`scripts/fetch-audio.mjs`, `src/audio/recordings.ts`) followed on
   2026-08-12: up to three per word from Wikimedia Commons and Lingua Libre, MP3 transcodes taken
   from Commons rather than made here, a bundled index and a separately-fetched credits file, and
   the synthesiser behind all of it as the fallback for words with no recording *and* for any
   recording that fails to play. See "As built" under Audio.
6. **Spelling game.** Done (`src/ui/spelling.ts`) — the same session engine as multiplication with a
   different deck, the word spoken rather than shown, a large "say it again" button, and correct
   characters per minute reported at the end of a session. The **blacklist button** arrived with the
   recordings on 2026-08-12, which is when it first had anything to fall through to.
7. **Cloze sentences.** Done 2026-12-12. Hand-written rather than drawn from Tatoeba, which removed
   the content-filtering problem that had put this step last. Two sentences for each of the 162 words
   that need one, a sound-alike list that catches the 64 words the set-based hold had missed, and a
   message for an answer that is the wrong sound-alike. See "Cloze sentences" under Audio.
8. **PWA** — manifest, service worker, `navigator.storage.persist()`, install prompt.
9. **Progress readout.** The proficiency bar chart with its uncertainty and active zone, box counts,
   session accuracy, and the typing-speed trend. Plus the harder/easier control, which is only
   meaningful once the chart exists to show what it does.

   **Partly done 2026-12-12: the child-facing half.** The times-table grid, the words-learned chart
   and the list of what stuck each session are at the end of every session — see "Progress the
   child can see". Not built: the grade-level estimate chart, the typing-speed trend, and the
   harder/easier control. Whether the estimate chart belongs in front of the children at all is
   open question 13.

The ordering principle: **prove the scheduler and the store with the content type that has no
external dependencies**, then add the content type that has several.

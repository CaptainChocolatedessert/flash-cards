# Flash Cards

A question-and-answer study game for two kids: **spelling** (a spoken word, typed back) and
**multiplication facts**. Spaced repetition underneath both, separate progress for each child, and
no backend — it runs entirely in the browser.

**Status: both games are playable.** Pick a child and practise times tables or spelling; the spaced
repetition, the ability estimate and the attempt history all update behind it. Progress is saved in
the browser and can be exported to a JSON file and restored. Not built yet: installing it as an app,
and a chart of the ability estimate.

Live at <https://captainchocolatedessert.github.io/flash-cards/>

## What it does

- **Spelling** — hears a word (real human recordings where available, speech synthesis otherwise),
  types it back. A sentence with the word blanked out disambiguates homophones. A button to report
  a recording as unintelligible.
- **Multiplication** — facts to 12×12, bucketed the way they are taught rather than by grade.
- **Spaced repetition** — Leitner boxes, so words you miss come back sooner and words you know
  retire.
- **No levels and no placement test** — the game estimates how likely you are to spell a new word
  from each grade, and picks new words from wherever you are actually learning. Plus a control to
  ask for harder or easier words.
- **Timed and untimed questions** — untimed for words still being learned, timed as a fluency check
  once a word is known.
- **Rewards learning, not just being right** — a miss ends with copying the answer in; a word or
  fact that sticks after being missed is named, with how many sessions it took; only a few stuck
  items are worked on at a time, with easier questions between them.
- **Progress you can see** — the whole times table as a grid that fills in, and a chart of words
  learned over time.
- **Per-child progress**, stored locally, with a JSON export for backup.

## Development

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

Pushing to `main` builds and deploys to GitHub Pages.

`examples/` holds a real progress export from the live game (December 2026, names replaced). It is
compact JSON exactly as the export button writes it, and a test checks it still imports.

## Design

`DESIGN.md` carries the full design record — decisions and their reasoning, open questions, and the
build order.

## Licence

Code is MIT (`LICENSE`).

**The bundled data is not.** Word audio from Wikimedia Commons and Lingua Libre is CC-BY-SA and
requires attribution, which the app carries on its own attributions page. Word lists carry their own
terms, noted alongside them. The example sentences are written for this project.

/**
 * The progress views at the end of a session: the times-table grid, the
 * words-learned chart, and the list of what was learned today. See DESIGN.md,
 * "Progress the child can see".
 *
 * Built from elements and text nodes, never markup, and coloured by class so
 * light and dark mode are the stylesheet's business.
 */

import type { ItemState } from "../core/index.js";
import type { FactStanding, LearnedDay, LearnedEvent } from "../game/index.js";
import { factStanding } from "../game/index.js";

const STANDINGS: readonly { readonly key: FactStanding; readonly label: string }[] = [
  { key: "known", label: "Known" },
  { key: "getting", label: "Getting there" },
  { key: "practising", label: "Practising" },
  { key: "unmet", label: "Not met yet" },
];

/**
 * The whole times table, one square per fact, coloured by how well it is known.
 *
 * A grid rather than bars per table: every square is a fact, so filling it in
 * rewards the facts themselves rather than adding a game on top of them, and
 * the facts still to learn are visible as themselves — "these six", not "the 7s
 * are at 70%". 7 × 8 and 8 × 7 are one fact, so both squares always match.
 *
 * `fresh` are the facts learned this session; they get a ring.
 */
export function factGrid(
  items: Readonly<Record<string, ItemState>>,
  fresh: ReadonlySet<string>,
  size = 12,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "fact-progress";

  const grid = document.createElement("div");
  grid.className = "fact-grid";
  grid.style.gridTemplateColumns = `repeat(${size + 1}, var(--fact-cell))`;

  const counts = new Map<FactStanding, number>();
  const cell = (content: string, className: string, title?: string): void => {
    const node = document.createElement("span");
    node.className = className;
    node.textContent = content;
    if (title !== undefined) node.title = title;
    grid.append(node);
  };

  cell("×", "fact-head");
  for (let c = 1; c <= size; c++) cell(String(c), "fact-head");
  for (let r = 1; r <= size; r++) {
    cell(String(r), "fact-head");
    for (let c = 1; c <= size; c++) {
      const id = `${Math.min(r, c)}x${Math.max(r, c)}`;
      const standing = factStanding(items[id]);
      if (r <= c) counts.set(standing, (counts.get(standing) ?? 0) + 1);
      const ring = fresh.has(id) ? " fact-fresh" : "";
      cell("", `fact-cell fact-${standing}${ring}`, `${r} × ${c} = ${r * c}`);
    }
  }

  const legend = document.createElement("ul");
  legend.className = "fact-legend";
  for (const { key, label } of STANDINGS) {
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = `fact-swatch fact-${key}`;
    const count = document.createElement("span");
    count.className = "fact-count";
    count.textContent = String(counts.get(key) ?? 0);
    row.append(swatch, document.createTextNode(`${label} `), count);
    legend.append(row);
  }
  if (fresh.size > 0) {
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "fact-swatch fact-fresh-swatch";
    row.append(swatch, document.createTextNode("Learned today"));
    legend.append(row);
  }

  const known = counts.get("known") ?? 0;
  grid.setAttribute("role", "img");
  grid.setAttribute(
    "aria-label",
    `Times table progress: ${known} of 78 facts known, ${counts.get("practising") ?? 0} being practised.`,
  );

  wrap.append(grid, legend);
  return wrap;
}

/**
 * Words learned so far, a bar for each day played, stacked by grade so the
 * harder grades can be seen taking up more of each bar.
 *
 * Learned, not known: a word counts once it stuck after being missed. Counting
 * words known instead would mostly count which words the game happened to offer
 * — see `learnedHistory`.
 */
export function learnedChart(history: readonly LearnedDay[], groupLabels: readonly string[]): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "learned-chart-wrap";

  const total = (h: LearnedDay): number => h.counts.reduce((sum, n) => sum + n, 0);
  const max = Math.max(1, ...history.map(total));

  const chart = document.createElement("div");
  chart.className = "learned-chart";
  const latest = history.at(-1);
  chart.setAttribute("role", "img");
  chart.setAttribute(
    "aria-label",
    `Words learned so far: ${latest === undefined ? 0 : total(latest)}, over the last ${history.length} days played.`,
  );

  for (const day of history) {
    const column = document.createElement("div");
    column.className = "learned-column";

    const label = document.createElement("span");
    label.className = "learned-total";
    label.textContent = String(total(day));

    const bar = document.createElement("div");
    bar.className = "learned-bar";
    bar.style.height = `${(total(day) / max) * 100}%`;
    day.counts.forEach((n, group) => {
      if (n === 0) return;
      const segment = document.createElement("span");
      segment.className = `learned-seg learned-g${group}`;
      segment.style.flexGrow = String(n);
      segment.title = `${groupLabels[group] ?? ""}: ${n}`;
      bar.append(segment);
    });

    const date = document.createElement("span");
    date.className = "learned-date";
    date.textContent = shortDate(day.day);

    column.append(label, bar, date);
    chart.append(column);
  }

  const legend = document.createElement("ul");
  legend.className = "learned-legend";
  groupLabels.forEach((name, group) => {
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = `learned-swatch learned-g${group}`;
    row.append(swatch, document.createTextNode(name));
    legend.append(row);
  });

  wrap.append(chart, legend);
  return wrap;
}

/** "10 Dec"-style, in the reader's own locale. */
function shortDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 2000, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/**
 * What stuck this session, each with how many sessions it took. The count is
 * the point: it praises sticking with a word, which is the behaviour worth
 * rewarding, not just getting it right.
 */
export function learnedList(
  events: readonly LearnedEvent[],
  label: (itemId: string) => string,
): HTMLElement {
  const list = document.createElement("ul");
  list.className = "learned-list";
  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.itemId)) continue;
    seen.add(event.itemId);
    const chip = document.createElement("li");
    chip.className = "learned-chip";
    chip.append(document.createTextNode(label(event.itemId)));
    if (event.after !== null) {
      const after = document.createElement("span");
      after.className = "learned-after";
      after.textContent = ` · ${event.after} session${event.after === 1 ? "" : "s"}`;
      chip.append(after);
    }
    list.append(chip);
  }
  return list;
}

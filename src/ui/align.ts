/**
 * Line a misspelling up against the word, letter by letter, so the screen can
 * show one above the other with the difference marked:
 *
 *     you wrote   b e f o r ·
 *     the word    b e f o r e
 *
 * Pure, so it is tested without a browser.
 */

/** One column of the comparison. A null side is a gap: a letter missing, or one extra. */
export interface Column {
  readonly typed: string | null;
  readonly word: string | null;
}

/** Whether a column needs marking: anything but the same letter on both rows. */
export function differs(column: Column): boolean {
  return column.typed !== column.word;
}

/** Adding or dropping a letter. */
const GAP = 2;
/**
 * Swapping one letter for another: dearer than a gap, cheaper than two. So a
 * single wrong letter still shows as one swapped column ("bitter" for "better"),
 * but letters the two spellings share are kept lined up in preference to
 * swapping everything after a missing one: "bye" for "buy" reads as a missing
 * u and an extra e, with the y in line, not as two wrong letters.
 */
const SWAP = 3;

/**
 * The cheapest way to turn what was typed into the word — each letter kept,
 * swapped, added or dropped — laid out as columns.
 *
 * Edit distance with the costs above, read backwards from the end. Where two
 * layouts cost the same, a kept-or-swapped column is preferred, then a missing
 * letter over an extra one, which reads the way a teacher would mark it:
 * "befor" is missing its e, not wrong in its last two letters.
 */
export function alignSpelling(typed: string, word: string): Column[] {
  const a = [...typed];
  const b = [...word];
  const rows = a.length + 1;
  const cols = b.length + 1;
  const cost: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) cost[i]![0] = i * GAP;
  for (let j = 0; j < cols; j++) cost[0]![j] = j * GAP;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : SWAP;
      cost[i]![j] = Math.min(
        cost[i - 1]![j - 1]! + same,
        cost[i]![j - 1]! + GAP,
        cost[i - 1]![j]! + GAP,
      );
    }
  }

  const columns: Column[] = [];
  let i = a.length;
  let j = b.length;
  while (i > 0 || j > 0) {
    const here = cost[i]![j]!;
    if (i > 0 && j > 0 && here === cost[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : SWAP)) {
      columns.push({ typed: a[i - 1]!, word: b[j - 1]! });
      i--;
      j--;
    } else if (j > 0 && here === cost[i]![j - 1]! + GAP) {
      columns.push({ typed: null, word: b[j - 1]! });
      j--;
    } else {
      columns.push({ typed: a[i - 1]!, word: null });
      i--;
    }
  }
  return columns.reverse();
}

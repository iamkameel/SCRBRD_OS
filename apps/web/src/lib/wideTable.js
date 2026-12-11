/**
 * WIDE TABLES ON A PHONE (redesign slice 24b, DESIGN_DIRECTION_SLICES §9).
 *
 * One rule for any table with more than four columns at 390:
 *   - the page never scrolls sideways;
 *   - the name column stays put, and the two or three figures that matter most
 *     follow it; the rest open in place when the row is tapped;
 *   - each short column head carries its full name for a screen reader.
 *
 * Pure: which columns a table shows in its row, and which open under it. The
 * views draw what this returns. Nothing is hidden from a reader: a folded
 * figure is the same figure, one tap down, and at 1366 every column is in the
 * row as before.
 */

/** Under this width (px) a wide table folds. The agenda opens under the same width (24a). */
export const PHONE_TABLE_PX = 600;

/** The media query a view listens to: true under PHONE_TABLE_PX. */
export const PHONE_TABLE_QUERY = `(max-width: ${PHONE_TABLE_PX - 0.02}px)`;

/**
 * @typedef {{ key: string, short: string, full: string }} Column
 */

/** A batter's figures, in the card's order. The scorecard keeps R and B beside the name (§9 24b). */
export const BAT_COLUMNS = Object.freeze([
  { key: "R", short: "R", full: "Runs" },
  { key: "B", short: "B", full: "Balls faced" },
  { key: "4s", short: "4s", full: "Fours" },
  { key: "6s", short: "6s", full: "Sixes" },
  { key: "SR", short: "SR", full: "Strike rate" },
]);

/** A bowler's figures, in the card's order. */
export const BOWL_COLUMNS = Object.freeze([
  { key: "O", short: "O", full: "Overs" },
  { key: "M", short: "M", full: "Maidens" },
  { key: "R", short: "R", full: "Runs conceded" },
  { key: "W", short: "W", full: "Wickets" },
  { key: "Econ", short: "Econ", full: "Economy rate" },
]);

/** A league table's figures, in its order. "D" is drawn only where some side has a draw. */
export const STANDINGS_COLUMNS = Object.freeze([
  { key: "P", short: "P", full: "Played" },
  { key: "W", short: "W", full: "Won" },
  { key: "L", short: "L", full: "Lost" },
  { key: "T", short: "T", full: "Tied" },
  { key: "D", short: "D", full: "Drawn" },
  { key: "NR", short: "NR", full: "No result" },
  { key: "Pts", short: "Pts", full: "Points" },
  { key: "NRR", short: "NRR", full: "Net run rate" },
]);

/** The figures that stay beside the name on a phone, per table. */
export const KEEP = Object.freeze({
  bat: Object.freeze(["R", "B"]),
  bowl: Object.freeze(["O", "R", "W"]),
  standings: Object.freeze(["P", "Pts", "NRR"]),
});

/**
 * Split a table's columns into those drawn in the row and those that open
 * under it. Wide (`narrow` false), or a table of four columns or fewer with
 * its name, nothing folds. Each column keeps `at`, its place in the full row,
 * so a view picks its value from the same array it always drew.
 * @param {readonly Column[]} columns  the figure columns, without the name
 * @param {readonly string[]} keep  the keys that stay in the row on a phone
 * @param {boolean} narrow
 * @returns {{ shown: (Column & { at: number })[], folded: (Column & { at: number })[] }}
 */
export function foldColumns(columns, keep, narrow) {
  const all = (columns ?? []).map((c, at) => ({ ...c, at }));
  // The name is a column too: a table of four columns in all never folds.
  if (!narrow || all.length + 1 <= 4) return { shown: all, folded: [] };
  const keeps = new Set(keep ?? []);
  return { shown: all.filter((c) => keeps.has(c.key)), folded: all.filter((c) => !keeps.has(c.key)) };
}

/**
 * The folded figures as one sentence for the opened row, in the table's
 * order: "Fours 2 · Sixes 1 · Strike rate 125.00". A missing figure reads "–".
 * @param {readonly (Column & { at: number })[]} folded
 * @param {readonly any[]} values  the row's figures, in the full order
 */
export function foldedWords(folded, values) {
  return (folded ?? []).map((c) => `${c.full} ${values?.[c.at] ?? "–"}`).join(" · ");
}

/**
 * A grid's columns: the name, then each shown figure at its width.
 * @param {readonly { key: string }[]} shown
 * @param {Record<string, string>} widths  px per key
 * @param {string} [fallback]
 */
export function gridOf(shown, widths, fallback = "36px") {
  return ["minmax(0,1fr)", ...(shown ?? []).map((c) => widths[c.key] ?? fallback)].join(" ");
}

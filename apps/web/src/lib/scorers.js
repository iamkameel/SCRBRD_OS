/**
 * SCRBRD — when a scorer is missing on match day (docs/design/SCORER_MISSING.md,
 * Kameel, 11 Dec 2026: "Accept all eight as recommended").
 *
 * The words of the one derived "Scorers" line (D2), the same everywhere it is
 * shown: the pen's pad above the toss, the duty roster's scoring slot, the
 * coach's day, and the umpire's confirm and the director's acknowledgement
 * ("Scorers' books: one book"). The server derives the line from what is on
 * record (db/195 match_scorers(), GET /api/matches/:id/scorers); nothing is
 * declared and nothing here decides. It never blocks: no step waits on it.
 *
 * And D5's words, "No live score for this match", for the public page and the
 * families, which never say why (no scorer, rain): the server's boolean.
 *
 * Pure, proved under node (apps/web/test/scorers.test.mjs). Names nobody.
 */
import { NO_LIVE_SCORE } from "./matchCard.js";

export { NO_LIVE_SCORE };

/** The line codes match_scorers() answers, and their words (SCORER_MISSING §3). */
export const SCORERS_WORDS = Object.freeze({
  both: "Scorers: home and away",
  home_two: "Scorers: home · two books",
  home_only: "Scorers: home only · one book",
  away_only: "Scorers: away only · one book",
  home_away_not_yet: "Scorers: home on record · away not yet",
  none_yet: "Scorers: none on record yet · ask the office to appoint a scorer for this fixture",
  nobody: "No one is scoring on SCRBRD · keep the paper book",
});

/** S8's stand-in path, named on the coach's row (SCORER_MISSING §4, scenario A). */
export const ASK_THE_OFFICE = "Ask the office to appoint a scorer for this fixture";

/**
 * The line in words, or null when there is nothing to say (a finished match,
 * a reader the server gave no line).
 * @param {string | null | undefined} line
 */
export function scorersWords(line) {
  return line && Object.hasOwn(SCORERS_WORDS, line) ? SCORERS_WORDS[/** @type {keyof typeof SCORERS_WORDS} */ (line)] : null;
}

/**
 * The pen's own words above the toss (§3, place 1): one line, not a step to
 * tick. With one book it says the match can start; otherwise the line.
 * @param {string | null | undefined} line
 */
export function padScorersWords(line) {
  if (line === "home_only" || line === "away_only" || line === "home_away_not_yet" || line === "nobody" || line === "none_yet")
    return "Only you are scoring today · one book. The match can start.";
  return scorersWords(line);
}

/**
 * The umpire's confirm screen and the director's acknowledgement (§1.1, §1.4).
 * @param {"one" | "two" | null | undefined} books
 */
export function booksWords(books) {
  return books === "two" ? "Scorers' books: two books" : books === "one" ? "Scorers' books: one book" : null;
}

/**
 * The pen's line once the check book has stopped (§1.1), or the late
 * joiner's (D3): "One scorer from over 31 · check book stopped", "Two books
 * from over 14 · 26 overs compared". From GET /check-book/overs.
 * @param {any} r
 * @returns {string | null}
 */
export function booksLine(r) {
  if (!r) return null;
  if (r.stopped?.over) return `One scorer from over ${r.stopped.over} · check book stopped`;
  if (r.from && Number.isInteger(r.from.over)) {
    const n = Number.isInteger(r.compared) ? r.compared : 0;
    return `Two books from over ${r.from.over + 1} · ${n} ${n === 1 ? "over" : "overs"} compared`;
  }
  return null;
}

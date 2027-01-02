/**
 * The scorers' books on the match page, in words: what the umpire is asked
 * to settle before he may confirm the result (docs/design/SECOND_SCORER.md
 * §3.5 and §4; db/183; TWO_PHONES R5).
 *
 * A check book's balls are held, every one, until the umpire appointed to the
 * fixture settles them, agreeing or not; while any is held the result answers
 * ball_held ("the scorers' books are still to be settled") and nobody is offered
 * Confirm. The umpire closes the agreeing balls in one tap ("Pen stands for
 * the 238 that agree", §3.5) and decides each difference left: the pen
 * stands, the pen missed this ball, or the check book was right.
 *
 * Pure: it reads GET /api/matches/:id/second-account's accounts and says
 * them. Nothing here decides who may; the server does.
 */

/**
 * @typedef {{ status: "agrees" | "differs" | "missing", afterDrift?: boolean, heldIds: (string | number)[], key?: string,
 *   innings?: number, ball?: string, pen?: {words: string}[], other?: {words: string, heldId: string | number | null}[],
 *   releasable?: Record<string, boolean>, amendTarget?: string | null, differsIn?: string[] }} BookRow
 * @typedef {{ kind?: string, open: number, rows: BookRow[] }} BookAccount
 */

/** Does a row agree, so that it closes in the one tap (never a row after the books stop lining up). @param {BookRow} r */
const closesInOneTap = (r) => r.status === "agrees" && !r.afterDrift;

/** "1 ball", "3 balls". @param {number} n */
const balls = (n) => `${n} ball${n === 1 ? "" : "s"}`;

/**
 * What the books hold open, and the design's line for it (§4, the umpire's
 * confirm screen): "Scorers' books: two books · all balls agree", or
 * "Scorers' books: 3 balls differ · to be decided before you can confirm".
 * No ball, no player, no scorer named.
 * @param {BookAccount[]} accounts
 * @returns {{ open: number, agree: BookRow[], agreeIds: (string | number)[], differ: BookRow[], line: string | null }}
 */
export function booksSummary(accounts) {
  const live = (accounts ?? []).filter((a) => (a.open ?? 0) > 0);
  const rows = live.flatMap((a) => a.rows ?? []);
  const agree = rows.filter(closesInOneTap);
  const differ = rows.filter((r) => !closesInOneTap(r));
  const open = live.reduce((n, a) => n + (a.open ?? 0), 0);
  const line = open === 0 ? null
    : differ.length === 0 ? "Scorers' books: two books · all balls agree"
    : `Scorers' books: ${balls(differ.length)} ${differ.length === 1 ? "differs" : "differ"} · to be decided before you can confirm`;
  return { open, agree, agreeIds: agree.flatMap((r) => r.heldIds), differ, line };
}

/** The one tap's words (§3.5): "Pen stands for the 238 that agree", "Pen stands for the ball that agrees". @param {number} n */
export const agreeWords = (n) => (n === 1 ? "Pen stands for the ball that agrees" : `Pen stands for the ${n} that agree`);

/** The tap that opens the differences, one ball each. @param {number} n */
export const differWords = (n) => (n === 1 ? "Decide the ball that differs" : `Decide the ${n} balls that differ`);

/** Said once every held ball is decided. */
export const SETTLED_WORDS = "Scorers' books: settled. Every held ball is decided.";

/**
 * Kameel's K1 (3 Dec 2026): "The director confirms when the umpire settles by
 * adding or amending a ball." Said beside the two decisions that do.
 */
export const K1_WORDS = "Releasing a ball, or saying the check book was right, puts your hand on the scorecard: the director of sport then confirms the result, not you.";

/**
 * Every answer the decider's doors give (POST .../second-account/pen-stands,
 * .../other-phone-right, /api/quarantine/:id/resolve), in words. Shared with
 * the Match details' set-aside panel (views/quarantine.jsx).
 * @type {Readonly<Record<string, string>>}
 */
export const SECOND_ACCOUNT_REFUSALS = Object.freeze({
  not_permitted: "You do not hold the approval capability for this match.",
  cannot_release_your_own: "You sent this ball yourself — somebody else has to decide it.",
  you_scored_this_match: "You scored balls in this match's record, so you are a party to the difference and may not decide it. Another person who approves corrections, or the platform, must decide.",
  already_accepted: "Somebody already released this ball.",
  already_rejected: "Somebody already set this ball aside.",
  already_superseded: "The scorer's device sent this ball again and it is already in the log.",
  already_recorded: "That ball is already in the log by another road; nothing was written.",
  idempotency_conflict: "A different ball is already in the log under this ball's id. Nothing was written — set this one aside.",
  no_such_quarantine: "That row is gone.",
  you_hold_the_pen: "You hold this match's scoring pen, so you are a party to the difference and may not decide it. Another person who approves corrections, or the platform, must decide.",
  pen_has_this_ball: "The pen has a ball here: set it aside, or ask for an amendment.",
  not_a_ball: "This is not a ball the pen missed (a change of bowler or batters, or a ball its own phone undid): set it aside.",
  no_such_counterpart: "The pen's ball it was compared with is not in this match's record.",
  row_required: "Could not rebuild the delivery — nothing was written.",
  dismissal_unknown: "The dismissal on this ball is not one of the recognised kinds.",
  note_required: "Say why first: what the paper book or the umpires say.",
  not_open_here: "The two accounts have changed since you opened them. Look again.",
  no_counterpart: "The pen has no ball here to amend. If the other phone's ball happened, the pen missed it.",
  one_ball_at_a_time: "Decide one ball at a time.",
});

import { INNINGS_END_REASON, KIND, lastUndoableIndex, standing } from "@scrbrd/scoring";

/**
 * Taking back "That is right — close the innings" (25 Dec 2026). The umpire's
 * count stands (Law 17.5), so a ball he allows after the scorer has closed the
 * innings must still go in the book, before the next innings opens on a target
 * that ball would have changed.
 *
 * Which innings' closing Undo takes back from here: the innings in play's, or
 * the one before it where the next has nothing in it yet. Null while the next
 * has an event standing (its own opening is taken back first: openingBack.js). An innings_start with no id is the pad's own note of who bats
 * next (engine.jsx startMatch), never sent, and is no event.
 *
 * An innings the umpires abandoned is not taken back here: a Pilot Match's
 * call-off rests on that event.
 * @param {any[][]} events @param {number} curIn
 * @returns {number | null}
 */
export function closeToTakeBack(events, curIn) {
  const opened = (/** @type {number} */ i) => standing(events[i] ?? []).some(({ ev }) => ev.kind !== KIND.INNINGS_START || ev.id != null);
  const i = opened(curIn) ? curIn : curIn - 1;
  if (i < 0) return null;
  for (let j = i + 1; j < events.length; j++) if (opened(j)) return null;
  const last = events[i]?.[lastUndoableIndex(events[i])];
  return last?.kind === KIND.INNINGS_END && last.reason !== INNINGS_END_REASON.ABANDONED ? i : null;
}

/** What the pad says where it could not take the closing back. */
export const TAKE_BACK_WORDS = Object.freeze({
  confirmed: "The result is confirmed. A correction changes it now.",
  no_answer: "SCRBRD can't tell whether the result has been confirmed. Try again with signal.",
});

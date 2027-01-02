/**
 * A sponsor's placement taken down before its last day, in words (db/269, sponsorship_end()).
 *
 * The database decides who may and what a reason must be; this says it. A placement is a row of asSponsorship()
 * (lib/live.js): `ended` once it was ended, `over` once its last day has passed, `running` while it shows.
 */
import { humanDay } from "./format.js";

export const REASON_MIN = 10;
export const REASON_MAX = 500;

/** What a person calls each surface, inside a sentence. @type {Record<string, string>} */
const WHERE = { broadcast_overlay: "the broadcast overlay", scorecard_footer: "the scorecard footer", fixture_list: "the fixture list", ground_board: "the ground board" };

/** @param {any} d */
const where = (d) => `${WHERE[d.placement] ?? "where it shows"}${d.matchId ? " at one fixture" : ""}`;

/** Under what is past: ended, or its last day gone. @param {any} d */
export const isPast = (d) => !!d.ended || d.over === true;

/** Has its first day not come? @param {any} d */
export const notBegun = (d) => !d.running && !isPast(d);

/** It was called off when it came to an end before its first day. @param {any} d */
const calledOff = (d) => !!d.ended && d.ended.on < d.startsOn;

/** The one word beside it. @param {any} d */
export function standing(d) {
  if (d.ended) return calledOff(d) ? "Called off" : "Ended early";
  if (d.over) return "Over";
  return d.running ? "Running" : "Not begun";
}

/** "Ended early on 2 Jan by Karen Louw". @param {any} d */
export const endedWords = (d) => `${standing(d)} on ${humanDay(d.ended.on)} by ${d.ended.by}`;

/** The button on a row that may still be stopped. @param {any} d */
export const endLabel = (d) => (notBegun(d) ? "Call it off" : "End it now");

/** What happens, before she confirms it: what comes down and where, and what stays. @param {any} d @returns {string[]} */
export function whatHappens(d) {
  const who = d.sponsorName, at = where(d);
  return [
    notBegun(d) ? `${who} was to go up on ${at} on ${humanDay(d.startsOn)}. It won't.` : `${who} comes down from ${at}, straight away. Nothing goes up in its place.`,
    ...(d.placement === "ground_board" ? ["If a board is standing at the ground, somebody has to take it down."] : []),
    ...(d.exclusive ? ["It was promised to be the only one of its kind. That promise ends too, so another may be placed."] : []),
    `The dates agreed stay on record. You can't undo this: to put ${who} back, place it again. SCRBRD doesn't tell the sponsor, so please do.`,
  ];
}

/** Said once it is done. @param {any} d the placement as it was @param {boolean} already somebody was first */
export const doneWords = (d, already) => (already ? "Somebody had already ended it."
  : notBegun(d) ? `${d.sponsorName} won't go up on ${where(d)}.` : `${d.sponsorName} is down from ${where(d)}.`);

/** A refusal in words. @param {any} e an ApiError, or what stopped the call */
export function endRefusal(e) {
  const word = e?.data?.word;
  switch (e?.code) {
    case "reason_too_short": return "Say why, in ten characters or more.";
    case "reason_too_long": return `That is too long. Keep it under ${REASON_MAX} characters.`;
    case "names_pupils": return `${word ? `"${word}" is a boy's name` : "That names a boy"}. Say why without naming anybody at school.`;
    case "already_over": return "Its last day has passed, so it isn't showing anywhere.";
    case "not_under_support": return "You can't do this while you are helping a school. Somebody at the school can.";
    case "not_permitted": return "You can't end this one. The principal, the office or whoever looks after sponsors can.";
    default: return e?.status ? "That didn't work. Please try again." : "We couldn't reach SCRBRD. Try again: if it did go through, it isn't done twice.";
  }
}

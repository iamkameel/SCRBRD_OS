/**
 * THE LAST BALL (Kameel, 27 Dec 2026: "an easy way to toggle to last ball to
 * ensure that the placement was correct"). What the board's small field says of
 * a ball, what of it may be put right on the pad, and the log once it is.
 *
 * Only the stroke moves: the shot, how the bat met it, and where it went. It is
 * the ball taken back and the same ball again, under a new id, in ONE step: the
 * log never stands without it. A ball still waiting on this phone is taken back
 * by a void as well, not cut out and withdrawn as Undo does (undoOnPad): a
 * withdrawal can fail, and would put back a ball that is already there again.
 * So the server is sent the ball, the void, and the ball, in that order, and at
 * no point of it do two stand. One it refused was never there: it is let go.
 */
import { KIND, NO_CONTACT_SHOTS, PLACEMENT_NULL, hitForNone, isWicketBall, lastUndoableIndex, standing } from "@scrbrd/scoring";
import { undoOnPad } from "@scrbrd/sync";
import { padPlace, placementOf } from "./delivery.js";
import { areaWords } from "./field.js";
import { isOut } from "./format.js";
import { ALL_SHOTS_FLAT, CONTACTS } from "./shots.js";
import { undoTogether } from "./umpiresOver.js";

/** What a ball says of its stroke, and nothing else of it. */
export const STROKE = Object.freeze(["shot", "contact", "theta", "radius", "placementSource", "placementNull", "closePosition", "captureProfile", "seg", "zone"]);
const PLACE = STROKE.slice(2);

/** @typedef {{ shot: string | null, met: string | null, point: any | null, nowhere: boolean }} Said  the shot; how the bat met it where it was not clean; the place, or that it went nowhere */

/** A ball's stroke, as the pad's own keys would have said it. @param {any} b @returns {Said} */
export function saidOf(b) {
  const met = b.contact && b.contact !== "middle" ? b.contact : null;
  const placed = b.theta != null || b.seg != null;
  return {
    shot: b.shot ?? null, met,
    point: placed ? Object.fromEntries(PLACE.map((k) => [k, b[k] ?? null])) : null,
    nowhere: !placed && met !== "beat" && b.shot !== "leave" && b.captureProfile === "full"
      && (b.placementNull === PLACEMENT_NULL.NOT_APPLICABLE || (met === "body" && b.placementNull === PLACEMENT_NULL.NO_CONTACT)),
  };
}

/** What `said` makes of this ball's stroke: as the pad records it (padPlace), for the runs the ball already has. @param {any} b @param {Said} said */
export function strokeOf(b, { shot, met, point, nowhere }) {
  const none = !b.value && hitForNone(b);
  const place = placementOf(shot, null, null, padPlace(shot, met, { point, nowhere, dot: !b.value && !none, none }));
  return Object.fromEntries(STROKE.map((k) => [k, k === "shot" ? shot : /** @type {any} */ (place)[k] ?? null]));
}

/** Is it another stroke? @param {any} a @param {any} b */
export const sameStroke = (a, b) => STROKE.every((k) => (a[k] ?? null) === (b[k] ?? null));

/**
 * What may be chosen follows the runs, or the ball would be of another type:
 * runs off the bat stay off it, clean or an edge; byes stay missed or left; leg
 * byes stay off the pads or body. With no run, anything.
 * @param {any} b  @returns {{ met: string[], leave: boolean, place: boolean, words: string } | null}  null: no shot is asked of this ball
 */
export function mayBe(b) {
  if (isWicketBall(b)) return null;
  const n = b.value ?? 0;
  if (b.type === "run" && !n) return { met: CONTACTS.map((c) => c.id), leave: true, place: true, words: "No run" };
  if (b.type === "run") return { met: ["outside_edge", "inside_edge", "top_edge"], leave: false, place: true, words: `${n} ${n === 1 ? "run" : "runs"} off the bat` };
  if (b.type === "B") return { met: ["beat"], leave: true, place: false, words: `${n} ${n === 1 ? "bye" : "byes"}: missed or left` };
  if (b.type === "LB") return { met: ["body"], leave: false, place: true, words: `${n} leg ${n === 1 ? "bye" : "byes"}: off the pads or body` };
  return null;
}

/** One more thing said of the ball, kept inside what its runs allow. @param {any} b @param {Said} was @param {{shot?: string, met?: string, point?: any, nowhere?: boolean}} next @returns {Said} */
export function sayOfBall(b, was, next) {
  const may = mayBe(b);
  if (!may) return was;
  const gone = { point: null, nowhere: false };
  if (next.shot != null) {
    if (next.shot === "leave") return may.leave ? { shot: "leave", met: null, ...gone } : was;
    const met = b.type === "B" ? "beat" : b.type === "LB" ? "body" : was.met;
    return { ...was, shot: next.shot, met };
  }
  // He did something at it after all: it was not left.
  const shot = was.shot === "leave" ? null : was.shot;
  if (next.met != null) {
    if (!may.met.includes(next.met)) return was;
    if (next.met === "beat") return { shot, met: "beat", ...gone };
    return { ...was, shot, met: was.met === next.met && b.type === "run" ? null : next.met };
  }
  if (!may.place) return was;
  const met = b.type === "LB" ? "body" : was.met === "beat" ? null : was.met;
  return next.nowhere ? { shot, met, point: null, nowhere: true } : { shot, met, point: next.point, nowhere: false };
}

const EXTRA = /** @type {Record<string, string>} */ ({ Wd: "Wide", Nb: "No ball", B: "Bye", LB: "Leg bye" });
/**
 * A ball's stroke in words: the shot, how the bat met it, where it went. Only
 * what was recorded; `place` is there for any ball, and says it when nothing was.
 * @param {any} b  @param {string} hand  the batter's who faced it
 * @returns {{ shot: string | null, met: string | null, place: string }}
 */
export function ballSaid(b, hand) {
  const shot = b.shot === "leave" ? "Left" : ALL_SHOTS_FLAT.find((s) => s.id === b.shot)?.label ?? null;
  const met = CONTACTS.find((c) => c.id === b.contact)?.label ?? null;
  const where = areaWords(b, hand)?.split(" · ")[0] ?? null;
  if (where) return { shot, met, place: where };
  if (b.type === "Wd" || b.type === "Nb") return { shot, met, place: EXTRA[b.type] };
  if (b.shot === "leave") return { shot, met: null, place: "To the keeper" };
  if (b.contact === "beat") return { shot, met: null, place: "Missed" };
  if (saidOf(b).nowhere) return { shot, met, place: "Didn’t travel" };
  if (met) return { shot, met: null, place: met };
  if (EXTRA[b.type]) return { shot, met, place: EXTRA[b.type] };
  if (isOut(b)) return { shot, met, place: "Wicket" };
  if (!b.value && !NO_CONTACT_SHOTS.has(b.shot) && !hitForNone(b) && b.placementNull === PLACEMENT_NULL.NO_CONTACT) return { shot, met, place: "Missed or left" };
  return { shot, met, place: "No place said" };
}

/** The over being bowled, or between overs the one just ended: its balls, oldest first. @param {any} inn @returns {any[]} */
export const ballsThisOver = (inn) => (inn?.overLog?.[inn.overLog.length - 1]?.balls ?? []).filter((/** @type {any} */ b) => b.type !== "Pen");

/**
 * Why this ball is only shown, in words; null where it may be put right: the
 * last thing in the book is that ball, by itself, and it is one with a stroke.
 * @param {any[]} log  the innings' log  @param {any[]} balls  ballsThisOver()  @param {number} k  which of them
 * @returns {string | null}
 */
export function whyOnlyShown(log, balls, k) {
  const b = balls[k];
  if (!b) return "No ball yet.";
  const after = "After the match: “Ask for a correction”, in the Match Centre.";
  if (k < balls.length - 1) return `Only the last ball is put right here. ${after}`;
  if (isWicketBall(b)) return `To change a wicket, Undo it and score it again. ${after}`;
  if (!mayBe(b)) return `No shot is asked of a ${EXTRA[b.type]?.toLowerCase() ?? "ball like this"}.`;
  const last = standing(log).at(-1)?.ev;
  if (last?.kind !== KIND.BALL || last.id == null || last.id !== b.id || log[lastUndoableIndex(log)]?.id !== b.id || undoTogether(log).count !== 1)
    return `Something has been recorded since. Undo it to put this ball right. ${after}`;
  return null;
}

/**
 * The log with the last ball put right: null where it may not be.
 * @param {any[][]} events @param {number} curIn @param {string} id  the ball he was looking at
 * @param {any} stroke  strokeOf()
 * @param {import("@scrbrd/scoring").OutboxView | null} outbox  as Undo asks it
 * @param {() => string} mint
 * @returns {{log: any[][], again: any, discard: string | null} | null}
 */
export function putRight(events, curIn, id, stroke, outbox, mint) {
  const log = events[curIn] ?? [], last = standing(log).at(-1)?.ev;
  if (last?.kind !== KIND.BALL || last.id !== id || log[lastUndoableIndex(log)]?.id !== id || undoTogether(log).count !== 1) return null;
  const undone = undoOnPad(events, curIn, outbox && { isHeld: (k) => outbox.isHeld(k), isUnsent: () => false }, mint);
  if (undone.target?.id !== id || (undone.action !== "void" && undone.action !== "drop")) return null;
  const { seq: _seq, ...ball } = last;
  const again = { ...ball, ...Object.fromEntries(STROKE.map((k) => [k, stroke[k] ?? null])), innings: curIn, id: mint() };
  const next = [...undone.log];
  next[curIn] = [...next[curIn], again];
  return { log: next, again, discard: undone.discard };
}

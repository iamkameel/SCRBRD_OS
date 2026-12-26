import { saClock, saDate } from "./saTime.js";

/**
 * Hurt, off the field (db/226): the words, and what the coach's screen draws of a boy from what the server holds and
 * what this phone has not sent. No diagnosis is held anywhere, so none can be drawn.
 */

/** What a boy's availability says while it stands. */
export const NOT_YET = "Can't be picked yet";

const dayWords = (/** @type {string} */ iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Johannesburg" });

/** "Off the field since 11:20", or "Came off at 11:20 and went back on at 11:40". @param {{offAt: string, backAt: string | null}} h */
export const whenWords = (h) => (h.backAt ? `Came off at ${saClock(h.offAt)} and went back on at ${saClock(h.backAt)}` : `Off the field since ${saClock(h.offAt)}`);

/** For somebody who was not there: the day, and the side he was playing for. @param {{offAt: string, backAt: string | null, team: string | null, steps?: any[]}} h */
export const lookWords = (h) => `Came off hurt on ${dayWords(h.offAt)} at ${saClock(h.offAt)}${h.team ? `, playing for the ${h.team}` : ""}. ${h.backAt ? `Went back on at ${saClock(h.backAt)}.` : h.steps?.some((/** @type {any} */ s) => s.kind === "back_on" && !s.undoneAt) ? "Went back on, and came off again." : "Did not go back on."}`;

const REFUSED = /** @type {Record<string, string>} */ ({
  not_permitted: "The server says you can't record this for him. His side's coach, assistant coach or team manager can.",
  not_in_side: "He isn't on the team sheet for this match, so it wasn't recorded.",
  not_that_day: "That time isn't on the day of the match.",
  not_yours: "Somebody else recorded this, or what happened to him, so you can't take it back. The school's medical staff or the director of sport can.",
  too_late: "It can only be taken back on the same day. The school's medical staff can close it.",
  nothing_standing: "There is nothing recorded for him now.",
  medical_ends_it: "The school has medical staff on SCRBRD now, so they close this.",
  family_cannot_record: "He is your own child, so somebody else must do this.",
  module_off: "Your school has switched Injuries off.",
  no_such_record: "This has already been closed.",
});
/** @param {string | undefined} code */
export const hurtRefusal = (code) => REFUSED[code ?? ""] ?? "That didn't save. Try again.";

/**
 * The boys of this match who came off hurt, as his coach sees them: the server's rows with what is kept on this phone
 * laid over them, in the order he said it.
 * @param {any[]} rows  the `hurt_off` read for the match, adapted
 * @param {import("./hurtKept.js").HurtEntry[]} kept  @param {string} matchId
 * @returns {{playerId: string, name: string | null, offAt: string, backAt: string | null, row: any | null, waiting: boolean, tried: boolean, refused: import("./hurtKept.js").HurtEntry | null}[]}
 */
export function hurtNow(rows, kept, matchId) {
  const out = new Map((rows ?? []).filter((r) => r.matchId === matchId).map((r) => [r.playerId,
    { playerId: r.playerId, name: r.name, offAt: r.offAt, backAt: r.backAt, row: r, waiting: false, tried: false, refused: null }]));
  // The whole record being taken back by the first-aid door (db/239): the coach's undo of the first-aider's word.
  for (const e of kept) if (e.matchId === matchId && e.word === "undo" && !e.refused && out.get(e.playerId)?.row?.id === e.step) out.delete(e.playerId);
  for (const e of kept.filter((x) => x.matchId === matchId && !x.aid)) {
    const iso = new Date(e.at).toISOString();
    const was = out.get(e.playerId);
    if (e.refused) {
      out.set(e.playerId, { ...(was ?? { playerId: e.playerId, name: null, offAt: iso, backAt: null, row: null, waiting: false, tried: false }), refused: e });
      continue;
    }
    if (e.word === "mistake") { out.delete(e.playerId); continue; }
    const next = was ?? { playerId: e.playerId, name: null, offAt: iso, backAt: null, row: null, refused: null };
    out.set(e.playerId, { ...next, backAt: e.word === "back_on" ? iso : null, waiting: true, tried: e.tried === true });
  }
  return [...out.values()].sort((a, b) => a.offAt.localeCompare(b.offAt));
}

/** A clock time today in South Africa as an instant, or null where it is not a time or is still to come. @param {string} hhmm @param {number} now */
export function todayAt(hhmm, now) {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const t = Date.parse(`${saDate(now)}T${hhmm}:00+02:00`);
  // The minute he taps in is not in the future.
  return Number.isFinite(t) && t < now + 60000 ? Math.min(t, now) : null;
}

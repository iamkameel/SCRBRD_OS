/**
 * The board for a log this phone holds, with no player named (the scorer's
 * home, R0). Its own module so the stores (lib/pilot.js, lib/practice.js)
 * can hand the home a board and never the log behind it (review S6), and
 * lib/scorerDay.js can still fold a log in its tests. Pure.
 */
import { foldPad } from "../scorer/penalty.js";
import { boardFromInnings } from "../scorer/boardData.js";
import { standingOf } from "./superOver.js";

// ── The board, from the phone's own log ──────────────────────────────

/**
 * The board for a log this phone holds: the innings in play, folded as the
 * pad folds it, drawn with no player's name (no batters, no bowler, no last
 * wicket). Null when the log holds no innings yet, or does not fold.
 * @param {any[][] | null | undefined} events  the pad's log, one array per innings
 * @param {{curIn?: number | null, overs?: number | null}} [o]
 */
export function boardOfLog(events, { curIn = null, overs = null } = {}) {
  if (!Array.isArray(events)) return null;
  let innings;
  try { innings = foldPad(events, {}); } catch { return null; }
  if (!Array.isArray(innings)) return null;
  const at = Number.isInteger(curIn) && innings[/** @type {number} */ (curIn)]?.battingTeam ? /** @type {number} */ (curIn)
    // Never past the innings in play: a toss taken back leaves only the pad's note of who bats next.
    : innings.reduce((last, inn, i) => (inn?.battingTeam && !(Number.isInteger(curIn) && i > /** @type {number} */ (curIn)) ? i : last), -1);
  const inn = at >= 0 ? innings[at] : null;
  if (!inn?.battingTeam) return null;
  const o = Number.isFinite(overs) && /** @type {number} */ (overs) > 0 ? /** @type {number} */ (overs) : inn.overs ?? 20;
  const target = at >= 1 ? (inn.target ?? (Number.isFinite(innings[0]?.runs) ? innings[0].runs + 1 : null)) : null;
  const b = boardFromInnings(inn, { target, overs: o, standing: standingOf(innings, at) });
  if (!b) return null;
  return { team: b.team, total: b.total, wickets: b.wickets, overs: b.overs, sub: b.sub ?? undefined, state: b.state ?? undefined, thisOver: b.thisOver, toCome: b.toCome, lastOver: b.lastOver };
}


/**
 * The phone's own log as a fold, for the match card (lib/matchCard.js cardModel's `fold`): each innings that has a
 * side in, folded as the pad folds it. A fixture this phone has scored has started, whatever the server last said
 * of it (Kameel, 17 Dec 2026: a card with 7/0 read "Not started"). Null when nothing is in.
 * @param {any[][] | null | undefined} events
 * @returns {{innings: any[]} | null}
 */
export function foldOfLog(events) {
  if (!Array.isArray(events)) return null;
  let innings;
  try { innings = foldPad(events, {}); } catch { return null; }
  if (!Array.isArray(innings)) return null;
  const played = innings.filter((i) => i?.battingTeam);
  return played.length ? { innings: played } : null;
}

/**
 * What the scorer recorded in a log this phone holds (§3.9's plain record):
 * the deliveries he scored, less any he took back, and the corrections, each
 * a `void` of an event already sent (a Practice Match's undo cuts the ball
 * from the log instead, and leaves nothing to count). Counts only: no name,
 * no figure of anybody's.
 * @param {any[][] | null | undefined} events
 * @returns {{balls: number, corrections: number}}
 */
export function scoredOf(events) {
  const all = (Array.isArray(events) ? events : []).flatMap((evs) => (Array.isArray(evs) ? evs : [])).filter((e) => e && typeof e === "object");
  const voids = all.filter((e) => e.kind === "void");
  const gone = new Set(voids.map((e) => e.target).filter((t) => typeof t === "string"));
  return { balls: all.filter((e) => e.kind === "ball" && !(typeof e.id === "string" && gone.has(e.id))).length, corrections: voids.length };
}

/**
 * One match as the scorer's home is handed it by its store (lib/pilot.js
 * pilotHomeRows, lib/practice.js practiceHomeRows): its title, its innings'
 * scores, whether it is over, its board, and the few record fields the home
 * reads (a Pilot Match's call-off and ending, its overs). Never the log, the
 * roster, the squads or a player (review S6). `logError`: a record with no
 * log this phone could read (review S5).
 * @param {string} id @param {any} meta @param {any} log
 * @param {{title: string, lines: any[], complete: boolean, savedAt: number | null}} sum  the store's summarise()
 * @param {{logSaved?: boolean}} [o]  whether this phone holds a log key for it at all
 */
export function homeRow(id, meta, log, sum, { logSaved = true } = {}) {
  const p = meta?.pilot ?? null;
  return {
    id, title: sum.title, lines: sum.lines, complete: sum.complete, savedAt: sum.savedAt,
    hasEvents: (Array.isArray(log?.events) ? log.events : []).some((e) => Array.isArray(e) && e.length),
    // A log key this phone has and could not read; not a record saved before its first log save (re-check 1).
    logError: !!meta && logSaved && !log,
    board: boardOfLog(log?.events, { curIn: log?.curIn ?? null, overs: meta?.match?.overs ?? log?.cfg?.overs ?? null }),
    scored: scoredOf(log?.events),
    meta: {
      match: { overs: meta?.match?.overs ?? null },
      ...(p ? { pilot: { server: p.server ?? null, callOff: p.callOff ?? null, abandoned: p.abandoned === true, finished: p.finished === true } } : {}),
    },
  };
}

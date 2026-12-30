import { KIND, OVER_CALL, voidedIds, foldName, lawsRefusal, overCall, battingSide } from "@scrbrd/scoring";

/**
 * What the pad offers for the umpire's over (Law 17.5) and a side that isn't
 * eleven (Law 13.4). Pure: every answer is asked of the Laws the server asks,
 * over the log the pad holds, so a key is drawn only where it will be taken.
 */

/**
 * The umpire's word on the over's count, as an event, where he may say it now.
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @returns {{over: any | null, oneMore: any | null, bowlerName: string}}  each the event to write, or null
 */
export function umpireCalls(match, curIn) {
  const inn = match.innings[curIn];
  const last = inn?.ballLog?.[inn.ballLog.length - 1]?.bowlerId ?? null;
  const may = (/** @type {any} */ ev) => (inn && lawsRefusal(match, ev) == null ? ev : null);
  return {
    over: may(overCall({ innings: curIn, call: OVER_CALL.OVER, bowler: inn?.bowler ?? null })),
    oneMore: may(overCall({ innings: curIn, call: OVER_CALL.ONE_MORE, bowler: last })),
    bowlerName: foldName(inn, last, "the same bowler"),
  };
}

/** Who on the innings' list has not been in, as {id, name}. @param {any} inn */
export function notBeenIn(inn) {
  const been = new Set((inn?.batsmen ?? []).map((/** @type {any} */ b) => b.id));
  return (inn?.squad ?? []).map((/** @type {any} */ p) => (typeof p === "string" ? { id: p, name: p } : { id: p?.id ?? p?.name, name: p?.name ?? String(p?.id) }))
    .filter((/** @type {any} */ p) => p.id != null && !been.has(p.id));
}

/**
 * "No more batters": the event, and what the scorer is told before he says it.
 * On a side the coach named, whoever has not been in is absent. On a list that
 * is no side (a roster), nobody is called absent: they may never have been
 * picked. Nor on a named list of more than eleven, but for those the scorer
 * has already said are not here: who was left out is not on this phone. `ask` is true once everyone listed has been in: the pad asks then.
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @returns {{event: any, words: string, ask: boolean} | null}  null where the Laws would not take it
 */
export function noMoreBatters(match, curIn) {
  const inn = match.innings[curIn];
  if (!inn) return null;
  const left = notBeenIn(inn);
  const said = new Set((inn.absent ?? []).map((/** @type {any} */ p) => p.id));
  const absent = inn.side === "listed" ? [] : (inn.squad?.length ?? 0) > 11 ? left.filter((/** @type {any} */ p) => said.has(p.id)) : left;
  const event = battingSide({ innings: curIn, last: true, absent: absent.map((p) => p.id) });
  if (lawsRefusal(match, event) != null) return null;
  const down = `${inn.wickets} ${inn.wickets === 1 ? "wicket" : "wickets"} down and nobody left to come in: the innings ends.`;
  const who = absent.length === 0 ? "" : absent.length === 1 ? ` ${absent[0].name} is absent, not out.`
    : ` Absent, not out: ${absent.map((p) => p.name).join(", ")}.`;
  return { event, words: down + who, ask: left.length === 0 && (inn.squad?.length ?? 0) > 0 };   // with nobody listed, it never asks
}

/**
 * How many are batting, said by the scorer. Null where the Laws would not take it.
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @param {{size: number, absent?: string[]}} said
 */
export function sideOf(match, curIn, { size, absent = [] }) {
  const ev = battingSide({ innings: curIn, size, absent });
  return lawsRefusal(match, ev) == null ? ev : null;
}

/**
 * What sends a batter in. A boy said to be absent who turns up is one more in
 * the side (Law 13.4), so the side is said again before he is; otherwise the
 * innings would end a wicket early, with two still in. In a side already
 * eleven he makes it no bigger, and is absent no longer.
 *
 * Once the scorer has said how many are batting, a boy typed in is one of
 * them, not one more: the number is said again after him, as he said it. Where
 * that many have already been in, he is one more and the number moves.
 *
 * Two events, one tap, and one Undo (undoTogether).
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @param {any} id  who is coming in  @param {any} batters  the event that sends him
 * @returns {any[]}
 */
export function comingIn(match, curIn, id, batters) {
  const inn = match.innings[curIn];
  if (!inn) return [batters];
  const absent = (inn.absent ?? []).map((/** @type {any} */ p) => p.id);
  if (absent.includes(id)) {
    const side = sideOf(match, curIn, { size: Math.min(11, inn.sideSize + 1), absent: absent.filter((/** @type {any} */ x) => x !== id) });
    return side ? [side, batters] : [batters];
  }
  const typed = !notBeenIn(inn).some((/** @type {any} */ p) => p.id === id) && !(inn.batsmen ?? []).some((/** @type {any} */ b) => b.id === id);
  if (!typed || !sizeSaid(match.events[curIn]) || (inn.batsmen?.length ?? 0) >= inn.sideSize) return [batters];
  return [batters, battingSide({ innings: curIn, size: inn.sideSize, absent })];
}

/** The log without what was undone. @param {any[]} [log] */
const standing = (log = []) => {
  const gone = voidedIds(log);
  return log.filter((e) => e.kind !== KIND.VOID && !(e.id != null && gone.has(e.id)));
};

/** Has the scorer said how many are batting? @param {any[]} [log] */
const sizeSaid = (log) => standing(log).some((e) => e.kind === KIND.BATTING_SIDE && e.size != null);

/** Two events of one tap carry one moment; a person cannot use two sheets in this. */
const ONE_TAP_MS = 100;

/**
 * What one Undo takes back: usually the last event; two where one tap wrote
 * two: a batter and the side's number (comingIn), a bowler and the keeper named
 * with him, or a ball and the five
 * penalty runs it cost (deliberate short running, an offence on a ball). `shown`
 * is what the key names: the boy, not the number; the runs, said to be with
 * their ball; the bowler, not the gloves that changed hands with him.
 * @param {any[]} [log]  one innings' log
 * @returns {{count: 1 | 2, shown: any | null}}
 */
export function undoTogether(log = []) {
  const [prev, last] = standing(log).slice(-2);
  if (!prev || !last || !Number.isFinite(prev.clientTs) || !(Math.abs(last.clientTs - prev.clientTs) < ONE_TAP_MS)) return { count: 1, shown: null };
  const two = [prev, last], of = (/** @type {string} */ kind) => two.find((e) => e.kind === kind);
  if (of(KIND.BATTERS) && two.some((e) => e.kind === KIND.BATTING_SIDE && e.size != null)) return { count: 2, shown: of(KIND.BATTERS) };
  // The keeper picked to bowl and who has the gloves now, or his spell over and the gloves back: one answer, in one sheet.
  if (prev.kind === KIND.BOWLER && last.kind === KIND.KEEPER) return { count: 2, shown: prev };
  if (of(KIND.BALL) && of(KIND.PENALTY)) return { count: 2, shown: { ...of(KIND.PENALTY), withBall: true } };
  return { count: 1, shown: null };
}

/** "Absent: A Boy, B Boy", or null. @param {any} inn */
export const absentWords = (inn) => (inn?.absent?.length ? `Absent: ${inn.absent.map((/** @type {any} */ p) => p.name).join(", ")}` : null);

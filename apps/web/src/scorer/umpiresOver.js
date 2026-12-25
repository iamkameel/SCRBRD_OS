import { OVER_CALL, foldName, lawsRefusal, overCall, battingSide } from "@scrbrd/scoring";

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
 * picked. `ask` is true once everyone listed has been in: the pad asks then.
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @returns {{event: any, words: string, ask: boolean} | null}  null where the Laws would not take it
 */
export function noMoreBatters(match, curIn) {
  const inn = match.innings[curIn];
  if (!inn) return null;
  const left = notBeenIn(inn);
  const absent = inn.side === "listed" ? [] : left;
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
 * innings would end a wicket early, with two still in.
 * @param {{innings: any[], events: any[]}} match @param {number} curIn
 * @param {any} id  who is coming in  @param {any} batters  the event that sends him
 * @returns {any[]}
 */
export function comingIn(match, curIn, id, batters) {
  const inn = match.innings[curIn];
  if (!inn?.absent?.some((/** @type {any} */ p) => p.id === id)) return [batters];
  const side = sideOf(match, curIn, { size: inn.sideSize + 1, absent: inn.absent.map((/** @type {any} */ p) => p.id).filter((/** @type {any} */ x) => x !== id) });
  return side ? [side, batters] : [batters];
}

/** "Absent: A Boy, B Boy", or null. @param {any} inn */
export const absentWords = (inn) => (inn?.absent?.length ? `Absent: ${inn.absent.map((/** @type {any} */ p) => p.name).join(", ")}` : null);

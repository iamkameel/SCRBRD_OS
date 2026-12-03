/**
 * The check book's doors on the server (SECOND_SCORER, db/183): what a page
 * asks, and nothing of the outbox. lib/checkBook.js re-exports them for the pad.
 */
import { api } from "./api.js";

/** @param {string} matchId */
export const checkBookState = (matchId) => api(`/api/matches/${matchId}/check-book`);
/** @param {string} matchId */
export const openCheckBook = (matchId) => api(`/api/matches/${matchId}/check-book/open`, { method: "POST", body: {} });
/** @param {string} matchId */
export const checkBookOvers = (matchId) => api(`/api/matches/${matchId}/check-book/overs`, { timeoutMs: 8000 });
/** @param {string} matchId @param {{innings: number, over: number, outcome: "settled"|"waived", trigger: string, note?: string}} b */
export const settleOver = (matchId, b) => api(`/api/matches/${matchId}/check-book/settle`, { method: "POST", body: b });
/** @param {string} matchId */
export const checkBookSides = (matchId) => api(`/api/matches/${matchId}/check-book/sides`);

// The decider's doors (TWO_PHONES R5, SECOND_SCORER §3.5): the comparison and
// the three decisions. The server decides who may (check_book_decider(),
// quarantine_resolve(), db/136 and db/183) and answers a refusal as
// {ok: false, reason} on a 200.
/** @param {string} matchId */
export const readBooks = (matchId) => api(`/api/matches/${matchId}/second-account`);
/** @param {string} matchId @param {(string|number)[]} ids @param {string} [note] */
export const penStands = (matchId, ids, note) => api(`/api/matches/${matchId}/second-account/pen-stands`,
  { method: "POST", body: { ids, note: note || undefined } });
/** @param {string} matchId @param {(string|number)[]} ids @param {string} note */
export const checkBookRight = (matchId, ids, note) => api(`/api/matches/${matchId}/second-account/other-phone-right`,
  { method: "POST", body: { ids, note } });
/** @param {string|number} heldId @param {string} [note] */
export const penMissed = (heldId, note) => api(`/api/quarantine/${heldId}/resolve`,
  { method: "POST", body: { accept: true, note: note || undefined } });

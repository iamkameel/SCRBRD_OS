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

/**
 * Recording a session's load (Squad): the pure half of views/loadentry.jsx.
 *
 * POST /api/load-entry decides: who may, for whom, which day. A net or a training
 * session is said as a band and never counted; a match scored on paper elsewhere
 * is its scorebook's count (db/60). A wrong one is put right by a new entry that
 * names the one it replaces: the boy, the day and the kind stay as they were.
 */
import { humanDay } from "./format.js";

export const LOAD_KINDS = Object.freeze([["nets", "Nets"], ["training", "Training"], ["match_elsewhere", "A match scored on paper"]]);
export const LOAD_BANDS = Object.freeze([["lt12", "Under 12"], ["12_24", "12 to 24"], ["24_36", "24 to 36"], ["36plus", "36 or more"]]);
export const LOAD_EFFORTS = Object.freeze([["low", "Low"], ["medium", "Medium"], ["high", "High"]]);
const word = (/** @type {readonly (readonly string[])[]} */ list, /** @type {string} */ k) => list.find(([v]) => v === k)?.[1] ?? k;

/** @typedef {{ playerId: string, kind: string, onDate: string, band: string, units: string, effort: string, minutes: string }} LoadForm */

const whole = (/** @type {string} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => /^\d+$/.test(v.trim()) && Number(v) >= lo && Number(v) <= hi;

/** What the form is missing, or null. @param {LoadForm} f @param {string} today */
export function loadProblem(f, today) {
  if (!f.playerId) return "Choose the boy.";
  if (!f.onDate) return "Say which day.";
  if (f.onDate > today) return "That day hasn't come yet.";
  if (f.kind === "match_elsewhere" ? !whole(f.units, 0, 1000) : !f.band) return f.kind === "match_elsewhere" ? "Give the balls he bowled, from the scorebook." : "Say about how many balls.";
  if (f.minutes.trim() && !whole(f.minutes, 1, 600)) return "Minutes must be a whole number from 1 to 600.";
  return null;
}

/** @param {LoadForm} f @param {string | null} [supersedes]  the entry this one puts right */
export function loadBody(f, supersedes = null) {
  return { playerId: f.playerId, kind: f.kind, onDate: f.onDate, ...(f.kind === "match_elsewhere" ? { units: Number(f.units) } : { band: f.band }),
    ...(f.effort ? { effort: f.effort } : {}), ...(f.minutes.trim() ? { minutes: Number(f.minutes) } : {}), ...(supersedes ? { supersedes } : {}) };
}

/** "Nets, 12 to 24 balls, medium effort, 45 minutes": an entry in words. @param {Omit<LoadForm, "playerId" | "onDate">} e */
export const loadWords = (e) => [word(LOAD_KINDS, e.kind), `${e.kind === "match_elsewhere" ? e.units : word(LOAD_BANDS, e.band).toLowerCase()} balls`,
  e.effort && `${e.effort} effort`, e.minutes && `${e.minutes} minutes`].filter(Boolean).join(", ");

/** @param {string} name @param {LoadForm} f */
export const loadAsk = (name, f) => `${name}, ${humanDay(f.onDate)}: ${loadWords(f)}?`;

/** A load recorded for the wrong boy, taken back: the question. @param {string} name @param {LoadForm} e */
export const takeBackAsk = (name, e) => `Take this load back from ${name}? ${humanDay(e.onDate)}: ${loadWords(e)}. It stays on this list as taken back, and counts in none of his figures. If it was another boy's, record it for him.`;

/** @param {any} e  what was thrown */
export function loadRefusal(e) {
  if (e?.status == null) return "Could not reach SCRBRD, so this may not be saved. Check the list below before you try again.";
  if (e.status === 401) return "Your session has ended. Sign in again. Nothing was saved.";
  if (e?.code === "module_disabled") return "Workload monitoring is switched off at this school. Nothing was saved.";
  if (e?.code === "already_taken_back") return "Somebody has taken that load back already. Nothing was saved.";
  if (e?.code === "already_put_right") return "Somebody has put that load right already. Look at the list again. Nothing was saved.";
  if (e?.code === "no_such_entry") return "That load isn't one you may read now. Nothing was saved.";
  if (e.status === 403) return "You may not record a load for him. Nothing was saved.";
  return "That was refused. Nothing was saved.";
}

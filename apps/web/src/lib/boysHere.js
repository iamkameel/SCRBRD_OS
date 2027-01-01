/**
 * The boys with no email whose pages this phone opens (db/267, BOY_NO_EMAIL.md H5):
 * the first name each was added under, and which key is his. It is the phone's own list;
 * the server gives none. The keys are lib/deviceKey.js's, and a name opens nothing.
 */
import { keyKept, pinPhone } from "./standing.js";

const KEY = "scrbrd:boys", OPENED = "scrbrd:open";
/** @typedef {{ key: string, first: string }} BoyHere */
const read = (/** @type {string} */ k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (/** @type {string} */ k, /** @type {string | null} */ v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* it asks for a sign-in after a refresh */ } };

/** @returns {BoyHere[]} */
export function boysHere() {
  try { const v = JSON.parse(read(KEY) ?? "[]"); return Array.isArray(v) ? v.filter((b) => typeof b?.key === "string" && typeof b.first === "string") : []; } catch { return []; }
}
/** @param {BoyHere[]} boys */
export const noteBoys = (boys) => write(KEY, boys.length ? JSON.stringify(boys) : null);
/** Opened now, does it ask who he is before anything else? Not while somebody with an email is kept signed in on it. */
export const asksWho = () => boysHere().length > 1 && (!keyKept() || pinPhone());
/** The key that opened a page here last. Written at each opening, so a page of another boy's in another tab hears of it. */
export const lastOpen = () => read(OPENED);
export const noteOpened = (/** @type {string} */ key) => write(OPENED, key);
/** The first word of a name. @param {unknown} name */
export const firstOf = (name) => String(name ?? "").trim().split(/\s+/)[0] ?? "";

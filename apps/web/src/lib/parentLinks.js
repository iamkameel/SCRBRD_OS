/**
 * Parent links and the office (db/216), in words: the mark "parents are linked
 * by the office only", and the parent links to read. Pure: no React, no clock.
 */
import { dayMonthYear } from "./recognitionWords.js";

/** What the mark does, said beside the control that sets it. */
export const MARK_WORDS = "Nobody is linked to him from the family list or by his coach. The office links each parent by hand, after seeing them. Nobody outside the office, the principal and the safeguarding officers is told, and no reason is kept here: keep that on the school's own file.";

const DOORS = Object.freeze({
  list: "from the family list", request: "on a request", coach: "by the coach's Confirm", office: "added by the office or an import",
});

/** Who linked or ended it, and by which door. @param {any} r */
export function linkRowWords(r) {
  const on = dayMonthYear(r.at);
  // His own family's row: when, and no more.
  if (r.family) return `${r.what === "ended" ? "Ended" : "Linked"} ${on}`;
  if (r.what === "ended") return `Ended ${on} ${r.by ? `by ${r.by}` : "by the system, as he left or came of age"}`;
  return `Linked ${on}, ${DOORS[/** @type {keyof typeof DOORS} */ (r.door)] ?? ""}${r.by ? `, ${r.by}` : ""}`;
}

/** Who has read it, or who will. @param {any} r */
export function linkReadWords(r) {
  if (r.readBy) return `Read by ${r.readBy}, ${dayMonthYear(r.readAt)}`;
  if (r.family) return "Not read yet. You are family of this boy, so somebody else reads it.";
  if (!r.yours) return "Not read yet";
  return r.what === "ended" ? "Not read yet. You ended this one, so somebody else reads it."
    : "Not read yet. You made this link or corrected the parent's email address, so somebody else reads it.";
}

/** What "I have read these" signs: the rows on the screen, not his own, not his family's and not read already. @param {any[]} rows */
export function toSign(rows) {
  const open = rows.filter((r) => !r.readBy && !r.yours && !r.family);
  const ids = (/** @type {string} */ what) => open.filter((r) => r.what === what).map((r) => r.id);
  return { count: open.length, made: ids("made"), ended: ids("ended") };
}

/** How many wait, and how many of them are on the screen. @param {number} waiting @param {number} shown */
export function waitingWords(waiting, shown) {
  if (!waiting) return "Nothing to read.";
  const n = waiting === 1 ? "One link to read" : `${waiting} links to read`;
  return shown < waiting ? `${n}. These are the oldest ${shown}; the rest follow when these are signed.` : waiting === 1 ? `${n}.` : `${n}, oldest first.`;
}

/** The ones he may not read himself. @param {number} n */
export function elsewhereWords(n) {
  if (!n) return null;
  return `${n === 1 ? "One more waits" : `${n} more wait`} for somebody else to read: a link you made or ended yourself, one whose parent's address you corrected, or one to a child of yours.`;
}

/** The day `n` days from an ISO day. @param {string} day @param {number} n */
export const dayPlus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Which boy, where two may share a name. @param {string} name @param {string | null | undefined} team @param {number | null | undefined} bornYear */
export const whichBoy = (name, team, bornYear) => [name, team, bornYear ? `born ${bornYear}` : null].filter(Boolean).join(", ");

/** Beside a boy on the decide screen. @param {boolean | undefined} marked @param {string | null | undefined} endedOn */
export function linkNoteWords(marked, endedOn) {
  const out = [];
  if (marked) out.push("Linked by the office only.");
  if (endedOn) out.push(`A parent's link to him ended on ${dayMonthYear(endedOn)}.`);
  return out.length ? out.join(" ") : null;
}

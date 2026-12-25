/**
 * Parent links and the office (db/216), in words: the mark "parents are linked
 * by the office only", and the week's parent links. Pure: no React, no clock.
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
  if (r.what === "ended") return `Ended ${on} ${r.by ? `by ${r.by}` : "by the system, as he left or came of age"}`;
  return `Linked ${on} ${DOORS[/** @type {keyof typeof DOORS} */ (r.door)] ?? ""}${r.by ? `, ${r.by}` : ""}`;
}

/** Who has read it, or who will. @param {any} r */
export function linkReadWords(r) {
  if (r.readBy) return `Read by ${r.readBy}, ${dayMonthYear(r.readAt)}`;
  return r.yours ? "Not read yet. You did this one, so somebody else reads it." : "Not read yet";
}

/** What "I have read these" signs: the rows on the screen, not his own and not read already. @param {any[]} rows */
export function toSign(rows) {
  const open = rows.filter((r) => !r.readBy && !r.yours);
  const ids = (/** @type {string} */ what) => open.filter((r) => r.what === what).map((r) => r.id);
  return { open: open.length > 0, made: ids("made"), ended: ids("ended") };
}

/** The day `n` days from an ISO day. @param {string} day @param {number} n */
export const dayPlus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Beside a boy on the decide screen. @param {boolean | undefined} marked @param {string | null | undefined} endedOn */
export function linkNoteWords(marked, endedOn) {
  const out = [];
  if (marked) out.push("Linked by the office only.");
  if (endedOn) out.push(`A parent's link to him ended on ${dayMonthYear(endedOn)}.`);
  return out.length ? out.join(" ") : null;
}

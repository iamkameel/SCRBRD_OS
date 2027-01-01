/**
 * TEAM INVITE LINKS, the client's small pure part (docs/design/INVITE_LINKS.md;
 * the API is its section 10). No React, no network: the share screen
 * (views/inviteLinks.jsx), the join page (auth/JoinLink.jsx) and the join form
 * (auth/NoSchool.jsx) draw from these, and apps/web/test/invites.test.mjs holds
 * them. Not imported by App.jsx: the entry has a ceiling.
 *
 * A LINK GRANTS NOTHING (D3). The token is kept for the Google redirect in
 * sessionStorage, which is gone with the tab, and is dropped the moment the
 * parent has asked, followed or been linked. It is never a child's name, a
 * school's or a side's.
 */

import { missWords } from "./twoWords.js";

/** A link's token: 16 random bytes, base64url, 22 characters. */
export const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const KEY = "scrbrd:invite";

/** The token an address names (/j/<token>), or null. @param {string} pathname */
export function tokenOf(pathname) {
  const m = /^\/j\/([A-Za-z0-9_-]{22})\/?$/.exec(pathname ?? "");
  return m ? m[1] : null;
}

/** The link a parent taps. @param {string} origin @param {string} token */
export const inviteUrl = (origin, token) => `${String(origin).replace(/\/$/, "")}/j/${token}`;

/** What goes in the team's group with the link: no child's name, no coach's. @param {string} teamCode @param {string} schoolName */
export const shareMessage = (teamCode, schoolName) => `Join the ${teamCode} team's matches at ${schoolName} on SCRBRD. Tap to sign in with Google:`;

/** The WhatsApp share address (wa.me/?text=): the message, then the link. */
export const whatsappUrl = (/** @type {string} */ message, /** @type {string} */ url) => `https://wa.me/?text=${encodeURIComponent(`${message} ${url}`)}`;

/** The words for a link's state, and the colour name the screen reads it by. */
export const STATE_WORDS = Object.freeze({
  live: "Live", paused: "Paused", ended: "Ended", withdrawn: "Withdrawn",
});

/** "ends 14 Dec 2026"-style line from the API's date (YYYY-MM-DD), without a time zone's help. @param {string | null | undefined} d */
export function endsLine(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d ?? ""));
  if (!m) return null;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

/** "Thursday 4 February": the day on a poster. @param {string | null | undefined} d YYYY-MM-DD */
export function posterDay(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? ""))
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "") : "";
}
/** How many boys have asked through a poster: a number, and never who has not. @param {number} n */
export const askedLine = (n) => (n === 0 ? "No boy has asked yet." : n === 1 ? "1 boy has asked." : `${n} boys have asked.`);

/**
 * The link to show for a side among the list's rows: the live or paused one,
 * else the newest ended one (the list is newest first within a side), else none.
 * @param {{ teamCode: string, state: string }[]} rows @param {string} team
 */
export function linkFor(rows, team) {
  const mine = (rows ?? []).filter((r) => r.teamCode === team);
  return mine.find((r) => r.state === "live" || r.state === "paused") ?? mine[0] ?? null;
}

/** The counts line: requests, waiting, claims, follows. Counts only; it names nobody. @param {{requests: number, waiting: number, claims: number, follows: number}} r */
export const countsLine = (r) => `${r.requests} requests · ${r.waiting} waiting · ${r.claims} pupil claims · ${r.follows} follows`;

/**
 * What a coach reads after his one go at a boy (db/252). One sentence for everything that did not match: which it was is
 * never said, and never to be guessed from the words.
 * @param {string} code
 */
export function coachSaid(code, tries = null) {
  if (code === "ok") return "Confirmed. His own page opens when his parent says yes too.";
  if (code === "words_wrong") return missWords({ reason: code, tries }) ?? "";
  if (code === "office_answers") return "SCRBRD can't match this one: the office will answer.";
  if (code === "already_answered") return "Somebody has answered this one already.";
  if (code === "not_on_side") return "Choose a boy who is on your side now.";
  if (code === "not_permitted") return "You can't answer for this one. The office will.";
  return "That could not be done. Try again.";
}

/** The words for a refusal: the route's own sentence, else a plain one. @param {any} e */
export function inviteWords(e) {
  if (typeof e?.detail === "string" && e.detail) return e.detail;
  if (e?.status === 401) return "Sign in again.";
  if (e?.status === 403) return "You cannot do that for this side.";
  if (e?.status === 429) return "Too many tries just now. Wait a minute.";
  return "That could not be done. Try again.";
}

/** The start of a day as an ISO instant, for the bulk decline's `since`. @param {string} day YYYY-MM-DD */
export function sinceOf(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * May this person tap Confirm on a side's link? The coach of the side (D5): a `coach` assignment naming the side, as
 * team_invite_coach_of() asks. The team manager makes and shares the link and does not confirm. Presentation only: the
 * database asks again, and refuses anyone else in words.
 * @param {{ school?: string | null, team?: string | null, role: string }[]} assignments @param {string} school @param {string} team
 */
export const mayConfirmAt = (assignments, school, team) => (assignments ?? []).some((a) =>
  a.school === school && a.team === team && a.role === "coach");

/** Keep the token across the Google redirect. Never throws. @param {string} token */
export function keepToken(token) {
  try { if (TOKEN.test(token)) globalThis.sessionStorage?.setItem(KEY, token); } catch { /* no storage: the form is the ordinary one */ }
}
/** The token kept, or null. */
export function keptToken() {
  try { const t = globalThis.sessionStorage?.getItem(KEY); return t && TOKEN.test(t) ? t : null; } catch { return null; }
}
/** Forget it. */
export function dropToken() {
  try { globalThis.sessionStorage?.removeItem(KEY); } catch { /* nothing to drop */ }
}

// ── The side's day: a boy scans the poster, and his parent scans his phone ──
//
// The same link, with who it is held up for in its query (`?for=pupil`,
// `?for=parent`). It chooses the first screen and grants nothing. Neither
// address ever names a person: his parent types his name herself.

const FOR = ["pupil", "parent"];
const FOR_KEY = "scrbrd:invite-for", PARENT_KEY = "scrbrd:invite-parent";
/** Whom a link's address is held up for, or null. @param {string | null | undefined} search @returns {"pupil" | "parent" | null} */
export function forIn(search) {
  const who = new URLSearchParams(String(search ?? "").replace(/#.*$/, "")).get("for");
  return who !== null && FOR.includes(who) ? /** @type {any} */ (who) : null;
}
/** What App.jsx kept at boot beside the token (the address's query, and a letter's code after its #: lib/parentHome.js). */
export function keptFor() {
  try { return keptToken() ? forIn(globalThis.sessionStorage?.getItem(FOR_KEY)) : null; } catch { return null; }
}
/** The poster's code. @param {string} url  the side's link */
export const posterUrl = (url) => `${url}?for=pupil`;

/** @typedef {{ schoolId: string | null, token: string | null, teamCode: string | null }} ParentTo */
/**
 * What his parent's code opens: the side's link, with the school beside it where
 * it is known, so a link stopped that evening still takes her on to the school's
 * own sign-up (auth/JoinLink.jsx); else sign-up with the school chosen, else
 * sign-up. Never his name, his address or an id of his.
 * @param {string} origin @param {ParentTo} to
 */
export function parentUrl(origin, { token, schoolId }) {
  const at = String(origin).replace(/\/$/, "");
  const school = schoolId ? `&school=${encodeURIComponent(schoolId)}` : "";
  return token && TOKEN.test(token) ? `${at}/j/${token}?for=parent${school}` : `${at}/app?door=parent${school}`;
}
/** The link he came through, for his parent's code once he has asked: a school's and a side's, nothing of his. @param {ParentTo} to */
export function keepForParent(to) {
  try { globalThis.sessionStorage?.setItem(PARENT_KEY, JSON.stringify({ schoolId: to.schoolId, token: to.token, teamCode: to.teamCode })); } catch { /* the school's sign-up, then */ }
}
/** @param {string | null | undefined} schoolId  the school he asked: another school's link is not his. @returns {ParentTo} */
export function forParent(schoolId) {
  try {
    const x = JSON.parse(globalThis.sessionStorage?.getItem(PARENT_KEY) ?? "null");
    if (x && x.schoolId === schoolId && TOKEN.test(x.token)) return { schoolId: x.schoolId, token: x.token, teamCode: typeof x.teamCode === "string" ? x.teamCode : null };
  } catch { /* nothing kept */ }
  return { schoolId: schoolId ?? null, token: null, teamCode: null };
}
/** He signs out: the next person on this phone starts with nothing of his. */
export function dropForParent() {
  try { globalThis.sessionStorage?.removeItem(PARENT_KEY); } catch { /* nothing to drop */ }
}
/** The school a parent's code named (…&school=…), or null. @param {string} search */
export function schoolIn(search) {
  const s = new URLSearchParams(search ?? "").get("school");
  return s && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

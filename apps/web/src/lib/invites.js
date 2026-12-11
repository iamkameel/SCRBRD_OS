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
import { roleGrants } from "@scrbrd/policy/roles";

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
 * May this person tap Confirm on a side's link? The coach of the side (D5): the one role that holds both `team.invite` and
 * the squad's workload read. The team manager makes and shares the link and does not confirm. Presentation only: the
 * database asks team_invite_coach_of() again, and refuses anyone else in words.
 * @param {{ school?: string | null, team?: string | null, role: string }[]} assignments @param {string} school @param {string} team
 */
export const mayConfirmAt = (assignments, school, team) => (assignments ?? []).some((a) =>
  a.school === school && a.team === team && roleGrants(a.role, "team.invite") && roleGrants(a.role, "player.workload.read"));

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

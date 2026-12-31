/**
 * "Show SCRBRD as": one of the roles a person holds, laid out alone (Kameel,
 * 26 Dec 2026: "switching user roles if I'm signed in as a user with multiple
 * user roles").
 *
 * IT DECIDES WHAT IS DRAWN FIRST AND NOTHING ELSE: which app is laid out, the
 * dock, the menu, and what Today is about. It is no permission and is sent to
 * nobody. Every read is authorised by the server against everything the person
 * holds, a link to any page he may read still opens (lib/features.js useNav
 * never loses a destination to this), the bell counts what it counted, and
 * what waits under his other roles is said on Today ("3 more under
 * Everything", shell/ShowingAs.jsx).
 *
 * Kept on this phone, for this account, and forgotten when he signs out.
 */
import { useSyncExternalStore } from "react";
import { ROLES } from "../design/roles.js";
import { profile } from "./session.js";

const KEY = "scrbrd:show-as";

/** One role where two are always held together: the boy's own, and his own record's. */
const ONE = Object.freeze({ selfaccess: "player" });
/** The word people use, where the role's own label is an office's. */
const WORD = Object.freeze({ superadmin: "Owner", guardian: "Parent", player: "Pupil", platformadmin: "SCRBRD platform",
  official: "Umpire", finance: "Bursar", facilities: "Ground staff", competitionadmin: "League administrator",
  fitness: "Fitness coach", schooladmin: "School office", sportsadmin: "Sports office" });

const list = (/** @type {string[]} */ xs) => (xs.length < 2 ? xs.join("") : xs.length > 3 ? `${xs[0]} and ${xs.length - 1} more` : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const distinct = (/** @type {any[]} */ xs) => [...new Set(xs.filter(Boolean))];

/**
 * The roles a person holds, each once, with its side, school or child in words: "Coach, U15A", "Parent of 1".
 * @param {any[]} [assignments]  the session's by default (the test passes them)
 * @returns {{ key: string, roles: string[], words: string }[]}
 */
export function rolesHeld(assignments = profile()?.assignments ?? []) {
  /** @type {Map<string, any[]>} */
  const by = new Map();
  for (const a of assignments) {
    if (!ROLES[a?.role]) continue;
    const key = ONE[/** @type {keyof typeof ONE} */ (a.role)] ?? a.role;
    by.set(key, [...(by.get(key) ?? []), a]);
  }
  const schools = distinct(assignments.map((a) => a?.school));
  return [...by].map(([key, of]) => {
    const word = WORD[/** @type {keyof typeof WORD} */ (key)] ?? ROLES[key].label;
    const named = distinct(of.map((a) => a.schoolName));
    const teams = distinct(of.map((a) => a.team));
    const at = schools.length > 1 && named.length ? named : [];
    let words = word;
    if (key === "guardian") {
      const n = distinct(of.flatMap((a) => a.liveSubjects ?? a.subjects ?? [])).length;
      if (n) words = `${word} of ${n}`;
    } else if (key !== "player") {
      if (teams.length) words = `${word}, ${list(teams)}${at.length ? `, ${list(at)}` : ""}`;
      else if (named.length) words = `${word}, ${list(named)}`;
    }
    return { key, roles: distinct(of.map((a) => a.role)), words };
  });
}

/** What the person is here, in one line: "Coach, U15A · Parent of 1". The demonstration has its role alone. @param {string} role */
export const whatHeIs = (role) => rolesHeld().map((r) => r.words).join(" · ") || (ROLES[role]?.label ?? "");

const read = () => { try { return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "null"); } catch { return null; } };
/** @type {{ who: string, as: string } | null} */
let kept = read();
const listeners = new Set();

/** The role shown alone, if he chose one, still holds it, and holds another beside it; else null, which is everything. */
export function shownAs() {
  if (!kept || kept.who !== profile()?.user?.id) return null;
  const all = rolesHeld();
  return all.length > 1 ? all.find((r) => r.key === kept?.as) ?? null : null;
}
const keyNow = () => shownAs()?.key ?? "";

/** @param {string | null} as  a key rolesHeld() returned, or null for everything */
export function showAs(as) {
  const who = profile()?.user?.id;
  kept = as && who ? { who, as } : null;
  try { if (kept) localStorage.setItem(KEY, JSON.stringify(kept)); else localStorage.removeItem(KEY); } catch { /* not stored: it holds until the page is left */ }
  for (const fn of listeners) fn();
}

/** shownAs(), and drawn again when it changes. */
export function useShownAs() {
  useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, keyNow, () => "");
  return shownAs();
}

/** The assignments Today is about: the shown role's, or all of them. */
export function shownAssignments() {
  const as = shownAs(), all = profile()?.assignments ?? [];
  return as ? all.filter((/** @type {any} */ a) => as.roles.includes(a.role)) : all;
}
/** The roles Today is about; empty in the demonstration, as held.js heldRoles() is. @returns {string[]} */
export const shownRoles = () => distinct(shownAssignments().map((/** @type {any} */ a) => a.role));

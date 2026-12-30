/**
 * THE SET-UP LIST (EXPERIENCE_PASS §1.9 "No fixtures yet", §2.7; Slice 6).
 *
 * A new school's first Today leads with a list of what setting it up takes,
 * each line a row with an owner and one action, in the shape of every "Needs
 * you" row, and each going when it is true. Nothing here is new machinery:
 * every line opens a screen that exists, under the gate it already has, and a
 * line is drawn only for a reader who reaches that screen.
 *
 * Whether pupils, sides and fixtures exist is read off the rows Today already
 * reads (the fixtures and the players), and whether a parent waits off the
 * queue's own requests and claims rows. Two lines take one read each, made only
 * while the list is up and only by a reader who holds what that line needs:
 * the school's grounds, and who holds which role (for the safeguarding
 * officer). Neither is a logged read, so the no-tap rule (review S2) stands.
 * A read that has not answered draws no line: unknown is never "missing". Whether the staff register has a
 * row, and whether the office has chosen what is public, are not read on
 * Today: the screen each line opens says so when it draws it (`learnSetup`),
 * and the line goes then. What a screen said is kept per account and per
 * school (review SF3): one office's register or listing never clears a line
 * for another account signing in on the same device, nor one school's for
 * another, and signing out forgets it all (App.jsx handleSignOut). Kept in
 * localStorage under the same per-account, per-school keys (guarded by try/catch:
 * with storage blocked the list works from memory alone, and those two lines come
 * back after a reload until their screen is opened again). The other lines are
 * derived from rows Today already reads (pupils, teams, the first fixture, parents
 * waiting) and are never stored.
 *
 * Pure apart from that note (setupLearned.js), so it is proved under plain node.
 */

import { learnedNow, setupKey } from "./setupLearned.js";

/**
 * @typedef {{ key: string, fact: string, owner: string, door: { label: string, page: string, section?: string | null, fix?: string | null, click?: boolean, then?: string | null } }} SetupLine
 * No line for the coach's and scorer's sign-in codes: nothing a reader of this list may read says one was given or used.
 */

const OFFICE = "The office";
// The chairperson appoints the safeguarding officer, never the office (packages/policy roles, GRANTABLE_ROLES).
const PRINCIPAL = "The principal";

/**
 * The lines for this reader, in the order a first evening goes (docs/pilot/PILOT_LOAD.md), or null when the list is not
 * drawn at all: fixtures exist, the fixtures read has not answered whole, or
 * the reader reaches none of the screens.
 * @param {{
 *   reach: string[],                 the destinations this reader reaches (useNav)
 *   mayDo: (cap: string) => boolean, a capability this reader mayDo (layout only)
 *   matches: { answered: boolean, count: number },
 *   players: any[],                  the players Today read
 *   parentsWaiting: number,          the queue's parents row count
 *   claimsWaiting: number,           the queue's claims row count
 *   grounds?: any[] | null,          the grounds read, or null while it has not answered (or was not asked)
 *   assignments?: any[] | null,      the role assignments read, likewise
 *   today?: string,                  the South African day, "2027-01-05"
 *   account?: string | null,         who is reading (the session's account id)
 *   schools?: string[],              the schools the reader sets up (the queue's office schools)
 *   known?: Set<string>,             what the screens have said, as setupKey()s (defaults to this session's)
 * }} o
 * @returns {SetupLine[] | null}
 */
export function setupLines({ reach, mayDo, matches, players, parentsWaiting, claimsWaiting, grounds = null, assignments = null, today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10), account = null, schools = [], known }) {
  known ??= learnedNow();
  if (!matches.answered || matches.count > 0) return null;
  // Said for this account, at every school it sets up: never another account's word, nor another school's.
  const said = (/** @type {"staff" | "public"} */ kind) => !!account && schools.length > 0 && schools.every((s) => known.has(setupKey(account, s, kind)));
  // The office and the director, setting a school up: whoever reaches the School home.
  if (!reach.includes("staff")) return null;
  /** @type {SetupLine[]} */
  const lines = [];
  // Every school he sets up has one, or the line stands. No read, or no school: no line.
  const missing = (/** @type {any[] | null} */ rows, /** @type {(r: any, s: string) => boolean} */ has) =>
    !!rows && schools.length > 0 && schools.some((s) => !rows.some((r) => has(r, s)));
  if (mayDo("user.role.assign") && missing(assignments, (a, s) => a.role === "dso" && a.school === s && a.active && !a.suspended && !(a.validUntil && a.validUntil < today)))
    lines.push({ key: "dso", fact: "Appoint your safeguarding officer", owner: PRINCIPAL,
      door: { label: "Open People", page: "staff", fix: '[data-testid="people-search"]' } });
  // Staff by the register (views/staffRegister.jsx), for whoever may list people on it.
  if (mayDo("user.role.assign") && !said("staff"))
    lines.push({ key: "staff", fact: "List your staff", owner: OFFICE,
      door: { label: "Open the staff register", page: "staff", fix: '[data-testid="register-panel"]' } });
  // Pupils by import (views/importer.jsx), for whoever may import players.
  if (mayDo("player.profile.manage") && players.length === 0)
    lines.push({ key: "pupils", fact: "Bring in your pupils", owner: OFFICE,
      door: { label: "Open Import", page: "staff", fix: '[data-testid="import-panel"]' } });
  if (reach.includes("squad") && !players.some((p) => p.team))
    lines.push({ key: "teams", fact: "Make your teams", owner: OFFICE, 
      // The school's own list of sides (db/242), for whoever keeps it; the Team home to anybody else.
      door: reach.includes("record") && mayDo("user.role.assign") ? { label: "Open Sides", page: "record", fix: '[data-testid="school-sides"]' } : { label: "Open Team", page: "squad" } });
  // Parents by request and verification: the queue's own count of parents asking to be linked to a child, opening
  // the same panel. A Google sign-in claim is not counted here: the claims read does not say whose account it is
  // (a parent's or a teacher's), so it stays Needs you's own row, in its own words.
  void claimsWaiting;
  if (parentsWaiting > 0 && reach.includes("management"))
    lines.push({ key: "parents", fact: parentsWaiting === 1 ? "A parent is waiting" : `${parentsWaiting} parents are waiting`, owner: OFFICE,
      door: { label: "Decide", page: "management", fix: '[data-testid="requests-panel"]' } });
  // A ground (views/addground.jsx), so the first fixture has somewhere to be.
  if (reach.includes("fields") && mayDo("facility.manage") && missing(grounds, (g, s) => g.school === s))
    lines.push({ key: "ground", fact: "Add your ground", owner: OFFICE,
      door: { label: "Add a ground", page: "fields", fix: '[data-testid="add-ground-open"]', click: true, then: '[data-testid="add-ground-name"]' } });
  if (reach.includes("matches"))
    lines.push({ key: "fixture", fact: "Add your first fixture", owner: OFFICE, door: { label: "Open Matches", page: "matches" } });
  // What is public: the listing and names-off switches on School, Record, for whoever may change them.
  if (reach.includes("record") && mayDo("broadcast.publish") && !said("public"))
    lines.push({ key: "public", fact: "Decide what is public", owner: OFFICE,
      door: { label: "Open Record", page: "record", fix: '[data-testid^="listing-"]' } });
  return lines.length ? lines : null;
}

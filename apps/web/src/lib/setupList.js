/**
 * THE SET-UP LIST (EXPERIENCE_PASS §1.9 "No fixtures yet", §2.7; Slice 6).
 *
 * A new school's first Today leads with a list of what setting it up takes,
 * each line a row with an owner and one action, in the shape of every "Needs
 * you" row, and each going when it is true. Nothing here is new machinery:
 * every line opens a screen that exists, under the gate it already has, and a
 * line is drawn only for a reader who reaches that screen.
 *
 * It makes no read of its own (review S2's no-tap rule, as Today's "Needs
 * you"): whether pupils, sides and fixtures exist is read off the rows Today
 * already reads (the fixtures and the players), and whether a parent waits off
 * the queue's own requests and claims rows. Whether the staff register has a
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
 * Pure apart from the small note below, so it is proved under plain node.
 */

/** What the screens a line opens have said this session, as setupKey()s: "staff" (a register row), "public" (a listing choice). */
const learned = new Set();
const STORE = "scrbrd.setup.learned";
let hydrated = false;
/** Read what an earlier load said; a blocked or corrupt store is ignored. */
function hydrate() {
  if (hydrated) return; hydrated = true;
  try { const a = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? "[]"); if (Array.isArray(a)) for (const k of a) if (typeof k === "string") learned.add(k); } catch { /* storage blocked or corrupt */ }
}
function persist() { try { globalThis.localStorage?.setItem(STORE, JSON.stringify([...learned])); } catch { /* storage blocked */ } }

/** One account's word about one school. @param {string | null | undefined} account @param {string | null | undefined} school @param {"staff" | "public"} kind */
export const setupKey = (account, school, kind) => `${account ?? "-"}|${school ?? "-"}|${kind}`;

/**
 * A screen says a line is true for this account at this school (staffRegister.jsx: a row is listed there;
 * listing.jsx: that school has chosen). Nothing is kept without both.
 * @param {"staff" | "public"} kind @param {string | null | undefined} school @param {string | null | undefined} account
 */
export function learnSetup(kind, school, account) { if (school && account) { hydrate(); learned.add(setupKey(account, school, kind)); persist(); } }

/** For a test: what has been said. */
export const setupLearned = () => { hydrate(); return new Set(learned); };
/** Forget everything the screens said: on signing out (App.jsx), and in a test. */
export const forgetSetup = () => { hydrated = true; learned.clear(); try { globalThis.localStorage?.removeItem(STORE); } catch { /* storage blocked */ } };

/**
 * @typedef {{ key: string, fact: string, owner: string, door: { label: string, page: string, section?: string | null, fix?: string | null } }} SetupLine
 */

const OFFICE = "The office";

/**
 * The lines for this reader, in §2.7's order, or null when the list is not
 * drawn at all: fixtures exist, the fixtures read has not answered whole, or
 * the reader reaches none of the screens.
 * @param {{
 *   reach: string[],                 the destinations this reader reaches (useNav)
 *   mayDo: (cap: string) => boolean, a capability this reader mayDo (layout only)
 *   matches: { answered: boolean, count: number },
 *   players: any[],                  the players Today read
 *   parentsWaiting: number,          the queue's parents row count
 *   claimsWaiting: number,           the queue's claims row count
 *   account?: string | null,         who is reading (the session's account id)
 *   schools?: string[],              the schools the reader sets up (the queue's office schools)
 *   known?: Set<string>,             what the screens have said, as setupKey()s (defaults to this session's)
 * }} o
 * @returns {SetupLine[] | null}
 */
export function setupLines({ reach, mayDo, matches, players, parentsWaiting, claimsWaiting, account = null, schools = [], known }) {
  if (!known) { hydrate(); known = learned; }
  if (!matches.answered || matches.count > 0) return null;
  // Said for this account, at every school it sets up: never another account's word, nor another school's.
  const said = (/** @type {"staff" | "public"} */ kind) => !!account && schools.length > 0 && schools.every((s) => known.has(setupKey(account, s, kind)));
  // The office and the director, setting a school up: whoever reaches the School home.
  if (!reach.includes("staff")) return null;
  /** @type {SetupLine[]} */
  const lines = [];
  // Staff by the register (views/staffRegister.jsx), for whoever may list people on it.
  if (mayDo("user.role.assign") && !said("staff"))
    lines.push({ key: "staff", fact: "List your staff", owner: OFFICE,
      door: { label: "Open the staff register", page: "staff", fix: '[data-testid="register-panel"]' } });
  // Pupils by import (views/importer.jsx), for whoever may import players.
  if (mayDo("player.profile.manage") && players.length === 0)
    lines.push({ key: "pupils", fact: "Bring in your pupils", owner: OFFICE,
      door: { label: "Open Import", page: "staff", fix: '[data-testid="import-panel"]' } });
  if (reach.includes("squad") && !players.some((p) => p.team))
    lines.push({ key: "teams", fact: "Make your teams", owner: OFFICE, door: { label: "Open Team", page: "squad" } });
  if (reach.includes("matches"))
    lines.push({ key: "fixture", fact: "Add your first fixture", owner: OFFICE, door: { label: "Open Matches", page: "matches" } });
  // Parents by request and verification: the queue's own count of parents asking to be linked to a child, opening
  // the same panel. A Google sign-in claim is not counted here: the claims read does not say whose account it is
  // (a parent's or a teacher's), so it stays Needs you's own row, in its own words.
  void claimsWaiting;
  if (parentsWaiting > 0 && reach.includes("management"))
    lines.push({ key: "parents", fact: parentsWaiting === 1 ? "A parent is waiting" : `${parentsWaiting} parents are waiting`, owner: OFFICE,
      door: { label: "Decide", page: "management", fix: '[data-testid="requests-panel"]' } });
  // What is public: the listing and names-off switches on School, Record, for whoever may change them.
  if (reach.includes("record") && mayDo("broadcast.publish") && !said("public"))
    lines.push({ key: "public", fact: "Decide what is public", owner: OFFICE,
      door: { label: "Open Record", page: "record", fix: '[data-testid^="listing-"]' } });
  return lines.length ? lines : null;
}

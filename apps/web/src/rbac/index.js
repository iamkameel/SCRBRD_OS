/**
 * SCRBRD — the client's access layer, and the single choke point for data.
 *
 * Every view reads through `scoped()` / `filterRecord()` (rbac/records.js). Nothing reaches
 * around them to touch a mock constant directly — a view that renders
 * correctly while bypassing this file is a defect regardless of how it looks,
 * because it has skipped both the row scoping and the field masking that
 * POPIA requires of a platform whose data subjects are children.
 *
 * The decision itself is NOT made here. It is `authorize()` in
 * `@scrbrd/policy`, the same module the database's RLS is generated from, so
 * the client and Postgres cannot disagree. This file only:
 *
 *   1. maps the legacy resource names the 19 views use onto capabilities
 *      (rbac/records.js)
 *   2. builds a demo principal from the role switcher
 *   3. applies the decision to the mock data (rbac/demo.js, fetched)
 *
 * When the backend lands, (3) becomes an authenticated call to read-api and
 * NOTHING ELSE CHANGES — the views already read through here, so row scoping
 * and column masking stay enforced in one place rather than re-implemented on
 * nineteen screens.
 */

import { roleGrants, ROLE_CAPABILITIES, SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
// The demonstration's own anchors — not database ids, see demo-scope.js.
import { DEMO_SCHOOL, DEMO_TEAM, DEMO_CHILD } from "./demo-scope.js";

// ── The demo principal ──────────────────────────────────
// The role switcher, LoginPage's accounts and OnboardingFlow's persona
// picker all speak the policy's own role names now (SCRBRD-027 retired the
// pre-migration vocabulary — superadmin-as-alias, headmaster, sportsmaster,
// parent, assistant… — that rbac/legacy-roles.js used to translate). This
// function no longer translates a legacy name; it builds a demo ASSIGNMENT
// for a real one, which is a different job: even a canonical role name needs
// a school (and sometimes a team, or a person) before authorize() can decide
// anything with it.

/**
 * Two roles are platform-wide by construction, not school-scoped: operating
 * the platform is not being at a school. `school: null` is what makes an
 * assignment reach across every tenant (see authorize()'s own comment on
 * `covers()`) — the one thing the generic branch below cannot produce, since
 * it exists to scope INTO the demo school, not out of it.
 *
 * superadmin is the owner's key and holds every capability; without this it
 * would still be scoped to HIL and never demonstrate what "platform-wide"
 * means. platformadmin holds no medical or PII-reading capability at all —
 * "operating the platform is not a licence to browse" — so this changes
 * nothing about what it can see, only where: school.read, user.read and
 * audit.read reach every institution, as they do for a real platform
 * account, rather than only the demo's own school.
 */
const PLATFORM_WIDE_ROLES = new Set(["superadmin", "platformadmin"]);

/**
 * Assignments for a policy role name.
 *
 * The demonstration scope has to obey the same two shape rules the database
 * enforces, or it demonstrates something the product does not do.
 *
 *   TEAM_SCOPED_ROLES must name a team. A null team_code widens to every team
 *   in the school, and the policy is blunt about what that means for a coach:
 *   "a coach assignment with no team is a coach who reads every child at the
 *   school". Postgres refuses it with a CHECK constraint.
 *
 *   SUBJECT_SCOPED_ROLES must name a person. "A guardian row with no subject
 *   rows is a parent who reads every child at the school." app_can() refuses
 *   those outright, so a live session cannot produce one.
 *
 * A bare `{ role, school }` skips both, so the demonstration's own guardian
 * saw all eighteen pupils instead of one child — measurably, not
 * theoretically — and its assistant coach saw the whole school rather than a
 * side. Nothing was insecure: the client scoping is a demo fixture and a
 * live session is decided in Postgres. But it put the exact failure the
 * policy exists to prevent on screen, in the product whose central claim is
 * that it does not do that.
 *
 * Two roles need a narrower anchor than TEAM_SCOPED_ROLES/SUBJECT_SCOPED_ROLES
 * give them, because the database's own shape rules do not happen to cover
 * them:
 *
 *   `player` is not in SUBJECT_SCOPED_ROLES (that list is what app_can()
 *   itself refuses an unscoped row for; a player's own visibility is scoped
 *   by a different mechanism in Postgres). Left to the generic branch it
 *   gets no `person` at all — and covers() treats an absent `person` as no
 *   restriction, so the demo's own pupil would read every player at the
 *   school. Named to "p1" (James Whitfield, the demo's own signed-in pupil),
 *   not DEMO_CHILD ("p5"), because the two personas are different people —
 *   the smoke walk signs in as James and asserts on his row specifically.
 *
 *   `scorer` is not in TEAM_SCOPED_ROLES either, so left to the generic
 *   branch it would read fixtures for every team in the school rather than
 *   the one side a scorer is actually assigned to. Narrowed to DEMO_TEAM for
 *   the same reason a coach is: it is what the role is FOR.
 */
const DEMO_SCOPE_OVERRIDE = {
  player: { person: "p1" },
  scorer: { team: DEMO_TEAM },
};

export function assignmentsForRole(role) {
  if (!ROLE_CAPABILITIES[role]) return []; // unknown role ⇒ no authority. Default deny.

  const a = { role, school: PLATFORM_WIDE_ROLES.has(role) ? null : DEMO_SCHOOL };
  if (TEAM_SCOPED_ROLES.includes(role)) a.team = DEMO_TEAM;
  // A guardian is named against the children they are responsible for; a pupil
  // reading their own file, and a front desk looking one up, are named against
  // the person themselves.
  if (SUBJECT_SCOPED_ROLES.includes(role)) {
    if (role === "guardian") a.children = [DEMO_CHILD];
    else a.person = DEMO_CHILD;
  }
  Object.assign(a, DEMO_SCOPE_OVERRIDE[role]);
  return [a];
}

/** A principal the views can pass around. */
export function principalForRole(role) {
  return { role, assignments: assignmentsForRole(role) };
}

/** Live-scoring capability. Fails closed: no scoring.edit, no scoring. */
export function canScore(role) {
  return assignmentsForRole(role).some((a) => roleGrants(a.role, "scoring.edit"));
}

/**
 * Does this role hold a capability anywhere?
 *
 * The general form of canScore above, and the same courtesy: it decides what
 * to DRAW, never what to allow. Every figure it gates is already scoped in
 * Postgres, so a wrong answer here shows or hides a card — it cannot leak one.
 *
 * Takes a role name rather than a profile because the demonstration has no
 * profile, and a dashboard that only assembled itself for signed-in people
 * would be a dashboard nobody could be shown.
 */
export function holdsCapability(role, capability) {
  return assignmentsForRole(role).some((a) => roleGrants(a.role, capability));
}

/**
 * Are this role's figures about one person rather than a squad?
 *
 * A batting average on a dashboard means "yours" to a pupil and "whose?" to a
 * director of sport. The policy already draws this line — an assignment for
 * these roles must name a person — so the card follows it rather than keeping
 * a second list of who counts as personal.
 */
const PERSONAL_ROLES = new Set([...SUBJECT_SCOPED_ROLES, "player"]);
export function readsOwnRecord(role) {
  return assignmentsForRole(role).some((a) => PERSONAL_ROLES.has(a.role));
}

// ── The demonstration's door ─────────────────────────────
// Its people are a chunk of their own (rbac/demo.js), fetched when somebody
// presses Demo and again after a refresh in it. App.jsx waits for it before it
// draws a screen, so no screen of the demonstration is ever drawn empty.
// Until it is here each of these answers with nothing, which is the truth for
// the sign-in page and for a pad with nobody signed in under it. Signed in,
// they answer with nothing whatever is loaded (demo.js asks signedIn()).
/** @type {typeof import("./demo.js") | null} */
let demo = null;
/** @type {Promise<boolean> | null} */
let coming = null;
export const demoReady = () => demo !== null;
/** Fetch the demonstration's rows, once. False when they could not be fetched: asked again next time. */
export function loadDemo() {
  return coming ??= import("./demo.js").then((m) => { demo = m; return true; }, () => { coming = null; return false; });
}
/** A resource's demonstration rows, as this role reads them. @param {string} resource  @param {string} role @returns {any[]} */
export const scoped = (resource, role) => demo?.scoped(resource, role) ?? [];
/** @param {string} role @returns {Record<string, any>} */
export const scopedSkills = (role) => demo?.scopedSkills(role) ?? {};
/** @param {string} role @returns {Record<string, any>} */
export const scopedWeather = (role) => demo?.scopedWeather(role) ?? {};
/** @param {string} role */
export const demoSummary = (role) => demo?.demoSummary(role) ?? null;

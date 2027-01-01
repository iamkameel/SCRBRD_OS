/**
 * SCRBRD — signing in, and what the client is told afterwards.
 *
 * The important thing this module does NOT do is decide anything. It fetches
 * the signed-in person's assignments so the shell can lay out a workspace —
 * which navigation entries to draw, which cards to request — and every one of
 * those requests is authorised again, server-side, against the same
 * assignments. The widget is presentation; the API is security.
 *
 * So nothing here may be read as "this person may do X". `assignments` is an
 * input to layout. If a view uses it to gate a fetch, that is an optimisation
 * for the person's own benefit — the server refuses regardless.
 */
import { forgetKeptSides } from "./persist.js";
import { READ_TIMEOUT_MS, api, setToken, apiStatus, resetApi, getToken, signInLine } from "./api.js";
import { leftDemo, pinPhone } from "./standing.js";
import { setWho } from "./secondStep.js";
import { forgetAllPadCredentials } from "./padKeyStore.js";
import { leavePush } from "./pushLeave.js";
import { resetFeatures, resetSports } from "./features.js";
import { resetNotifications } from "./notifications.js";
import { showAs } from "./showAs.js";
import { SECOND_STEP } from "@scrbrd/policy/capabilities";
import { SECOND_STEP_EXEMPT, matchOnly, roleConfirmsResult, roleGrants } from "@scrbrd/policy/roles";
import { deviceId } from "./device.js";

let _profile = null;

/**
 * A token, however it was come by, becomes a sign-in: the server says whose it
 * is FIRST, and only then is it held. A page kept behind the cover while its
 * time ran out (lib/standing.js) belongs to the person before, and must not
 * ask one question as the next.
 * @param {string} token @param {{ sameKey?: boolean }} [how]
 */
async function enter(token, how) {
  const line = signInLine();
  const p = await api("/api/session", { authorize: async () => `Bearer ${token}`, timeoutMs: READ_TIMEOUT_MS });
  // Signed out while the server was asked whose key it is.
  if (how && line !== signInLine()) throw new Error("signed_out");
  setToken(token, how);
  return (_profile = p);
}

/** @typedef {{ jwk: any, privateKey: CryptoKey, keep: boolean, pin?: boolean, first?: string }} MadeKey  `pin`: a phone that opens with a PIN (db/264), and the name he was added to it under */

/** Is staying signed in on? The server's word (its health), asked before it is offered. */
export async function stayOffered() { return (await apiStatus()).health?.stay === "on"; }

/**
 * A key for the sign-in about to be sent (lib/deviceKey.js): it is made inside it, and
 * never after. None where staying signed in is off, or the phone can make none: the
 * sign-in is the same one without it.
 * @param {boolean} keep  "This is my own device. Keep me signed in."
 * @returns {Promise<MadeKey | null>}
 */
export async function makeKey(keep) {
  try {
    if (!(await stayOffered())) return null;
    const made = await (await import("./deviceKey.js")).newKey();
    return made && { ...made, keep };
  } catch { return null; }
}
/** What a sign-in is sent with. @param {MadeKey | null} [made] */
export const stayOf = (made) => (made ? { stay: { jwk: made.jwk, keep: made.keep } } : {});

/** A sign-in the server answered. @param {{ token: string, stay?: { key: string } }} r @param {MadeKey | null} [made] */
async function signedInWith(r, made) {
  const p = await enter(r.token);
  if (made && r.stay?.key) await (await import("./deviceKey.js")).hold({ key: r.stay.key, privateKey: made.privateKey, kept: made.keep, ...(made.pin ? { pin: true, first: made.first } : {}) });
  return p;
}

/**
 * After a refresh, on a phone that has a key: the same person, with nothing asked.
 * Throws when nobody answered: that ends nothing, and it is asked again.
 * @param {string | null} [pin]  what he typed, on a phone that opens with one (db/264)
 * @param {boolean} [choose]  it is the new PIN he chose (db/265)
 * @returns {Promise<{ how: "renewed" | "over" | "ended" | "pin", profile?: any, why?: string, tries?: number | null, words?: string }>}
 */
export async function resumeHere(pin = null, choose = false) {
  const r = await (await import("./deviceKey.js")).resume(pin, choose);
  if (!r.token) return pinPhone() && r.how === "over" ? { how: "pin", why: "over" } : { how: r.how, why: r.why, tries: r.tries, words: r.words };
  const p = await enter(r.token, { sameKey: true });
  r.resumed?.(p.user?.name);
  window.dispatchEvent(new Event("scrbrd:signed-in"));
  return { how: "renewed", profile: p };
}

/**
 * Sign in.
 *
 * Against a live API this is the real thing and a failure is a failure — it
 * does NOT fall back to the demo accounts. A person who typed a wrong password
 * and got in anyway has been told a lie about a permission decision.
 *
 * `/api/auth/dev-login` is the pilot's route: it issues a token for a seeded
 * address without a code exchange, and the server gates it on not-production
 * plus an explicit opt-in. The magic-link path that replaces it needs the
 * login_code table (see services/api/auth/auth-db.mjs).
 */
export async function signIn(email, keep = false) {
  const made = await makeKey(keep);
  return signedInWith(await api("/api/auth/dev-login", {
    method: "POST",
    body: { email, deviceId: deviceId(), ...stayOf(made) },
  }), made);
}

/**
 * The real sign-in: an address and a code the school office issued.
 *
 * SCRBRD sends no email and no SMS, so the code was handed over the way a
 * school already hands things over. The exchange is the same one an emailed
 * link would use — only the delivery differs — and it binds the resulting
 * session to THIS DEVICE, which is why a lost phone is re-issued rather than
 * recovered.
 *
 * A failure here is a failure. It does not fall back to the development route,
 * for the reason signIn's neighbours give: a person who typed the wrong code
 * and got in anyway has been told a lie about a permission decision.
 */
export async function signInWithCode(email, code, keep = false) {
  const made = await makeKey(keep);
  return signedInWith(await api("/api/auth/redeem", {
    method: "POST",
    body: { email, code, deviceId: deviceId(), ...stayOf(made) },
  }), made);
}

/**
 * The token a Google sign-in ended in (lib/signin.js): the same thirty-minute,
 * device-bound token an office code ends in, so everything after it is exactly
 * what signInWithCode does — keep it in memory, ask the server who this is.
 * A person with no assignment yet gets a profile with none, and the shell shows
 * them the school-less screen; nothing here decides what they may do.
 */
export async function signInWithToken(token, stay = undefined, made = null) {
  return signedInWith({ token, stay }, made);
}

/**
 * Ask the server who this is again, with the token already held. After the
 * staff register granted a role (POST /api/join/register-claim) the account
 * has assignments it did not have at sign-in; the shell lays out from these.
 * Nothing here decides anything: the server authorises every request again.
 */
export async function refreshProfile() {
  _profile = await api("/api/session");
  return _profile;
}

/** The stops a session names (db/251), as one word: another school, or another day, is another word. @param {any} p */
export const stopKeys = (p) => (p?.workStops ?? []).map((/** @type {any} */ w) => `${w.school} ${w.since}`).sort().join("|");

/**
 * Has his work been stopped at a school since he signed in, or (`lifts`) a stop lifted? Then who he is now; null when
 * nothing changed. Nothing pushes it to an open page, so App asks as he acts.
 * @param {boolean} lifts  @returns {Promise<any | null>}
 */
export async function stopsChanged(lifts) {
  const line = signInLine(), had = stopKeys(_profile).split("|");
  const p = await api("/api/session");
  if (line !== signInLine() || stopKeys(p) === had.join("|")) return null;
  if (!lifts && stopKeys(p).split("|").every((k) => !k || had.includes(k))) return null;
  // The names a first-aider's screen keeps on the phone were that school's.
  forgetNames();
  return (_profile = p);
}

/**
 * Whether this server will accept the development sign-in.
 *
 * Read from /api/health rather than assumed, so the screen offers the seeded
 * accounts only where they actually work. A button that mints a session on a
 * developer's laptop and returns an error in production is worse than no
 * button.
 */
export async function devLoginAvailable() {
  const { health } = await apiStatus();
  return health?.auth === "dev_login_enabled";
}

/** Signing out of a phone that opens with a PIN (db/264): the page goes, and the phone's key stays to ask for it. */
export async function lockPhone() {
  forgetAllPadCredentials().catch(() => {});
  leavePush(); forgetNames(); showAs(null);
  await (await import("./deviceKey.js")).lock();
}

export function signOut() {
  // The pad's resume credentials on this device end (SCRBRD-078): the server
  // is told, with the token about to be forgotten — api() builds the header
  // before its first await, so resetApi() below cannot race it — and the
  // keys are forgotten here, which ends them on this device even when the
  // request never arrives (no signal): without the key nothing can sign.
  if (getToken()) api("/api/auth/sign-out", { method: "POST" }).catch(() => {});
  forgetAllPadCredentials().catch(() => {});
  // The phone's own key goes with the token (resetApi, below): at once, signal or none.
  leftDemo();
  // The one role he had SCRBRD show is this sitting's; an ending he did not ask for keeps it, for him alone.
  showAs(null);
  forgetPerson();
}

/**
 * Everything here that was the person's, but NOT the pad's keys: what a
 * sign-in the server ended leaves behind. The server ends those of the pad's
 * keys that it means to, by name (padKey.js padEnded); a key it has not ended
 * still sends a scorer's balls, so only signOut() deletes them.
 */
export function forgetPerson() {
  // And its alerts: the server was asked first, above; the phone gives up its
  // own end whether or not that arrives (lib/pushLeave.js).
  leavePush();
  _profile = null;
  forgetNames();
  resetApi();
  // The module switches too. They are one school's settings, and a shared
  // device that kept them would draw the previous person's menu.
  resetFeatures();
  resetSports();
  // And the notices: one person's list and count are nobody else's
  // (lib/notifications.js keys them to the session as well).
  resetNotifications();
}

/** The names kept for a ground with no signal: a first-aider's screen (lib/firstAid.js), and the sides of a match this phone was to score (scorer/keptSides.js). */
function forgetNames() {
  void forgetKeptSides();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("scrbrd:first-aid:")) localStorage.removeItem(k); } catch { /* no store */ }
}

/** The signed-in person, or null. Never an authorization answer. */
export function profile() { return _profile; }

// Whose phone the second sign-in step asks for (lib/secondStep.js), for its words alone.
setWho(() => {
  const assignments = _profile?.assignments ?? [];
  return { assignments, officer: assignments.some((/** @type {any} */ a) => roleGrants(a.role, "safeguarding.concern.read")),
    // Never a support hour's borrowed role (expiresAt): the server asks nobody to set up for one.
    asked: assignments.some((/** @type {any} */ a) => !a.expiresAt && !SECOND_STEP_EXEMPT.includes(a.role) && SECOND_STEP.some((c) => roleGrants(a.role, c))) };
});

/**
 * The schools where this person holds a capability, for filling in a form.
 *
 * NOT an authorization answer, and the distinction is the same one couldScore()
 * makes below: this decides which school to PUT IN A REQUEST, never whether the
 * request succeeds. Every route that takes a school id checks it again,
 * server-side, against these same assignments — so a wrong answer here produces
 * a refusal, and the thing it actually prevents is a form that cannot be
 * submitted because the client had no school to name.
 *
 * A list rather than a value: people hold assignments at more than one school —
 * a director of sport at one and a parent at another — and a form that silently
 * picked the first would be guessing on their behalf.
 */
export function schoolsWhere(capability) {
  const seen = new Map();
  for (const a of _profile?.assignments ?? []) {
    if (!a.school || !roleGrants(a.role, capability)) continue;
    if (!seen.has(a.school)) seen.set(a.school, { id: a.school, name: a.schoolName || "This school" });
  }
  return [...seen.values()];
}

/** Is he an assistant coach at this school? What he alone is offered there is asked by the appointment, as the server asks it (db/235). @param {string | null | undefined} schoolId */
export const assistantCoachAt = (schoolId) => !!schoolId && (_profile?.assignments ?? []).some((a) => a.role === "assistantcoach" && a.school === schoolId);

/** Is he one of the ground staff at this school? The routine is theirs alone to change, and the server asks it the same way (db/247). @param {string | null | undefined} schoolId */
export const groundStaffAt = (schoolId) => !!schoolId && (_profile?.assignments ?? []).some((a) => a.role === "facilities" && a.school === schoolId);

/**
 * Does this person hold the capability on an assignment that names NO school?
 *
 * The platform account and the owner's key do: their assignments are
 * tenant-less, so schoolsWhere() above — which lists the schools an
 * assignment names — finds none for them, and a form built on it alone has no
 * school to post to. Server-side a tenant-less assignment reaches every school
 * (app_can(), app_may_grant_at()), so the form offers every school instead and
 * asks which. Same caveat as schoolsWhere(): what to offer, never whether.
 */
export function reachesEverySchool(capability) {
  return (_profile?.assignments ?? []).some((a) => a.school == null && roleGrants(a.role, capability));
}

/**
 * Is this person a school's own office for this capability? The office's acts
 * on a child (his birthday put right, his own sign-in, his parents linked by
 * the office only, his leaving) and the physio's (an injury recorded or
 * reviewed) are refused to anybody holding an assignment that names no school
 * (app_is_platform_wide()): SCRBRD's own people hold the capability and are
 * not a school's staff. What to offer; the server decides again.
 * @param {string} capability
 */
export function officeHolds(capability) {
  return schoolsWhere(capability).length > 0 && !(_profile?.assignments ?? []).some((a) => a.school == null);
}

/**
 * Which of this person's assignments could score this match.
 *
 * Used to decide whether to OFFER the scorer, not whether to allow it: the
 * claim is refused server-side by app_can() against the same rows. Getting
 * this wrong shows someone a button that then says no, which is a UI bug —
 * never an access one.
 */
export function couldScore(schoolId, teamCode) {
  const SCORING = new Set(["directorofsport", "sportsadmin", "coach", "assistantcoach", "scorer"]);
  return (_profile?.assignments ?? []).some((a) =>
    SCORING.has(a.role) &&
    (a.school == null || a.school === schoolId) &&
    (a.team == null || a.team === teamCode));
}

/**
 * May this person finish this match (db/130: scoring.finalise at the home
 * side)? Like couldScore(), it decides whether to OFFER the pad's "Finish the
 * match", never whether to allow it: match_finalise() asks app_can() again.
 */
export function couldFinalise(schoolId, teamCode) {
  return (_profile?.assignments ?? []).some((a) =>
    roleGrants(a.role, "scoring.finalise") &&
    (a.school == null || a.school === schoolId) &&
    (a.team == null || a.team === teamCode));
}

/**
 * May this person ask for Pro mode on this fixture (db/170: team.select or
 * fixture.update at the home side)? Like couldFinalise(), it decides whether
 * to OFFER the control, never whether to allow it: match_capture_request()
 * asks app_can() again.
 */
export function couldAskProMode(schoolId, teamCode) {
  return (_profile?.assignments ?? []).some((a) =>
    (roleGrants(a.role, "team.select") || roleGrants(a.role, "fixture.update")) &&
    (a.school == null || a.school === schoolId) &&
    (a.team == null || a.team === teamCode));
}

/**
 * Is this fixture his to call off on the day alone (db/225): fixture.cancel at
 * its home side, and not the calendar's fixture.update, whose holder has the
 * whole control? What to OFFER; fixture_day_decide() decides.
 * @param {string} schoolId @param {string} teamCode
 */
export function couldDecideToday(schoolId, teamCode) {
  const has = (/** @type {string} */ cap) => (_profile?.assignments ?? []).some((a) => roleGrants(a.role, cap)
    && (a.school == null || a.school === schoolId) && (a.team == null || a.team === teamCode));
  return has("fixture.cancel") && !has("fixture.update");
}

/**
 * May this person confirm the result of this fixture (redesign slice 4;
 * DESIGN_DIRECTION Q2, Kameel, 20 Nov 2026: "the coach confirms the result")?
 * Confirming is db/130's finish: scoring.finalise at the home side. The coach,
 * the director of sport and the sports administrator hold it by their own
 * role; a scorer, pupil or adult, holds it as the scorer, and the scorer's
 * part ends at the last ball: "Your part is done. The coach confirms the
 * result." So an assignment as `scorer` is not counted here. Like
 * couldFinalise(), what to OFFER, never whether: match_finalise() decides,
 * and since db/171 it refuses the scorer too (coach_confirms), by the same
 * rule (@scrbrd/policy roleConfirmsResult()).
 */
export function couldConfirmResult(schoolId, teamCode) {
  return (_profile?.assignments ?? []).some((a) =>
    roleConfirmsResult(a.role) &&
    (a.school == null || a.school === schoolId) &&
    (a.team == null || a.team === teamCode));
}

/**
 * What this person may do AT THIS MATCH, for a capability an umpire holds only at a match he is on (db/254;
 * packages/policy MATCH_ONLY): he sees the school's others and is offered nothing there. A courtesy like the rest:
 * app_can() decides, and ends it when the result is official.
 * @param {string} capability @param {string} matchId
 */
export function couldAtMatch(capability, matchId) {
  return (_profile?.assignments ?? []).some((a) => roleGrants(a.role, capability) && (matchOnly(a.role, capability) || a.fixture ? a.fixture === matchId : true));
}

/** Does he hold it there as the match's umpire, and in no other way? @param {string} capability @param {string} matchId */
export function onlyAsUmpire(capability, matchId) {
  return couldAtMatch(capability, matchId) && !(_profile?.assignments ?? []).some((a) => roleGrants(a.role, capability) && !matchOnly(a.role, capability));
}

/**
 * Is this build talking to a real backend?
 *
 * The answer drives what the UI says out loud. A demo running on mock data
 * must look like a demo — the alternative is someone at a school believing a
 * roster on screen came from their database.
 */
export async function mode() {
  const s = await apiStatus();
  return s.live ? "live" : "demo";
}

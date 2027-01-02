#!/usr/bin/env node
/**
 * SCRBRD — API server.
 *
 * Small, dependency-light, and deliberately dumb about authorization: not one
 * route in this file decides who may see or write anything. Every handler opens
 * a transaction, sets the caller's identity, and runs a query — Postgres decides
 * the rest from the caller's assignments. If a route looks like it is making a
 * security decision, it is a bug.
 *
 * What is mounted:
 *   GET  /api/health
 *   POST /api/auth/dev-login                      (development only)
 *   POST /api/auth/firebase                       sign in with Google (SCRBRD-140, auth/signin-api.mjs)
 *   POST /api/auth/sign-ins, …/claims/:id/confirm the ways a person signs in, and the office's claims
 *   /api/second-step/…                            the second sign-in step's keys (db/212, auth/second-step-api.mjs)
 *   GET  /api/session                             who am I, what am I assigned to
 *   GET  /api/read/:resource                      the governed read path
 *   /api/pilot/…                                  Pilot Match phase 2 (write/pilot-api.mjs, db/151)
 *   POST /api/matches/:id/session/claim           take the scoring token
 *   POST /api/matches/:id/session/heartbeat       keep the lease alive
 *   POST /api/matches/:id/session/handover/arm    offer the token (needs a synced log)
 *   POST /api/matches/:id/session/handover/claim  the incoming device, with the code
 *   POST /api/matches/:id/session/handover/verify confirm the score, then take over
 *   POST /api/matches/:id/session/force-release   recover a dead device (supervisory)
 *   POST /api/matches/:id/events                  append balls (the write path)
 *   GET  /api/matches/:id/toss                    one match's toss
 *   POST /api/matches/:id/session/pad-credential  the pad's resume credential, on a claim (SCRBRD-078)
 *   POST /api/matches/:id/pad-credentials/revoke  the school office ends them
 *   POST /api/auth/sign-out                       this device's sessions and credentials end
 *   POST /api/auth/sign-out-everywhere            every session and credential ends (db/85)
 *   POST /api/auth/users/:id/disable · /enable { reason }   the office ends an account's sessions, saying why (db/85, db/90)
 *   GET  /api/auth/users/:id/preview              what disabling an account would cut (db/90)
 *   GET  /api/auth/users/:id/name                 an adult's name on record, and what a new one would change (db/203)
 *   POST /api/auth/users/:id/name { name, reason? }   the office corrects an adult's name, the principal his senior staff's (db/203)
 *   POST /api/players/:id/assessment              record a coach's skill assessment
 *   POST /api/players/:id/coaching-points         a coaching point: a note with its evidence (db/104)
 *   POST /api/skills/:id/withdraw                 withdraw a score, with a reason (db/104)
 *   POST /api/notes/:id/withdraw                  withdraw a note or a coaching point (db/104)
 *   POST /api/notes/:id/share                     its author shares it with the boy and his parents (db/208)
 *   POST /api/note-shares/:id/take-back           take a share back, with a reason (db/208)
 *   POST /api/players/:id/targets                 set a target on one attribute (db/105)
 *   POST /api/targets/:id/withdraw                withdraw a target, with a reason (db/105)
 *   POST /api/training/:id/plan                   a session's plan from the drill library (db/105)
 *   POST /api/training/:id/attendance             a session's register; never `injured` (db/105)
 *   POST /api/players/:id/leave · /return          the office records that a pupil left, or came back (db/180)
 *   GET  /api/players/:id/leave-preview            what the leaving sheet says before the tap (db/180)
 *   POST /api/players/:id/access-request          ask that player's coach for access
 *   POST /api/players/:id/guardians/:link/revoke { kind, reason }   the office ends one guardian link, saying how and why (db/109)
 *   POST /api/access-requests/:id/decide          answer such a request
 *   POST /api/assignments/:id/end { reason }      end one role (db/77), the row withdrawn, never deleted
 *   GET  /api/matches/:id/events?since=           incremental sync
 *   POST /api/ai/stats-magic, /api/ai/commentary
 *   GET/POST /api/matches/:id/publication      a side of a fixture on the public pages
 *   GET  /api/matches/:id/sheet                the team sheet, names and order, to its family (db/131)
 *   GET  /api/matches/:id/captaincy            am I this match's captain of the day? the pupil's own answer (db/194)
 *   POST /api/matches/:id/captain              the scorer's or coach's one tap: who captains an end today (db/194)
 *   GET  /api/matches/:id/ground-names         the big screen's one answer: sides and the public page's labels (db/153)
 *   GET/POST /api/schools/:id/listing          a school's matches on the public home page
 *   POST /api/schools/:id/listing/hold         the platform holds a school off it (db/179)
 *   GET/POST /api/platform/public-pages        the public pages, switched in the app (db/179)
 *   GET  /api/platform/listing-holds           every school's listing and hold, for the platform
 *   GET  /api/platform/control-log?limit=&before=  the control log, newest first, as the caller's RLS reads it (§6)
 *   POST /api/news/:id/public/{request,approve,withdraw}  a notice on the public home page (db/83)
 *   POST /api/news/:id/edit · /delete             change an unsent plan; throw away one never sent (db/110)
 *   GET/POST /api/players/:id/public-name      a child's public-name consent (and …/never-public, the mark)
 *   POST /api/schools/:id/safeguarding-phone  the number a union publishes for safeguarding (db/213)
 *   GET/POST /api/safeguarding/concerns/:id/stops · GET /safeguarding/stops · POST /safeguarding/stops/:id/lift  the DSO stops an adult, and lifts it (db/251)
 *   GET/POST /api/schools/:id/public-names     a school's names-off switch per age group
 *   GET  /api/public/…, /live/:id, /scorecard/:id  the signed-out pages (off unless
 *                                         PUBLIC_PAGES=on — public/public-api.mjs)
 *
 *   node services/api/server.mjs        # PORT=8787 by default
 *
 * A request signed with the pad's resume credential (Authorization:
 * ScrbrdPad …) is answered by servePad() below and nowhere else: seven routes,
 * its own match, and a 403 for every other path before anything is read.
 */

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname, resolve, sep } from "node:path";
import pg from "pg";
import { setSecurityHeaders } from "./security-headers.mjs";
import { policyReports } from "./policy-report.mjs";
import { askStatsMagic, describeDelivery, statsMagicContext, aiConfigured } from "./ai/ai-service.mjs";
import { readerConfig } from "./ai/scorebook-reader.mjs";
import { sessionProfile, runAsPrincipal, issueLoginCode, afterCommit } from "./auth/auth-db.mjs";
import { keyedWrite, fingerprint } from "./write/replay.mjs";
import { AuthError, verifyToken } from "./auth/auth.mjs";
import { stepAnswer, withStepHeaders } from "./auth/second-step.mjs";
import { isPadAuthorization, padRoute, padPrincipal, padRefusal, padLimit, padCredentialRoutes } from "./auth/pad-resume.mjs";
import { secondStepRoutes } from "./auth/second-step-api.mjs";
import { signInToken, stayRoutes } from "./auth/stay.mjs";
import { phonePinRoutes } from "./auth/phone-pin.mjs";
import { signInRoutes, verifierFromEnv, redeemLimit, redeemRoute } from "./auth/signin-api.mjs";
import { aiLimits } from "./ai/ai-limits.mjs";
import { readRoute, exportRoute, liveResources, readIsNoStore } from "./read/read-api.mjs";
import { importRoutes } from "./io/import-api.mjs";
import { eventRoutes, amendmentRoutes, quarantineRoutes, correctionRoutes, squadRoutes, tossRoutes, conditionsRoutes, officialRoutes, availabilityRoutes, transportRoutes } from "./write/events-api.mjs";
import { secondAccountRoutes } from "./write/second-account.mjs";
import { checkBookRoutes, checkBookBatch, appendCheckEvents } from "./write/check-book-api.mjs";
import { padNotOpenBody } from "./write/pad-opens.mjs";
import { scoutingRoutes, featureRoutes, drsRoutes, broadcastRoutes, sponsorRoutes, moduleAdminRoutes } from "./write/scouting-api.mjs";
import { assessmentRoutes, accessRequestRoutes, developmentNoteRoutes, guardianLinkRoutes, developmentCorrectionRoutes } from "./write/assessment-api.mjs";
import { guardianEndingRoutes } from "./write/guardian-ending-api.mjs";
import { disciplineRoutes } from "./write/discipline-api.mjs";
import { sessionRoutes } from "./realtime/session-routes.mjs";
import { deviceRoutes, notificationRoutes, transportFor } from "./notify/push-api.mjs";
import { startPushWorker, deliveryOn, pushState } from "./notify/worker.mjs";
import { emailFromEnv } from "./notify/email.mjs";
import { emailRoutes } from "./notify/email-api.mjs";
import { startEmailWorker } from "./notify/email-worker.mjs";
import { receiptRoutes } from "./notify/receipts-api.mjs";
import { prefRoutes } from "./notify/prefs-api.mjs";
import { rewardWeightRoutes } from "./rewards/weights-api.mjs";
import { fixtureRoutes } from "./write/fixture-api.mjs";
import { ownerRecoveryRoutes } from "./write/owner-recovery-api.mjs";
import { rosterRoutes } from "./write/roster-api.mjs";
import { dobCaptureRoutes } from "./write/dob-capture-api.mjs";
import { supportAccessRoutes } from "./write/support-access-api.mjs";
import { dutyAuthorityRoutes } from "./write/duty-authority-api.mjs";
import { matchOfficialsRoutes } from "./write/match-officials-api.mjs";
import { contactParentRoutes, contactRoutes } from "./write/contacts-api.mjs";
import { clearanceRoutes } from "./write/clearance-api.mjs";
import { safeguardingRoutes } from "./write/safeguarding-api.mjs";
import { recognitionRoutes } from "./write/recognition-api.mjs";
import { potmRoutes } from "./write/potm-api.mjs";
import { nominationRoutes } from "./write/nomination-api.mjs";
import { coloursRoutes } from "./write/colours-api.mjs";
import { competitionRoutes } from "./write/competitions-api.mjs";
import { playingConditionsRoutes } from "./write/playing-conditions-api.mjs";
import { plannerRoutes } from "./write/planner-api.mjs";
import { schoolSideRoutes } from "./write/school-sides-api.mjs";
import { leagueRoutes } from "./write/league-api.mjs";
// SCRBRD-114 phase 3a (db/69): match results and the league table.
import { resultsRoutes } from "./write/results-api.mjs";
import { matchCardsRoutes } from "./write/match-cards.mjs";
// SCRBRD-130 (db/73–75): the rain rule's reads — venue par, the DLS proposal.
import { rainRoutes } from "./read/rain-api.mjs";
import { requestRoutes } from "./write/requests-api.mjs";
// SCRBRD-140 phase 2 (db/92–93): the school staff register, and the
// request cooldown's lift.
import { registerRoutes } from "./write/register-api.mjs";
import { familyRegisterRoutes } from "./write/family-register-api.mjs";
import { newsRoutes } from "./write/news-api.mjs";
import { kitRoutes } from "./write/kit-api.mjs";
import { workloadRoutes } from "./write/workload-api.mjs";
import { loadRoutes } from "./write/load-api.mjs";
import { injuryRoutes } from "./write/injury-api.mjs";
import { firstAidRoutes } from "./write/first-aid-api.mjs";
import { rosterAddRoutes } from "./write/roster-add-api.mjs";
import { ownHandRoutes } from "./write/own-hand-api.mjs";
import { fitnessRoutes } from "./write/fitness-api.mjs";
import { keyRingLine, readKeyRing } from "./crypto/key-ring.mjs";
import { identityKeeper, identityNumberRoutes, lapseIdentityNumbers } from "./write/identity-number-api.mjs";
import { playerJoinRoutes } from "./write/player-join-api.mjs";
import { trainingRoutes } from "./write/training-api.mjs";
import { officialRegisterRoutes } from "./write/officials-register-api.mjs";
import { publicationRoutes } from "./write/publication-api.mjs";
import { sheetRoutes } from "./read/sheet-api.mjs";
import { logPlatformRead, isPlatformReader } from "./read/platform-reads.mjs";
import { groundNamesRoutes } from "./read/ground-names-api.mjs";
import { listingRoutes } from "./write/listing-api.mjs";
import { demoRoutes } from "./write/demo-api.mjs";
import { platformPublicRoutes } from "./write/platform-public-api.mjs";
import { controlLogRoutes } from "./read/control-log-api.mjs";
import { publicNameRoutes } from "./write/public-name-api.mjs";
import { scorebookRoutes, scorebookFileRoutes } from "./write/scorebook-api.mjs";
// SCRBRD-124 phase 1: parent lift clubs (db/70).
import { liftRoutes } from "./write/lift-api.mjs";
// BOARDING_HOUSE.md slice 1: which boys board, and where (db/233).
import { boardingRoutes } from "./write/boarding-api.mjs";
import { pilotRoutes } from "./write/pilot-api.mjs";
import { followRoutes } from "./write/follow-api.mjs";
// "I am a pupil here" (SCRBRD-140 honesty model, Migration A; db/168).
import { pupilClaimRoutes } from "./write/pupil-claim-api.mjs";
import { parentLinksRoutes } from "./write/parent-links-api.mjs";
import { teamInviteRoutes, JOIN_HEADERS } from "./write/team-invite-api.mjs";
import { parentHomeRoutes } from "./write/parent-home-api.mjs";
// "Allow his own sign-in" (SCRBRD-140 honesty model, Migration B; db/169).
import { pupilSigninRoutes } from "./write/pupil-signin-api.mjs";
// Practice Match's live weather hint, from Google (2026-10-02): a hint, never
// the match's record; nothing stored (weather/weather-api.mjs).
import { weatherRoutes, weatherConfig } from "./weather/weather-api.mjs";
import { objectStoreFromEnv } from "./io/object-store.mjs";
import { PAGE_MAX_BYTES } from "./io/page-image.mjs";
import { publicPages, readPlatformPublicOn, limitsOffWarning, proxyCheck } from "./public/public-api.mjs";
import { MatchHub } from "./realtime/realtime.mjs";
import { schemaRefusal } from "./schema-guard.mjs";
import { revisionFromEnv } from "./revision.mjs";
import { appUrl, port } from "../../tools/db-url.mjs";
import { safeErr } from "./log-safe.mjs";
import { devLoginRefusal } from "./dev-login-guard.mjs";
import { dbConfig, dbPlace, lineState, tlsRefusal, checkIsOff } from "./db-tls.mjs";
import { startLapseSweep } from "./notify/lapse-sweep.mjs";
import { startCareerKeeper } from "./read/career-keeper.mjs";
import { tellWaitingConcerns } from "./notify/waiting-concern.mjs";
import { tellUnreadLinks } from "./notify/unread-links.mjs";
import { startResultAckSweep } from "./notify/result-ack-sweep.mjs";
import { startAvailabilitySweep, remindersOn } from "./notify/availability-sweep.mjs";
import { startAsksSweep, asksOn } from "./notify/asks-sweep.mjs";
/** @import { IncomingMessage, ServerResponse } from "node:http" */
/** @import { Handler, IdHandler, ExactHandler } from "./api-types.mjs" */

// Every deployment and every walk that spawns this server sets PORT and
// WEB_ORIGIN explicitly, so these two defaults are only ever read from a bare
// `pnpm dev:api` in a worktree — port(...) keeps that default offset-aware
// (SCRBRD_PORT_OFFSET) without changing it when the offset is 0, which it is
// everywhere else, including production (Cloud Run always supplies PORT).
const PORT = Number(process.env.PORT || port(8787));
const ORIGIN = process.env.WEB_ORIGIN || `http://localhost:${port(5173)}`;
// A batch of an over's balls is a few KB. A CSV roster is the biggest thing
// that arrives here: four hundred boys with ten columns is about 40 KB, so
// 256 KB carries a large school with room to spare — and a school sending
// something ten times that size has sent the wrong file, which is worth
// refusing rather than parsing.
const MAX_BODY = 256 * 1024;
const DEV = process.env.NODE_ENV !== "production";

// The application connects as scrbrd_app, NOT as the schema owner. Row-level
// security does not apply to a table's owner, so an owner connection runs with
// every policy in db/ silently inert. assertRlsApplies() below refuses to start
// on such a connection; see db/06_app_role.sql for how this was found.
// DATABASE_URL first: it is how every deployment names the application role
// (DEPLOYING.md, Cloud Run). appUrl() is only the local default — this
// worktree's database when SCRBRD_DB is set, the plain local one otherwise.
const DATABASE_URL = process.env.DATABASE_URL || appUrl();
// A remote database is always reached encrypted, its certificate checked,
// whatever the string says of it (db-tls.mjs). Every Pool and Client here
// takes its settings from dbConfig().
const pool = new pg.Pool({ ...dbConfig(DATABASE_URL), max: 10 });
/** What the newest connection is, read from its socket: the start-up log's and /api/health's. */
let dbLine = "not connected";
// An idle connection the database or the network drops raises 'error' on the
// pool. With no listener, Node treats it as unhandled and the whole API exits,
// on a match day as on any other. The pool has already discarded that client
// and opens a fresh one on the next query, so saying so is all there is to do.
pool.on("error", (/** @type {any} */ e) => {
  console.error("database pool: an idle connection failed and was replaced:", safeErr(e));
});
// A connection IN USE is not covered by that: the pool listens to a client
// only while it is idle, so a client that a request holds when the database
// restarts (a compute upgrade, a failover) raises 'error' with no listener and
// the API exits (demo, 3 Dec 2026, 19:02: "results → 57P01", then the crash).
// Every client gets its own listener the moment it connects; the request's own
// query still rejects and is answered as a failed read, and the pool discards
// the broken client when it is released.
pool.on("connect", (/** @type {any} */ c) => {
  dbLine = lineState(c);
  c.on("error", (/** @type {any} */ e) => console.error("database pool: a connection in use failed:", safeErr(e)));
});

/**
 * Refuse to start on a remote database whose certificate does not check, or
 * that offers no encryption: one line with the host and the reason, never the
 * string, the user or the password. Any other failure is left to be reported
 * as it is. The first connection of the process, so nothing is asked of the
 * database before it.
 */
async function assertDatabaseIsWhoItSays() {
  if (checkIsOff(process.env)) {
    console.warn("WARNING: DB_CERTIFICATE_CHECK=off. The database connection is encrypted, but the server's certificate is NOT checked. " +
                 "Remove the variable and restart as soon as the certificate is right (DEPLOYING.md, \"The database connection\").");
  }
  try { (await pool.connect()).release(); }
  catch (e) {
    const why = tlsRefusal(e);
    if (!why) throw e;
    console.error(`Refusing to start: the database at ${dbPlace(DATABASE_URL).host} was not accepted, because ${why}. ` +
                  "See DEPLOYING.md, \"The database connection\".");
    process.exit(1);
  }
}

/**
 * Refuse to serve on a connection that row-level security cannot restrain.
 *
 * Three ways a connection escapes RLS: the role is a superuser, the role has
 * BYPASSRLS, or the role owns the table being queried. All three fail open —
 * every query succeeds, every policy is ignored, and nothing anywhere reports
 * a problem. The unit suites cannot see it (they run against fakes) and the
 * live verifier cannot see it (it deliberately drops to an unprivileged role).
 * A misread DATABASE_URL is all it takes.
 *
 * So the server asks the database what it is, and stops if the answer is wrong.
 */
async function assertRlsApplies() {
  const { rows } = await pool.query(`
    SELECT r.rolname, r.rolsuper, r.rolbypassrls,
           (SELECT count(*) FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind = 'r'
               AND c.relrowsecurity AND NOT c.relforcerowsecurity
               AND pg_has_role(r.oid, c.relowner, 'USAGE')) AS owned_governed_tables
      FROM pg_roles r WHERE r.rolname = current_user`);
  const me = rows[0];
  const problems = [];
  if (me.rolsuper) problems.push("it is a SUPERUSER");
  if (me.rolbypassrls) problems.push("it has BYPASSRLS");
  if (Number(me.owned_governed_tables) > 0)
    problems.push(`it owns ${me.owned_governed_tables} of the tables it would query`);
  if (problems.length) {
    console.error(
      `\nRefusing to start: row-level security would not apply to this connection.\n` +
      `  connected as: ${me.rolname}\n` +
      problems.map((p) => `  problem:      ${p}`).join("\n") +
      `\n\nEvery policy in db/ would be inert and every request would be answered in\n` +
      `full, with nothing reporting a fault. Point DATABASE_URL at scrbrd_app\n` +
      `(see db/06_app_role.sql) rather than at the schema owner.\n`);
    process.exit(1);
  }
}

/**
 * Refuse to serve code the database has not caught up with (SCRBRD-066).
 *
 * The same shape as assertRlsApplies(), for the other way a deploy fails
 * silently: this code expects a migration the database does not have, and
 * every screen that needs it answers 42P01/42883. A revision that does not
 * start never takes traffic on Cloud Run or Render, so the previous one keeps
 * serving until the schema is applied. The list and the reasoning are in
 * schema-guard.mjs; a database AHEAD of the code (schema first) starts fine.
 */
async function assertSchemaCurrent() {
  const refusal = await schemaRefusal(pool);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
}

/**
 * Refuse to start with dev login on unless DATABASE_URL is this machine's
 * database or the demonstration's, never production's (dev-login-guard.mjs):
 * NODE_ENV and ALLOW_DEV_LOGIN are settings, and never enough alone.
 */
function assertDevLoginNotProduction() {
  const refusal = devLoginRefusal(DATABASE_URL, process.env);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
}

// A signing secret has no safe default. In development one is generated per
// boot, which invalidates every token on restart — annoying, and far better
// than a well-known constant that quietly ships.
const SECRET = process.env.SESSION_SECRET || (() => {
  if (!DEV) {
    console.error("SESSION_SECRET is required outside development. Refusing to start.");
    process.exit(1);
  }
  return `dev-only-${Math.random().toString(36).slice(2)}`;
})();

// The keys that seal a child's identity number (db/232, IDENTITY_NUMBERS §3.3).
// Without them the server starts and works, and the doors that take a number say
// it can't be kept yet: a missing setting is not a reason to stop a match day.
const KEYS = readKeyRing(process.env);
const numbers = identityKeeper(KEYS);

const hub = new MatchHub();

// ── The signed-out pages (SCRBRD-083 phase 1) ────────────────────
// OFF unless PUBLIC_PAGES=on. Going live waits on the information officer's
// written confirmation of docs/policy/PUBLIC_DATA.md (the design's phase 1
// "before live"), so a deployment that says nothing serves none of them:
// every public path is the same 404 an unknown fixture gets.
//
// PUBLIC_PSEUDONYM_SECRET keys the per-match pseudonyms that stand in for
// every player id on a public page (public/redact.mjs). It has no safe
// default either: outside development the server refuses to start with the
// pages on and no secret, or with the session's secret reused for it (one
// leak would then be two). In development one is generated per boot, which
// only changes the pseudonyms at the next restart.
const PUBLIC_ON = process.env.PUBLIC_PAGES === "on";
const PUBLIC_SECRET = PUBLIC_ON ? (process.env.PUBLIC_PSEUDONYM_SECRET || (() => {
  if (!DEV) {
    console.error("PUBLIC_PAGES=on needs PUBLIC_PSEUDONYM_SECRET outside development. Refusing to start.");
    process.exit(1);
  }
  return `dev-only-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
})()) : null;
if (PUBLIC_ON && !DEV && (String(PUBLIC_SECRET).length < 32 || PUBLIC_SECRET === SECRET)) {
  console.error("PUBLIC_PSEUDONYM_SECRET must be 32+ characters and not SESSION_SECRET. Refusing to start.");
  process.exit(1);
}
// THE 18 NOV NAMES (Kameel, 18 Nov 2026; docs/policy/PUBLIC_DATA.md, the notes
// after D4): a boy without public consent is shown on every public surface as
// his initial and six dots, "R ••••••", never-public boys alike — "decided,
// not built; production after counsel". So it is an environment setting, no
// migration: PUBLIC_NAME_INITIALS=on switches it on for a DEVELOPMENT
// deployment (the demo service, NODE_ENV=development; docs/pilot/DEMO_COPY.md).
// In production it is refused and every public page keeps its positions
// ("Batter") whatever is set, until Kameel says counsel has read the rule;
// then this line drops `DEV &&` (DEPLOYING.md, the environment table).
// The rule itself is packages/policy/src/public.mjs initialAndDots(), applied
// on the server: the browser is sent the label and decides nothing.
const PUBLIC_INITIALS = DEV && process.env.PUBLIC_NAME_INITIALS === "on";
if (!DEV && process.env.PUBLIC_NAME_INITIALS === "on") {
  console.warn("PUBLIC_NAME_INITIALS=on is ignored in production until counsel has read the 18 Nov rule; public pages show positions.");
}
// THE IN-APP SWITCH (PLATFORM_CONTROLS §4.4, D16; db/179). PUBLIC_PAGES stays
// the outer gate, read at boot: off, no page is served whatever the app says.
// On, every request also asks the platform's switch (platform_public_on()),
// held a few seconds; when the database cannot answer, nothing is served
// either (503, "unreadable" on /api/health, so an outage reads apart from a
// decision: K6). db/179
// starts it "on", so a deploy changes nothing until somebody switches it in
// the app; switching needs no restart.
// The switch is read on a connection of its own (one), so a busy
// match day's queue on the shared pool cannot hold the switch's read past its
// two seconds and turn every public page "unavailable" while the database is
// only busy, not down (PLATFORM_CONTROLS §4.4, K6).
// A connection dropped by the database (a restart, a failover, a pooler
// closing idle sessions) is an 'error' on the pool: logged, never a crash.
// A read that cannot connect or answer in two seconds gives the connection
// back, so later reads do not queue behind it.
const switchPool = PUBLIC_ON ? new pg.Pool({ ...dbConfig(DATABASE_URL), max: 1, allowExitOnIdle: true,
                                             connectionTimeoutMillis: 2000, statement_timeout: 2000 }) : null;
switchPool?.on("error", (e) => console.error("public switch pool:", safeErr(e)));
switchPool?.on("connect", (/** @type {any} */ c) => c.on("error", (/** @type {any} */ e) => console.error("public switch pool, in use:", safeErr(e))));
const publicSite = publicPages({
  pool, enabled: PUBLIC_ON, secret: PUBLIC_SECRET, initials: PUBLIC_INITIALS,
  trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0),
  listenUrl: PUBLIC_ON ? DATABASE_URL : null,
  inApp: () => readPlatformPublicOn(switchPool ?? pool),
});

// ── Tiny Express-shaped adapter ──────────────────────────────────
// The route modules were written against (req, res) with req.params/body/query
// and res.status().json(). Rather than rewrite them for node:http, this maps
// one onto the other — the routes stay framework-agnostic and testable.
// Named once, because a file response needs the same set and a second copy
// would be the one that goes stale — a download that works in development and
// is blocked by the browser in production.
const CORS = {
  "access-control-allow-origin": ORIGIN,
  "access-control-allow-headers": "content-type, authorization",
  // DELETE: a scorebook page taken off its import (SCRBRD-120).
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  // The row count and the filename have to be readable by the page that asked
  // for the download, and a cross-origin response exposes no custom header
  // unless it says so.
  "access-control-expose-headers": "content-disposition, x-scrbrd-rows",
  "vary": "origin",
};

/** @param {ServerResponse} res @param {number} status @param {unknown} body */
const json = (res, status, body) => {
  if (res.writableEnded) return;
  // A refusal the second sign-in step alone made says so (auth/second-step.mjs).
  const answer = stepAnswer(status, body);
  res.writeHead(answer.status, { "content-type": "application/json", ...CORS });
  res.end(JSON.stringify(answer.body));
};

/**
 * The response shim: Express-shaped status()/json() over a bare ServerResponse.
 *
 * IT RECORDS; THE DISPATCHER SENDS. Every write handler answers from inside
 * its transaction — res.json() is called in the runAsPrincipal callback, and
 * withPrincipal() only issues COMMIT once that callback returns. When json()
 * wrote to the socket directly, the 200 could reach the client a few
 * milliseconds before the row was committed: a walk that read the database
 * on the very next line missed it now and then (roster-add, intermittently,
 * on CI), and — the part that matters — a client could be told "saved" for
 * a write whose COMMIT then refused. So json() stores the answer, and the
 * dispatcher flushes it after the handler's promise has resolved, which for
 * a write is after COMMIT. No handler changed; the meaning of their 200 did.
 *
 * THE LAST WORD WINS. A handler that recorded 200 and then, when COMMIT
 * threw, recorded 500 in its catch has answered 500 — the first answer was
 * never sent. rawRes() below overrides json() to write immediately, for the
 * two file responses that end with bytes of their own; both are reads.
 *
 * @typedef {{ status: number, body: unknown }} Sent
 * @typedef {object} Shim
 * @property {number} _status
 * @property {Sent | null} _pending
 * @property {(code: number) => Shim} status
 * @property {(body: unknown) => Shim} json
 * @property {() => Sent | null} flush
 *
 * @param {ServerResponse} res
 * @returns {Shim}
 */
const shim = (res) => ({
  _status: 200,
  _pending: null,
  status(code) { this._status = code; return this; },
  json(body) { this._pending = { status: this._status, body }; return this; },
  /** Send what was recorded, if anything. Returns it, so a caller can act on the status. */
  flush() {
    const sent = this._pending;
    this._pending = null;
    if (sent) json(res, sent.status, sent.body);
    return sent;
  },
});

/**
 * The shim, plus the two methods a file response needs.
 *
 * The CSV routes set their own content-type and content-disposition and end
 * with bytes rather than JSON, so they cannot use the plain shim — it has
 * status() and json() and nothing else. Handed the plain one they throw on
 * writeHead, which is exactly how this was found.
 *
 * @typedef {object} RawShim
 * @property {number} _status
 * @property {Sent | null} _pending
 * @property {(code: number) => RawShim} status
 * @property {(body: unknown) => RawShim} json
 * @property {() => Sent | null} flush
 * @property {(code: number, headers: Record<string, string | number>) => RawShim} writeHead
 * @property {(body?: string | Buffer) => RawShim} end
 *
 * @param {ServerResponse} res
 * @returns {RawShim}
 */
const rawRes = (res) => ({
  ...shim(res),
  _status: 200,
  status(code) { this._status = code; return this; },
  json(body) { json(res, this._status, body); return this; },
  writeHead(code, headers) { res.writeHead(code, { ...CORS, ...headers }); return this; },
  end(body) { res.end(body); return this; },
});

/**
 * The body's exact bytes. A pad resume credential signs their hash, so the
 * bytes are kept rather than only the parse of them.
 * A scorebook page's photo reads up to its own, larger cap (SCRBRD-120).
 * @param {IncomingMessage} req
 * @param {number} [cap]  bytes; MAX_BODY for every JSON body
 * @returns {Promise<Buffer>}
 */
async function readRaw(req, cap = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > cap) throw Object.assign(new Error("payload_too_large"), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/**
 * @param {Buffer} raw
 * @returns {any}  parsed JSON from the wire: every handler validates what it reads
 */
function parseJson(raw) {
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString("utf8")); }
  catch { throw Object.assign(new Error("invalid_json"), { status: 400 }); }
}

/**
 * @param {IncomingMessage} req
 * @returns {Promise<any>}  parsed JSON from the wire: every handler validates what it reads
 */
async function readJson(req) {
  return parseJson(await readRaw(req));
}

// ── Routes ───────────────────────────────────────────────────────
const events  = eventRoutes({ pool, secret: SECRET });
// The session hub, told only once a keyed write has committed (afterCommit,
// auth-db.mjs); outside one, at once, as before.
const session = sessionRoutes({ pool, secret: SECRET, hub: Object.assign(Object.create(hub), {
  /** @param {string} matchId @param {any} s */
  broadcastSession: (matchId, s) => afterCommit(() => hub.broadcastSession(matchId, s)) }) });
// Push delivery (NOTIFICATIONS.md D13): off unless PUSH_DELIVERY=on, whatever
// keys are present. The transport is resolved once, at boot; the worker starts
// with the sweeps, below. my_devices says whether it is available (D15).
const PUSH_ON = deliveryOn(process.env);
const pushOut = transportFor();
const PUSH    = pushState(PUSH_ON, pushOut);
const read    = readRoute({ pool, secret: SECRET, push: PUSH });
// Notices by email (§5.3, db/214): off until POSTMARK_SERVER_TOKEN and the
// settings beside it are there (notify/email.mjs).
const emailOut = emailFromEnv(process.env, { origin: ORIGIN, production: !DEV });
const email    = emailRoutes({ pool, secret: SECRET, email: emailOut, readRaw,
                               trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const assess  = assessmentRoutes({ pool, secret: SECRET });
const access  = accessRequestRoutes({ pool, secret: SECRET });
const notes   = developmentNoteRoutes({ pool, secret: SECRET });
// GA-I26a A1/A2 (db/104, db/105): withdrawing a score or a note, the coaching
// point, and a target.
const development = developmentCorrectionRoutes({ pool, secret: SECRET });
const conduct = disciplineRoutes({ pool, secret: SECRET });
// GA-I36 N2: an approved amendment's void and a released held ball drop the
// fixture's public cache once committed (afterCommit, as the publication
// route's), so the public log answers the new head at once. No hub: nothing
// subscribes to it, and every screen polls (Kameel, 8 Oct).
const amend   = amendmentRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const quarantine = quarantineRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
// TWO_PHONES slice 2: a second account lined up against the pen's book, and
// its three decisions (pen stands, in bulk; the other phone was right).
const secondAccount = secondAccountRoutes({ pool, secret: SECRET });
// SECOND_SCORER (db/183): the check book. Its batches are told apart at the
// events route's door, before anything of the pen's path runs: a batch with
// no event marked `book: "check"` goes to events.append exactly as before.
const checkBook = checkBookRoutes({ pool, secret: SECRET });
/** @type {import("./api-types.mjs").IdHandler} */
const appendEventsOrCheck = async (req, res) => {
  let check;
  try { check = checkBookBatch(req.body?.events); }
  catch (/** @type {any} */ e) { return res.status(e.status || 400).json({ error: e.message }); }
  // db/183 F4: 'check:' is the check book's own key space; the pen's book
  // never sends one.
  if (!check) {
    if (Array.isArray(req.body?.events) && req.body.events.some((/** @type {any} */ ev) => typeof ev?.idempotencyKey === "string" && ev.idempotencyKey.startsWith("check:")))
      return res.status(400).json({ error: "bad_key" });
    return events.append(req, res);
  }
  try {
    res.json(await appendCheckEvents(pool, SECRET, req.headers?.authorization, req.params.id, req.body.events));
  } catch (/** @type {any} */ e) {
    const early = padNotOpenBody(e);
    if (early) return res.status(409).json(early);
    if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
    res.status(e.status || 500).json({ error: e.status ? e.message : (e.code || "error") });
  }
};
// GA-I36 N1: the corrections waiting on a match, and across the reader's matches.
const corrections = correctionRoutes({ pool, secret: SECRET });
const guard   = guardianLinkRoutes({ pool, secret: SECRET });
// Account lifecycle slice 3 (db/109): one link ended, with a kind and a reason.
const guardEnd = guardianEndingRoutes({ pool, secret: SECRET });
const squad   = squadRoutes({ pool, secret: SECRET });
const toss    = tossRoutes({ pool, secret: SECRET });
const officials = officialRoutes({ pool, secret: SECRET });
const ownerRecovery = ownerRecoveryRoutes({ pool, secret: SECRET, trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const register  = officialRegisterRoutes({ pool, secret: SECRET });
const avail    = availabilityRoutes({ pool, secret: SECRET });
const trips    = transportRoutes({ pool, secret: SECRET });
const bulk     = importRoutes({ pool, secret: SECRET, numbers });
const exporter = exportRoute({ pool, secret: SECRET });
const cond    = conditionsRoutes({ pool, secret: SECRET });
const scouting = scoutingRoutes({ pool, secret: SECRET });
const features = featureRoutes({ pool, secret: SECRET });
const drs      = drsRoutes({ pool, secret: SECRET });
const bcast    = broadcastRoutes({ pool, secret: SECRET });
const sponsors = sponsorRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const modAdmin = moduleAdminRoutes({ pool, secret: SECRET });
// The pad's resume credential (SCRBRD-078): issued on a claim, revoked by the
// office or a sign-out. Signed-in routes; a credential reaches none of them.
const padCreds = padCredentialRoutes({ pool, secret: SECRET });
const devices  = deviceRoutes({ pool, secret: SECRET });
const notices  = notificationRoutes({ pool, secret: SECRET });
// Opening a notice and marking notices read (NOTIFICATIONS.md D17).
const receipts = receiptRoutes({ pool, secret: SECRET });
// Switching push off or on for a kind, or a kind about one child (D20, db/120).
const prefs    = prefRoutes({ pool, secret: SECRET });
// The rewards algorithm's coefficients. Write-only by design — see
// services/api/rewards/weights-api.mjs for why there is no matching read.
const rewards  = rewardWeightRoutes({ pool, secret: SECRET });
// Arranging a fixture, which had no route at all — fixture.update was a
// capability in five roles with nothing it could act on.
const fixtures = fixtureRoutes({ pool, secret: SECRET });
// Moving a boy between sides, dated. The history row is the trigger's.
const roster   = rosterRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const dobCapture = dobCaptureRoutes({ pool, secret: SECRET, numbers });
const identityNumbers = identityNumberRoutes({ pool, secret: SECRET, numbers, ring: KEYS });
const playerJoins = playerJoinRoutes({ pool, secret: SECRET, numbers });
const support = supportAccessRoutes({ pool, secret: SECRET });
// SCRBRD-034: a duty linked to the assignment it rests on, and the pause.
const duties = dutyAuthorityRoutes({ pool, secret: SECRET });
const matchOfficials = matchOfficialsRoutes({ pool, secret: SECRET });
// Who to ring for a child. Kept by the family and the office; the driver
// reaches the manifest through the trip, see trip_contacts() in db/08.
const contacts = contactRoutes({ pool, secret: SECRET });
const contactParent = contactParentRoutes({ pool, secret: SECRET });
const clearances = clearanceRoutes({ pool, secret: SECRET });
// Safeguarding, phase 1 (db/57): raising a concern, and the DSO's record.
const safeguarding = safeguardingRoutes({ pool, secret: SECRET });
const recognition = recognitionRoutes({ pool, secret: SECRET });
const potm = potmRoutes({ pool, secret: SECRET });
const nomination = nominationRoutes({ pool, secret: SECRET });
const colours = coloursRoutes({ pool, secret: SECRET });
const competitions = competitionRoutes({ pool, secret: SECRET });
const requests = requestRoutes({ pool, secret: SECRET, numbers });
const staffRegister = registerRoutes({ pool, secret: SECRET });
// The family list (db/174, SCRBRD-140 Migration C): the office's, read and written through db/174's functions.
const familyList = familyRegisterRoutes({ pool, secret: SECRET });
// Parent links the office finishes, and the week's links read by a second person (db/216).
const parentLinks = parentLinksRoutes({ pool, secret: SECRET });
const parentHome = parentHomeRoutes({ pool, secret: SECRET });
const pupilClaims = pupilClaimRoutes({ pool, secret: SECRET });
// Team invite links (db/196, INVITE_LINKS.md). The join read is signed out,
// behind its own per-address limiter, and kept nowhere (JOIN_HEADERS).
const invites = teamInviteRoutes({ pool, secret: SECRET, trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const ownSignin = pupilSigninRoutes({ pool, secret: SECRET });
// Sign-up with Google (SCRBRD-140 phase 1, db/81). Google's keys for
// scrbrd-os; FIREBASE_TEST_KEYS (the walk's own key) is refused in
// production and verifies only a project that is not scrbrd-os.
const firebase = (() => {
  try { return verifierFromEnv({ dev: DEV }); }
  catch (/** @type {any} */ e) { console.error(safeErr(e)); process.exit(1); }
})();
const signIn = signInRoutes({ pool, secret: SECRET, verifier: firebase.verifier,
                              trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
// The second sign-in step's keys (db/212): the address and the owner's key
// secret are settings, read once here.
const stepKeys = secondStepRoutes({ pool, secret: SECRET, trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const step = stepKeys.routes;
// The code redeem's limit, per address and, for a wrong code, per email
// (signin-api.mjs); the pads' signed requests', per address
// (auth/pad-resume.mjs); and the AI routes', per address and per account
// (ai/ai-limits.mjs). Each is this process's memory, kept across requests.
const stay = stayRoutes({ pool, secret: SECRET, trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const boysPhone = phonePinRoutes({ pool, secret: SECRET, verifier: firebase.verifier, trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const redeem = redeemRoute({ pool, secret: SECRET, limit: redeemLimit({ trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV }) });
const padLimited = padLimit({ trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const policyReport = policyReports({ trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
const aiLimit = aiLimits({ trustProxyHops: Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), production: !DEV });
// Behind a proxy with no hops set, every request carries the proxy's address:
// the per-address limits above are skipped rather than lock out everybody.
{
  const off = limitsOffWarning(Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), !DEV);
  if (off) console.warn(off);
}
// And with it set, one line from the first few requests says whether the
// count fits what the proxies send (public-api.mjs proxyCheck()).
const checkProxy = proxyCheck(Number(process.env.PUBLIC_TRUST_PROXY_HOPS || 0), (line) => console.log(line));
/**
 * The signed-in caller of an AI route, then one token from the account's
 * bucket. No session is a 401 with a sentence.
 *
 * Stats-Magic checks the session as every route does (runAsPrincipal:
 * signature, expiry, a session not ended), and reads the database anyway.
 * Commentary checks the token itself, its signature and expiry, and touches
 * no database: it is asked once a ball, beside the pad's own write, and
 * before this check it never queried the database at all, so the pad's load
 * on it stays as it was. A token whose session has been ended keeps
 * commentary, and only commentary, until it expires (thirty minutes at most),
 * within the same per-account limit.
 * @param {"commentary" | "statsMagic"} route @param {any} req
 */
async function aiCaller(route, req) {
  aiLimit.byAddress(route, req);
  /** @type {string} */
  let userId;
  try {
    const bearer = req.headers?.authorization;
    if (route === "commentary") {
      const token = typeof bearer === "string" && bearer.startsWith("Bearer ") ? bearer.slice(7) : null;
      if (!token) throw new AuthError("missing_token");
      userId = String(verifyToken(token, SECRET).sub);
    } else {
      userId = await runAsPrincipal(pool, SECRET, bearer, async (_c, p) => String(p.userId));
    }
  } catch (/** @type {any} */ e) {
    if (e instanceof AuthError) throw Object.assign(new Error("not_signed_in"), { code: "not_signed_in", status: 401, detail: "Sign in to use this." });
    throw e;
  }
  aiLimit.byUser(route, userId);
}
// A notice's public request, approval or withdrawal — and the author's own
// withdrawal of a notice — drops the public news before it answers (db/83).
const news = newsRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const kit = kitRoutes({ pool, secret: SECRET });
const workload = workloadRoutes({ pool, secret: SECRET });
const load = loadRoutes({ pool, secret: SECRET });
const injuries = injuryRoutes({ pool, secret: SECRET });
const firstAid = firstAidRoutes({ pool, secret: SECRET });
const rosterAdd = rosterAddRoutes({ pool, secret: SECRET, numbers });
const ownHand = ownHandRoutes({ pool, secret: SECRET });
const fitness = fitnessRoutes({ pool, secret: SECRET });
const training = trainingRoutes({ pool, secret: SECRET });
// A publish or withdrawal drops the public cache's entry before it answers,
// not when db/59's notification arrives (publication-api.mjs).
const publication = publicationRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const sheet = sheetRoutes({ pool, secret: SECRET });
const groundNames = groundNamesRoutes({ pool, secret: SECRET, initials: PUBLIC_INITIALS });
/**
 * Pattern routes answered with Cache-Control: no-store. "Contact the parent"
 * answers a boy's emergency numbers: no browser or proxy keeps them.
 */
const NO_STORE_ROUTES = new Set([groundNames.read, contactParent.open]);
const listing = listingRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
// The login page's "Start a demo match now": refused unless dev login is on and no account is a real one.
const demo = demoRoutes({ pool, devLoginOn: () => DEV && process.env.ALLOW_DEV_LOGIN === "1",
  onChange: (note) => publicSite.changed(note) });
// The platform's two public switches (db/179): the pages, and one school's hold.
const platformPublic = platformPublicRoutes({ pool, secret: SECRET, variable: PUBLIC_ON,
  onSwitch: () => afterCommit(() => publicSite.switchChanged()),
  onChange: (note) => afterCommit(() => publicSite.changed(note)) });
// The control log (PLATFORM_CONTROLS §6): read as the caller, the policy deciding every row.
const controlLog = controlLogRoutes({ pool, secret: SECRET });
const publicName = publicNameRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
const playing = playingConditionsRoutes({ pool, secret: SECRET });
// The fixture planner, phase 2 (SCRBRD-123, db/67).
const planner = plannerRoutes({ pool, secret: SECRET });
// The sides a school fields (db/242): a list that decides nothing.
const schoolSides = schoolSideRoutes({ pool, secret: SECRET });
const league = leagueRoutes({ pool, secret: SECRET });
// SCRBRD-114 phase 3a (db/69): match results and the league table.
// OFFICIAL_RESULT S1 (db/114): a confirmation, a dispute, a clearing or a
// withdrawal drops the fixture's public entry and the tables once committed
// (afterCommit, as the amendment route's): polling, no hub.
const results = resultsRoutes({ pool, secret: SECRET, onChange: (note) => afterCommit(() => publicSite.changed(note)) });
// The cards of a list in one read (demo, 4 Dec 2026): each match's result and its scorecard lines, as its reader reads them.
const matchCards = matchCardsRoutes({ pool, secret: SECRET });
// SCRBRD-130: the rain rule's reads.
const rain = rainRoutes({ pool, secret: SECRET });
// The scorebook importer (SCRBRD-120, db/63). Its photos go to the private
// store (io/object-store.mjs): Supabase Storage when SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are set, a local directory in development, and
// nothing at all in production without them (uploads answer 503).
const pageStore = objectStoreFromEnv();
const scorebook = scorebookRoutes({ pool, secret: SECRET, store: pageStore, limits: aiLimit });
const scorebookFiles = scorebookFileRoutes({ pool, secret: SECRET, store: pageStore });
// SCRBRD-124 phase 1: parent lift clubs (db/70).
const lifts = liftRoutes({ pool, secret: SECRET });
const boarding = boardingRoutes({ pool, secret: SECRET });
// Pilot Match phase 2 (db/151): its own schema, behind two switches that db/151
// leaves off. Every per-match route answers one not-found to anybody but the owner.
const pilotMatch = pilotRoutes({ pool, secret: SECRET });
// The follow list (EXPERIENCE_PASS Q8, db/160): its Today is the public list,
// kept to the caller's schools by the public pages' own filter.
const follows = followRoutes({ pool, secret: SECRET, today: publicSite.followedToday });
// A person's own list, and his Today from it: kept nowhere, on a shared school
// computer least of all.
NO_STORE_ROUTES.add(follows.list);
NO_STORE_ROUTES.add(follows.today);
NO_STORE_ROUTES.add(pupilClaims.state);
for (const h of [boysPhone.state, boysPhone.code, boysPhone.yes, boysPhone.pin, boysPhone.remove, boysPhone.his, boysPhone.office, boysPhone.letHimChoose, boysPhone.officeHis, boysPhone.mine, boysPhone.officeCode, boysPhone.googleState, boysPhone.googleAdd]) NO_STORE_ROUTES.add(h);
NO_STORE_ROUTES.add(pupilClaims.list);
NO_STORE_ROUTES.add(pupilClaims.asked);
NO_STORE_ROUTES.add(pupilClaims.coachPhones);
NO_STORE_ROUTES.add(pupilClaims.seconds);
NO_STORE_ROUTES.add(familyList.list);
NO_STORE_ROUTES.add(invites.list);
NO_STORE_ROUTES.add(invites.requests);
NO_STORE_ROUTES.add(invites.pupils);
NO_STORE_ROUTES.add(invites.join);
for (const h of [parentHome.ask, parentHome.mine, parentHome.cards, parentHome.letters, parentHome.print]) NO_STORE_ROUTES.add(h);
NO_STORE_ROUTES.add(familyList.redactDue);
NO_STORE_ROUTES.add(parentLinks.note);
NO_STORE_ROUTES.add(parentLinks.links);
NO_STORE_ROUTES.add(ownSignin.state);
NO_STORE_ROUTES.add(ownHand.read);
NO_STORE_ROUTES.add(firstAid.mine);
NO_STORE_ROUTES.add(firstAid.pupils);
NO_STORE_ROUTES.add(firstAid.adultChoices);
// A new school's first office person: a code once, and an address (db/241).
NO_STORE_ROUTES.add(requests.schoolAccept);
NO_STORE_ROUTES.add(requests.schoolStarts);
// Digits, codes and challenges leave in one answer and are kept nowhere.
for (const h of Object.values(step)) NO_STORE_ROUTES.add(h);
// The key is read once, here, and goes nowhere but Google's header. Unset,
// the hint answers 503 weather_unavailable and the scorer picks by hand.
// Only an enrolled account may spend the quota (db/81's app_enrolled()): a
// Google account that signed up and holds nothing is answered 403.
const weather = weatherRoutes({ secret: SECRET, ...weatherConfig(process.env),
  enrolled: (authorization) => runAsPrincipal(pool, SECRET, authorization,
    async (c) => (await c.query("select app_enrolled() as ok")).rows[0]?.ok === true) });

/**
 * Development sign-in.
 *
 * Issues a token for a seeded address with no code exchange, because the pilot
 * has no mail sender yet. It is gated three ways — not production, an explicit
 * opt-in, and the account must exist and be active — and it is the ONLY place
 * in the codebase that mints a token without proving possession of an inbox.
 * The real path is requestMagicLink/redeemMagicLink in auth/auth-db.mjs, which
 * needs the login_code table before it can be turned on.
 * @param {any} body  the request body as sent
 * @param {unknown} [agent]  what the browser says it is
 */
async function devLogin(body, agent) {
  if (!DEV || process.env.ALLOW_DEV_LOGIN !== "1")
    throw Object.assign(new AuthError("dev_login_disabled"), { status: 403 });
  const { email, deviceId, stay } = body;
  if (!email || !deviceId) throw new AuthError("email_and_device_required");
  // Same narrow lookup the real login path uses — the application role cannot
  // read app_user without an identity, and this route is not an exception.
  const { rows } = await pool.query(`select auth_account_for_email($1) as id`, [email]);
  if (!rows[0]?.id) throw new AuthError("no_such_user");
  return signInToken(pool, SECRET, { userId: rows[0].id, deviceId, stay, agent });
}

// Exact paths, then one pattern for the per-match routes. Kept as a table so
// the mounted surface is readable at a glance.
/** @type {Record<string, ExactHandler>} */
const EXACT = {
  "POST /api/auth/dev-login": async (body, req) => devLogin(body, req.headers?.["user-agent"]),
  "GET /api/demo/match": async () => demo.read(),
  "POST /api/demo/match": async (body) => demo.start(body),

  // The owner's own way back in — see owner-recovery-api.mjs. Off by
  // default (501) until OWNER_RECOVERY_SECRET is set on this server.
  "POST /api/auth/owner/recover": ownerRecovery.recover,


  // ── The real login, in two halves ──
  //
  // ISSUE is authenticated and authorised: login_code_issue() refuses anybody
  // who does not hold user.invite at the recipient's school, and refuses a code
  // issued to yourself. The raw code comes back to the ISSUER, once, and is
  // never stored — this is the only moment it exists in readable form.
  //
  // REDEEM is unauthenticated by definition. It runs with no identity, spends
  // the code atomically, and returns a session token for the named device.
  "POST /api/auth/invite": async (body, req) => runAsPrincipal(
    pool, SECRET, req.headers?.authorization,
    (client) => issueLoginCode(client, SECRET, { email: body?.email, userId: body?.userId })),
  // Limited per address before the code is looked at, and per email once one
  // was wrong (429); a right code is never refused by the email's limit.
  "POST /api/auth/redeem": redeem,
  // A phone's own key gets its next token (db/220, auth/stay.mjs).
  "POST /api/auth/stay/challenge": stay.challenge,
  "POST /api/auth/stay/renew": stay.renew,
  // A boy with no email: his phone, from his parent's code (db/264, auth/phone-pin.mjs).
  "POST /api/auth/phone/look": boysPhone.look,
  "POST /api/auth/phone/start": boysPhone.start,
  "POST /api/auth/phone/poster": boysPhone.poster,
  // Sign-in with Google (SCRBRD-140): Google's signed statement, verified
  // here, exchanged for the same token a code ends in. Unauthenticated, rate
  // limited per address and per Google account; auth_identity_sign_in()
  // (db/81) decides — and never links on an email alone where there is
  // anything to protect (claim_required).
  "POST /api/auth/firebase": signIn.exchange,
  // Signing out ends this person's sessions on this device (db/85: the token
  // is refused from its next request) and their pad resume credentials here
  // (db/50), and this device's push registration for them. The client also
  // forgets the keys, which ends them there even
  // when this cannot reach the server.
  "POST /api/auth/sign-out": padCreds.signOut,
  // Stats-Magic's data is built server-side from the read path under the
  // caller's identity — no session, no answer — and every pupil's name is
  // swapped for a token before the model sees it. Commentary needs a session
  // too (assessment of 17 Dec 2026: open, anyone could spend the model on
  // us), and sends the names it is given the same masked way. Both are
  // limited per address and per account (aiCaller(): 401, then 429). See
  // services/api/ai/ai-service.mjs and ai-limits.mjs.
  "POST /api/ai/stats-magic":   async (body, req) => {
    await aiCaller("statsMagic", req);
    const ctx = await statsMagicContext(pool, SECRET, req.headers?.authorization);
    return { answer: await askStatsMagic({ question: body?.question, ...ctx }) };
  },
  "POST /api/ai/commentary": async (body, req) => {
    await aiCaller("commentary", req);
    return { line: await describeDelivery({ situation: body?.situation, names: body?.names }) };
  },
};

/**
 * pattern, method, handler, and — for a route a module owns — that module's key.
 * A pattern with no capture group hands its handler `id: undefined`; only the
 * session routes, all /matches/:id/…, are typed as always having one.
 * @typedef {[RegExp, string, Handler | IdHandler, string?]} Route
 */
/** @type {Route[]} */
const MATCH_ROUTES = [
  [/^\/api\/matches\/([^/]+)\/session\/claim$/,     "POST", session.claim],
  [/^\/api\/matches\/([^/]+)\/session\/heartbeat$/, "POST", session.heartbeat],
  // Handover: arm → claim → verify, plus force-release for a dead device.
  // Every transition is a SECURITY DEFINER function in the database; these
  // handlers run it under the caller's identity and broadcast the new state.
  [/^\/api\/matches\/([^/]+)\/session\/handover\/arm$/,     "POST", session.armHandover],
  [/^\/api\/matches\/([^/]+)\/session\/handover\/claim$/,   "POST", session.claimHandover],
  [/^\/api\/matches\/([^/]+)\/session\/handover\/verify$/,  "POST", session.verifyTakeover],
  [/^\/api\/matches\/([^/]+)\/session\/force-release$/,      "POST", session.forceRelease],
  // db/171: the holder puts the pen down, from the scorer's end screen.
  [/^\/api\/matches\/([^/]+)\/session\/release$/,            "POST", session.release],
  [/^\/api\/matches\/([^/]+)\/events$/,             "POST", appendEventsOrCheck],
  [/^\/api\/matches\/([^/]+)\/events$/,             "GET",  events.list],
  [/^\/api\/matches\/([^/]+)\/amendments$/,        "POST", amend.request],
  // The way out of quarantine: list what is waiting, then accept or reject.
  [/^\/api\/matches\/([^/]+)\/quarantine$/,         "GET",  quarantine.list],
  // TWO_PHONES slice 2 (db/136): the second account beside the pen's book,
  // gated as the quarantine's door is (scoring.amend.approve over the match).
  [/^\/api\/matches\/([^/]+)\/second-account$/,                     "GET",  secondAccount.read],
  // SECOND_SCORER (db/183): the check book — open, close, the sides, the overs, settling.
  [/^\/api\/matches\/([^/]+)\/check-book$/,                         "GET",  checkBook.state],
  [/^\/api\/matches\/([^/]+)\/check-book\/open$/,                    "POST", checkBook.open],
  [/^\/api\/matches\/([^/]+)\/check-book\/close$/,                   "POST", checkBook.close],
  [/^\/api\/matches\/([^/]+)\/check-book\/sides$/,                   "GET",  checkBook.sides],
  [/^\/api\/matches\/([^/]+)\/check-book\/overs$/,                   "GET",  checkBook.overs],
  [/^\/api\/matches\/([^/]+)\/check-book\/settle$/,                  "POST", checkBook.settle],
  // SCORER_MISSING (db/195): the derived "Scorers" line, for the fixture's staff and its umpire.
  [/^\/api\/matches\/([^/]+)\/scorers$/,                           "GET",  checkBook.scorers],
  [/^\/api\/matches\/([^/]+)\/second-account\/pen-stands$/,          "POST", secondAccount.penStands],
  [/^\/api\/matches\/([^/]+)\/second-account\/other-phone-right$/,   "POST", secondAccount.otherPhoneRight],
  // GA-I36 N1: the amendments and held balls on a match, under their own policies.
  [/^\/api\/matches\/([^/]+)\/corrections$/,        "GET",  corrections.forMatch],
  // Naming the side. The two safeguarding triggers on match_squad fire here,
  // and had no way to fire at all before this route existed.
  [/^\/api\/matches\/([^/]+)\/squad$/,             "POST", squad.select],
  // Who that save would refuse, asked before the coach picks. Keeps nothing.
  [/^\/api\/matches\/([^/]+)\/squad\/check$/,       "POST", squad.check],
  // Who captains an end today (db/194, SEASON_ROLLOVER SR-6): the scorer's
  // tap on the pad, through the one door the coach's save also calls.
  [/^\/api\/matches\/([^/]+)\/captain$/,           "POST", squad.captain],
  // Whether a boy can play, said by his family or recorded by his coach.
  // NOT module-gated: a side is picked from availability, and a school that
  // could not collect it would be picking blind.
  [/^\/api\/matches\/([^/]+)\/availability$/,     "POST", avail.declare],
  // Getting the side there. NOT module-gated (Kameel, 13 Nov 2026: "Anything
  // that's switched off for a user should be hidden for that user but still
  // record data"). Logistics holds no child's own data, so a trip and the
  // driver's marks are stored while the module is off; the shell hides the
  // module and every read of it (apps/web/src/lib/features.js). Nothing here is
  // sent to anybody but one notice when a booked trip is put right or called off (db/229).
  [/^\/api\/matches\/([^/]+)\/trip$/,             "POST", trips.trip],
  [/^\/api\/trips\/([^/]+)\/mark$/,               "POST", trips.mark],
  [/^\/api\/trips\/([^/]+)\/driver$/,             "POST", trips.driver],
  [/^\/api\/trips\/([^/]+)\/off$/,                "POST", trips.off],
  [/^\/api\/trips\/([^/]+)\/return$/,             "POST", trips.returns],
  [/^\/api\/trips\/([^/]+)$/,                     "POST", trips.change],
  // The toss. Frozen by the database once a delivery exists.
  [/^\/api\/matches\/([^/]+)\/toss$/,              "POST", toss.record],
  // One match's toss, which is what the pad reads (not every fixture's).
  [/^\/api\/matches\/([^/]+)\/toss$/,              "GET",  toss.read],
  // The pad's resume credential (SCRBRD-078, db/50): issued to the device
  // that holds the token, with an ordinary token; ended by the office.
  [/^\/api\/matches\/([^/]+)\/session\/pad-credential$/, "POST", padCreds.issue],
  [/^\/api\/matches\/([^/]+)\/pad-credentials\/revoke$/,  "POST", padCreds.revoke],
  // Conditions. Unlike the toss, these stay writable during play — weather
  // changes, and that is the reason for recording it.
  [/^\/api\/matches\/([^/]+)\/weather$/,           "POST", cond.weather],
  [/^\/api\/matches\/([^/]+)\/pitch$/,             "POST", cond.pitch,    "fields"],
  // The groundsman's standing record of a ground — the same capability as the
  // pitch report, keyed on the ground rather than the fixture.
  [/^\/api\/grounds\/([^/]+)\/condition$/,          "POST", cond.ground,   "fields"],
  // A FOURTH ELEMENT, on the routes a module owns: the switch that must be on
  // for the route to be reachable at all. Checked once in the dispatcher, so
  // no handler has to remember — and so the read gate and the write gate ask
  // the same function about the same key.
  //
  // Routes with no module here are deliberately ungated. Scoring a match,
  // recording an amendment and naming a squad are the product, not a module
  // somebody may switch off, and a fixture that could not be scored because a
  // menu setting was wrong is a Saturday afternoon nobody recovers.
  //
  // A feature whose writes are already gated in the DATABASE is deliberately
  // not tagged here — see the DRS route below.
  // NOT tagged, though DRS is a switchable feature: since db/154 (Kameel,
  // 13 Nov 2026, "switched off is hidden for that user but still records") a
  // review is STORED while drs_review is off, by the API and by a direct
  // insert alike; the trigger on drs_review no longer asks the feature. What
  // stays off is the read (read-api.mjs, OWNER_OF_READ drs_reviews) and the
  // panel (views/drs.jsx), so a review stored while off is shown only once
  // DRS is on.
  [/^\/api\/matches\/([^/]+)\/drs$/,               "POST", drs.record],
  [/^\/api\/admin\/features\/([^/]+)$/,            "POST", features.set],
  // The two levels below the platform switch. NEVER module-gated themselves —
  // a switch you can turn off and then cannot reach is a switch nobody can
  // turn back on.
  [/^\/api\/admin\/modules\/([^/]+)\/grant$/,     "POST", modAdmin.grant],
  [/^\/api\/admin\/modules\/([^/]+)\/suppress$/,  "POST", modAdmin.suppress],
  // Setting a rewards coefficient. Platform-only through the table's own
  // policy, and never module-gated: the algorithm is the platform's and is not
  // a thing a school switches off.
  [/^\/api\/admin\/reward-weights\/([^/]+)$/,   "POST", rewards.set],
  // Putting a fixture on a public screen, and saying how much of a child's
  // name may go on it. NOT module-gated here, because the switched-off rule
  // (13 Nov 2026) keeps the settings stored; but PUBLISHING is an outward act,
  // so the handler itself refuses `published: true` while the feature is off
  // (scouting-api.mjs broadcastRoutes). Storing, not publishing.
  [/^\/api\/matches\/([^/]+)\/broadcast$/,          "POST", bcast.publish],
  // Appointing the officials. officiating.assign, which until now had nothing
  // it could be exercised on.
  // NOT module-gated (SCRBRD-144): switched off records (Kameel, 13 Nov
  // 2026), so a sheet is stored while Officials is off and named nowhere
  // until it is on. Every read that names an appointment asks the switch:
  // the overlay (db/156, broadcast_state()), the table (db/166,
  // match_official_shown_while_on) and the API's officials, match_duties and
  // duty_suspensions (read-api.mjs OFFICIALS_ON), for the fixture's school
  // and the reader both.
  [/^\/api\/matches\/([^/]+)\/officials$/,         "POST", officials.appoint],
  // The register itself: platform- and competition-level, not a school
  // module, so no module gate — the policies on official/official_accreditation
  // decide (officiating.registry.manage).
  [/^\/api\/officials$/,                             "POST", register.add],
  [/^\/api\/officials\/([^/]+)\/accredit$/,          "POST", register.accredit],
  [/^\/api\/officials\/([^/]+)\/retire$/,            "POST", register.retire],
  // Pushing a notice by hand: closed (NOTIFICATIONS.md D9, S2), 410. A
  // notice reaches phones by itself once published (S3).
  [/^\/api\/notifications\/([^/]+)\/push$/,       "POST", notices.push],
  // Reporting a notice to the school's DSOs, in one tap (D11, CSA SG-9 rule
  // 4). notification_report() (db/91) decides: a reader of the notice, once.
  // NOT module-gated, as the receipt below is not.
  [/^\/api\/notifications\/([^/]+)\/report$/,     "POST", notices.report],
  // Opening a notice: its body (a tiered one's open is logged) and its
  // receipt, as the reader. NOT module-gated: a person's own notices are not
  // a module (modules.mjs).
  [/^\/api\/notifications\/([^/]+)\/read$/,       "POST", receipts.open],
  [/^\/api\/fixtures\/([^/]+)$/,                  "POST", fixtures.amend],
  // Pro mode (db/170): the fixture's coach or the office asks, before the
  // toss, for the shot and the field on every ball. match_capture_request()
  // decides who and when.
  [/^\/api\/fixtures\/([^/]+)\/capture-profile$/,  "POST", fixtures.captureProfile],
  // db/225: the coach's call on his own side's friendly, on the day.
  [/^\/api\/fixtures\/([^/]+)\/on-the-day$/,       "GET",  fixtures.onTheDay],
  [/^\/api\/fixtures\/([^/]+)\/on-the-day$/,       "POST", fixtures.decideOnTheDay],
  // A side of the fixture on the public pages (SCRBRD-083). fixture_publish()
  // (db/47) decides who: broadcast.publish at THAT side's school and team.
  // Not module-gated, like the fixture itself: publishing is off by default
  // and taking a side off must never depend on a menu setting.
  [/^\/api\/matches\/([^/]+)\/publication$/,        "GET",  publication.read],
  [/^\/api\/matches\/([^/]+)\/publication$/,        "POST", publication.set],
  // The team sheet as names and order (REACH R-H, STEP4 Q10): fixture_sheet()
  // (db/131) decides who, per end, as the caller. Not module-gated, as the
  // fixture is not.
  [/^\/api\/matches\/([^/]+)\/sheet$/,             "GET",  sheet.read],
  // The pupil's own question (db/194): is he this match's captain of the day,
  // and as what. Answers about the caller alone; the captain's view of that
  // fixture (SCRBRD-138 C2–C5) is drawn on it.
  [/^\/api\/matches\/([^/]+)\/captaincy$/,         "GET",  sheet.captaincy],
  // The big screen's one answer (PUBLIC_BY_TERMS §2.5; Kameel, 12 Nov 2026,
  // 21:00; Fable's red-team, 13 Nov, B1): each side's flag and the labels
  // the public page would show, from ground_screen_names() (db/153) alone
  // (ground-names-api.mjs). Not module-gated, as the sheet is not.
  [/^\/api\/matches\/([^/]+)\/ground-names$/,      "GET",  groundNames.read],
  // A school's matches on the public home page (SCRBRD-142, db/82):
  // public_listing_set() decides who — broadcast.publish at the school, no
  // team. Not module-gated, as publication is not: taking a school off the
  // front page must never depend on a menu setting.
  [/^\/api\/schools\/([0-9a-f-]{36})\/listing$/,      "GET",  listing.read],
  [/^\/api\/schools\/([0-9a-f-]{36})\/listing$/,      "POST", listing.set],
  // The platform's switches over the public pages (PLATFORM_CONTROLS §4.4,
  // db/179): the pages themselves, and a hold on one school's listing. Each
  // door is db/179's, under platform.tenant.manage, with a reason. Not
  // module-gated: switching the public pages off must never wait on a menu.
  [/^\/api\/schools\/([0-9a-f-]{36})\/listing\/hold$/, "POST", platformPublic.hold],
  [/^\/api\/platform\/public-pages$/,                 "GET",  platformPublic.read],
  [/^\/api\/platform\/public-pages$/,                 "POST", platformPublic.set],
  [/^\/api\/platform\/listing-holds$/,                "GET",  platformPublic.holds],
  [/^\/api\/platform\/control-log$/,                  "GET",  controlLog.list],
  // A child's name on the public pages (SCRBRD-083 C1-C5, db/47): the
  // family's consent, the never-public mark, a school's names-off switch per
  // age group. Each door checks its own authority (public-name-api.mjs). Not
  // module-gated: a "no" that a menu setting could hide is not a "no".
  [/^\/api\/players\/([^/]+)\/public-name$/,          "GET",  publicName.read],
  [/^\/api\/players\/([^/]+)\/public-name$/,          "POST", publicName.consent],
  [/^\/api\/players\/([^/]+)\/never-public$/,         "POST", publicName.mark],
  [/^\/api\/players\/([^/]+)\/never-public\/end$/,    "POST", publicName.unmark],
  [/^\/api\/schools\/([0-9a-f-]{36})\/public-names$/, "GET",  publicName.namesOff],
  [/^\/api\/schools\/([0-9a-f-]{36})\/public-names$/, "POST", publicName.setNamesOff],
];

// Routes keyed on a player rather than a match. Same shape, same shim.
/** @type {Route[]} */
const PLAYER_ROUTES = [
  // Which side he is in, from a date. Writes only player.team_code; the
  // membership history is recorded by the trigger on that column.
  [/^\/api\/players\/([^/]+)\/team$/,           "POST", roster.move],
  // Correcting his name. Writes only player.full_name, under player_update
  // (db/09, player.profile.manage); see roster-api.mjs rename.
  [/^\/api\/players\/([^/]+)\/name$/,           "POST", roster.rename],
  [/^\/api\/players\/([^/]+)\/style$/,          "POST", rosterAdd.style],
  // He says it himself, or a parent of a boy with no sign-in (db/261, own-hand-api.mjs).
  [/^\/api\/players\/([^/]+)\/hand$/,           "GET",  ownHand.read],
  [/^\/api\/players\/([^/]+)\/hand$/,           "POST", ownHand.say],
  // A pupil leaving the school, and coming back (db/180, ACCOUNT_LIFECYCLE
  // D7): the office's two doors, player_leave() and player_return().
  [/^\/api\/players\/([^/]+)\/leave$/,          "POST", roster.leave],
  [/^\/api\/players\/([^/]+)\/return$/,         "POST", roster.return],
  [/^\/api\/players\/([^/]+)\/leave-preview$/,  "GET",  roster.preview],
  // The one door back from a NULL date of birth. Refuses whenever born is
  // already set — see dob-capture-api.mjs for why that is the WHERE clause
  // rather than a check here.
  [/^\/api\/players\/([^/]+)\/date-of-birth$/,  "POST", dobCapture.capture],
  // Correcting one is the office's, and every change is recorded (db/172).
  [/^\/api\/players\/([^/]+)\/date-of-birth\/correction$/, "POST", dobCapture.correct],
  // The office's preview of a correction, and what each person reads after
  // one: the family's and the boy's day, the coach's sheet (db/190).
  [/^\/api\/players\/([^/]+)\/date-of-birth\/correction\/preview$/, "POST", dobCapture.preview],
  [/^\/api\/date-of-birth\/corrected$/,                                "GET",  dobCapture.corrected],
  [/^\/api\/matches\/([0-9a-f-]{36})\/taken-off$/,                     "GET",  dobCapture.takenOff],
  // "Contact the parent" (PARENT_UNANSWERED §(c), Kameel 16 Dec): a boy of his
  // own side has not answered; the coach or team manager reads the boy's live
  // emergency contacts under player.emergency.read, the read he already holds,
  // and each opening and each Call/SMS/WhatsApp tap is a row in access_log.
  // NOT module-gated, as the contacts themselves are not.
  [/^\/api\/matches\/([0-9a-f-]{36})\/contact-parent\/([0-9a-f-]{36})$/, "GET",  contactParent.open],
  [/^\/api\/matches\/([0-9a-f-]{36})\/contact-parent\/([0-9a-f-]{36})$/, "POST", contactParent.tap],
  [/^\/api\/players\/([^/]+)\/date-of-birth\/changes$/,    "GET",  dobCapture.changes],
  // "Coming of age" and the office's "Confirm his date" (db/173).
  [/^\/api\/players\/([^/]+)\/date-of-birth\/confirm$/,    "POST", dobCapture.confirm],
  // A child's identity number (db/232): the office's to write, to tick as seen
  // and to put right; nobody reads the whole of one.
  [/^\/api\/schools\/([0-9a-f-]{36})\/identity-numbers$/,   "GET",  identityNumbers.school],
  // db/238: the numbers written before there were keys, sealed at the owner's word.
  [/^\/api\/platform\/identity-numbers$/,        "GET",  identityNumbers.onFile],
  [/^\/api\/platform\/identity-numbers\/seal$/,  "POST", identityNumbers.seal],
  [/^\/api\/players\/([0-9a-f-]{36})\/identity-number$/,    "POST", identityNumbers.put],
  [/^\/api\/players\/([0-9a-f-]{36})\/identity-number\/seen$/, "POST", identityNumbers.seen],
  [/^\/api\/players\/([0-9a-f-]{36})\/identity-number\/beside$/, "GET", identityNumbers.beside],
  // Two records of one boy (db/236): asked by one of the school office, decided by another.
  [/^\/api\/schools\/([0-9a-f-]{36})\/record-joins$/,      "GET",  playerJoins.list],
  [/^\/api\/players\/([0-9a-f-]{36})\/record-join$/,       "GET",  playerJoins.beside],
  [/^\/api\/players\/([0-9a-f-]{36})\/record-join$/,       "POST", playerJoins.ask],
  [/^\/api\/record-joins\/([0-9a-f-]{36})\/decide$/,       "POST", playerJoins.decide],
  [/^\/api\/record-joins\/([0-9a-f-]{36})\/undo$/,         "POST", playerJoins.undo],
  [/^\/api\/record-joins\/([0-9a-f-]{36})\/sort$/,         "POST", playerJoins.sort],
  [/^\/api\/schools\/([0-9a-f-]{36})\/coming-of-age$/,       "GET",  dobCapture.comingOfAge],
  [/^\/api\/schools\/([0-9a-f-]{36})\/sides$/,               "GET",  schoolSides.list],
  [/^\/api\/schools\/([0-9a-f-]{36})\/sides$/,               "POST", schoolSides.add],
  [/^\/api\/schools\/([0-9a-f-]{36})\/sides\/retire$/,       "POST", schoolSides.retire],
  // The guardian links a corrected date of birth dated, for the office (db/176).
  [/^\/api\/schools\/([0-9a-f-]{36})\/date-of-birth\/links$/, "GET",  dobCapture.linksToReview],
  // What followed a correction, and the office's tap, "Leave it ended" or
  // "Seen" on each (db/188).
  [/^\/api\/schools\/([0-9a-f-]{36})\/date-of-birth\/followups$/, "GET",  dobCapture.followups],
  [/^\/api\/date-of-birth\/followups\/([0-9a-f-]{36})\/reopen$/,     "POST", dobCapture.reopen],
  [/^\/api\/date-of-birth\/followups\/([0-9a-f-]{36})\/settle$/,     "POST", dobCapture.settle],
  // SCRBRD-012. One role at one school for an hour, on the record — see
  // support-access-api.mjs. In this table rather than the fixed one so a
  // retried "begin" with an Idempotency-Key answers from its receipt.
  [/^\/api\/support\/access$/,                    "POST", support.begin],
  [/^\/api\/support\/access\/([^/]+)\/end$/,       "POST", support.end],
  // SCRBRD-034. The school office links a match duty to the fixture-scoped
  // assignment it rests on, and suspends or lifts it with a reason — see
  // duty-authority-api.mjs. NOT module-gated: taking authority away must not
  // depend on a menu setting.
  [/^\/api\/duties\/([^/]+)\/link$/,              "POST", duties.link],
  [/^\/api\/duties\/([^/]+)\/suspend$/,           "POST", duties.suspend],
  [/^\/api\/duties\/([^/]+)\/lift$/,              "POST", duties.lift],
  // db/222: umpires and a scorer on a match, one on or one off, and the school's own umpires.
  [/^\/api\/matches\/([^/]+)\/officials\/sheet$/,  "GET",  matchOfficials.sheet],
  [/^\/api\/matches\/([^/]+)\/officials\/add$/,    "POST", matchOfficials.add],
  [/^\/api\/duties\/([^/]+)\/take-off$/,          "POST", matchOfficials.takeOff],
  [/^\/api\/schools\/([^/]+)\/umpires$/,          "POST", matchOfficials.register],
  [/^\/api\/school-umpires\/([^/]+)$/,            "POST", matchOfficials.correct],
  [/^\/api\/school-umpires\/([^/]+)\/retire$/,    "POST", matchOfficials.retire],
  [/^\/api\/players\/([^/]+)\/emergency-contacts$/, "POST", contacts.add],
  [/^\/api\/emergency-contacts\/([^/]+)\/retire$/,   "POST", contacts.retire],
  // db/238: a parent's link has ended, and the office has looked at whom to ring for him.
  [/^\/api\/players\/([^/]+)\/emergency-contacts\/checked$/, "POST", contacts.checked],
  [/^\/api\/clearances$/,                           "POST", clearances.record],
  [/^\/api\/clearances\/([^/]+)\/revoke$/,          "POST", clearances.revoke],
  // Honours are awarded and withdrawn, never edited; a cap baseline is where
  // a side's ledger starts. recognition.manage, through the tables' policies.
  [/^\/api\/honours$/,                              "POST", recognition.award],
  [/^\/api\/honours\/([^/]+)\/withdraw$/,           "POST", recognition.withdraw],
  [/^\/api\/honours\/([^/]+)\/public$/,             "POST", recognition.setPublic],
  // RECOGNITION R6 (db/142): Player of the Match, the coach's path. Every
  // rule is the doors': recognition.match.award over the side, the sheet, a
  // verified match, never the boy himself or his guardian.
  [/^\/api\/matches\/([^/]+)\/player-of-match$/,          "GET",  potm.state],
  [/^\/api\/matches\/([^/]+)\/player-of-match$/,          "POST", potm.award],
  [/^\/api\/matches\/([^/]+)\/player-of-match\/withdraw$/, "POST", potm.withdraw],
  // RECOGNITION R7 (db/144): the captain's nomination. Every rule is the
  // doors': the season's captain on the sheet as himself (D14, D16), the
  // side's staff reading it (D8), R6's deciders deciding it (D18).
  [/^\/api\/matches\/([^/]+)\/player-of-match\/nomination$/,        "GET",  nomination.state],
  [/^\/api\/matches\/([^/]+)\/player-of-match\/nomination$/,        "POST", nomination.nominate],
  [/^\/api\/matches\/([^/]+)\/player-of-match\/nomination\/decide$/, "POST", nomination.decide],
  [/^\/api\/player-of-match\/to-decide$/,                              "GET",  nomination.toDecide],
  // RECOGNITION R10 (db/148): a correction moved what an award stood on; its
  // decider reads the review and lets the award stand (or withdraws it above).
  [/^\/api\/player-of-match\/to-review$/,                              "GET",  recognition.toReview],
  [/^\/api\/player-of-match\/reviews\/([^/]+)\/stand$/,              "POST", recognition.stand],
  // RECOGNITION R8 (db/146): Colours. Every rule is the doors': the side's
  // coach nominates (A17), the director of sport or the principal decides,
  // never the nominator, never a guardian of the boy (D9, D10).
  [/^\/api\/colours\/nominations$/,                   "GET",  colours.list],
  [/^\/api\/colours\/nominations$/,                   "POST", colours.nominate],
  [/^\/api\/colours\/nominations\/([^/]+)\/decide$/, "POST", colours.decide],
  [/^\/api\/cap-baselines$/,                        "POST", recognition.baseline],
  // RECOGNITION R9 (db/143): a rate record board's published minimum.
  [/^\/api\/record-minimums$/,                      "POST", recognition.recordMinimum],
  // The rewards figure. A GET on the id-bearing table, keyed on nothing: the
  // rows are whoever the principal may read, narrowed by ?teamCode.
  [/^\/api\/rewards$/,                              "GET",  rewards.figures],
  // Asking for a role, and answering. /api/schools carries no principal; the
  // stranger's sign-up (/api/onboard) is retired (EXPERIENCE_PASS Q13): a
  // request is asked signed in, from the no-school home.
  [/^\/api\/schools$/,                              "GET",  requests.schools],
  // The ways a person signs in (SCRBRD-140, db/81): their own, and the
  // office's claims list and revocations. Every decision is a db/81 function.
  [/^\/api\/auth\/sign-ins$/,                        "POST", signIn.link],
  [/^\/api\/stay-signed-in$/,                       "GET",  signIn.stayState],
  [/^\/api\/stay-signed-in$/,                       "POST", signIn.stayTurn],
  [/^\/api\/auth\/sign-ins\/([^/]+)\/revoke$/,       "POST", signIn.revokeOwn],
  [/^\/api\/auth\/users\/([^/]+)\/sign-ins$/,        "GET",  signIn.accountSignIns],
  [/^\/api\/auth\/office\/sign-ins\/([^/]+)\/revoke$/, "POST", signIn.revokeOffice],
  // GA-I03 (db/85): every session ends — yours, or, by the office or the
  // owner, an account's. An API route each; no screen calls them yet.
  [/^\/api\/auth\/sign-out-everywhere$/,          "POST", signIn.signOutEverywhere],
  [/^\/api\/auth\/users\/([^/]+)\/disable$/,        "POST", signIn.disable],
  [/^\/api\/auth\/users\/([^/]+)\/enable$/,         "POST", signIn.enable],
  // Account lifecycle slice 2 (db/90): what disabling would cut, before the tap.
  [/^\/api\/auth\/users\/([^/]+)\/preview$/,        "GET",  signIn.preview],
  // db/203: the office corrects an adult's name (a pupil's is /api/players/:id/name).
  [/^\/api\/auth\/users\/([^/]+)\/name$/,           "GET",  signIn.namePreview],
  [/^\/api\/auth\/users\/([^/]+)\/name$/,           "POST", signIn.rename],
  [/^\/api\/auth\/users\/([^/]+)\/email$/,          "GET",  signIn.emailPreview],
  [/^\/api\/auth\/users\/([^/]+)\/email$/,          "POST", signIn.correctEmail],
  [/^\/api\/auth\/claims\/([^/]+)\/confirm$/,        "POST", signIn.confirmClaim],
  [/^\/api\/auth\/claims\/([^/]+)\/decline$/,        "POST", signIn.declineClaim],
  [/^\/api\/requests$/,                             "POST", requests.request],
  [/^\/api\/requests\/([^/]+)\/withdraw$/,           "POST", requests.withdraw],
  [/^\/api\/requests\/([^/]+)\/decide$/,             "POST", requests.decide],
  // "Ask SCRBRD to add my school" (db/158, Q22): the asker's note, and the
  // platform's answer. Each decision is a db/158 definer's, under the caller.
  [/^\/api\/school-requests$/,                      "POST", requests.schoolAsk],
  [/^\/api\/school-requests\/([^/]+)\/decide$/,      "POST", requests.schoolDecide],
  [/^\/api\/school-requests\/([^/]+)\/accept$/,      "POST", requests.schoolAccept],
  [/^\/api\/platform\/school-starts$/,               "GET",  requests.schoolStarts],
  // "I am a pupil here" (db/168, the honesty model's Migration A): the boy's
  // own claim, state and way out, and the office's Pupil claims list. Every
  // decision is a db/168 definer's, under the caller.
  [/^\/api\/pupil\/state$/,                         "GET",  pupilClaims.state],
  [/^\/api\/pupil\/claim$/,                         "POST", pupilClaims.claim],
  [/^\/api\/pupil\/remove$/,                        "POST", pupilClaims.removeSelf],
  [/^\/api\/pupil-claims$/,                          "GET",  pupilClaims.list],
  [/^\/api\/pupil-claims\/clear$/,                   "POST", pupilClaims.clear],
  [/^\/api\/pupil-claims\/([^/]+)\/recognise$/,      "POST", pupilClaims.recognise],
  [/^\/api\/pupil-claims\/([^/]+)\/decline$/,        "POST", pupilClaims.decline],
  [/^\/api\/pupil-claims\/([^/]+)\/not-him$/,        "POST", pupilClaims.notHim],
  [/^\/api\/pupil-claims\/([^/]+)\/coach$/,          "POST", pupilClaims.coach],
  [/^\/api\/schools\/([^/]+)\/sides\/([^/]+)\/phones$/, "GET",  pupilClaims.coachPhones],
  [/^\/api\/pupil-claims\/([^/]+)\/family-yes$/,     "POST", pupilClaims.familyYes],
  [/^\/api\/pupil-claims\/([^/]+)\/family-not-him$/, "POST", pupilClaims.familyNotHim],
  [/^\/api\/pupil-claims\/([^/]+)\/new-words$/,      "POST", pupilClaims.newWords],
  [/^\/api\/family\/signins$/,                      "GET",  pupilClaims.asked],
  [/^\/api\/pupil-seconds$/,                       "GET",  pupilClaims.seconds],
  [/^\/api\/pupil-seconds\/([^/]+)$/,              "POST", pupilClaims.secondSay],
  // db/169: a boy's own sign-in, the family's yes or no and the office's form on
  // file. Every decision is a db/169 definer's, under the caller.
  // A boy with no email: his phone and a PIN, from his parent's side (db/264).
  [/^\/api\/auth\/phone\/mine$/,                     "POST", boysPhone.mine],
  [/^\/api\/auth\/phone\/google$/,                   "GET",  boysPhone.googleState],
  [/^\/api\/auth\/phone\/google$/,                   "POST", boysPhone.googleAdd],
  [/^\/api\/family\/google\/([^/]+)\/yes$/,         "POST", boysPhone.googleYes],
  [/^\/api\/family\/google\/([^/]+)\/no$/,          "POST", boysPhone.googleNo],
  [/^\/api\/players\/([^/]+)\/phone$/,               "GET",  boysPhone.state],
  [/^\/api\/players\/([^/]+)\/phone\/code$/,         "POST", boysPhone.code],
  [/^\/api\/players\/([^/]+)\/phone\/yes$/,          "POST", boysPhone.yes],
  [/^\/api\/players\/([^/]+)\/phone\/pin$/,          "POST", boysPhone.pin],
  [/^\/api\/players\/([^/]+)\/phone\/remove$/,       "POST", boysPhone.remove],
  // The school office's part of it, with him there (db/265).
  [/^\/api\/players\/([^/]+)\/phone\/his$/,          "POST", boysPhone.his],
  [/^\/api\/players\/([^/]+)\/phone\/office$/,       "GET",  boysPhone.office],
  [/^\/api\/players\/([^/]+)\/phone\/office\/new-pin$/, "POST", boysPhone.letHimChoose],
  [/^\/api\/players\/([^/]+)\/phone\/office\/his$/, "POST", boysPhone.officeHis],
  [/^\/api\/players\/([^/]+)\/phone\/office\/code$/, "POST", boysPhone.officeCode],
  [/^\/api\/players\/([^/]+)\/own-signin$/,          "GET",  ownSignin.state],
  [/^\/api\/players\/([^/]+)\/own-signin$/,          "POST", ownSignin.set],
  [/^\/api\/players\/([^/]+)\/own-signin\/office$/,  "POST", ownSignin.office],
  // The office opening an account for somebody already on the roster — the
  // push half of onboarding. Authenticated: enrol_person() checks
  // user.role.assign and the granter table under the caller's identity.
  [/^\/api\/users$/,                                "POST", requests.enrol],
  // Ending one role (db/77). role_assignment_end() decides who may, and
  // answers every refusal with a code the route turns into words.
  [/^\/api\/assignments\/([^/]+)\/end$/,           "POST", requests.endAssignment],
  // The school staff register (SCRBRD-140 phase 2, db/92). Every decision is
  // a db/92 function's, under the caller: the office checks, imports, reads,
  // withdraws and clears; a signing-in staff member claims what was listed
  // for the address Google verified. NOT module-gated: it is how staff get in.
  [/^\/api\/register\/([0-9a-f-]{36})$/,             "POST", staffRegister.upload],
  [/^\/api\/register\/([0-9a-f-]{36})$/,             "GET",  staffRegister.list],
  [/^\/api\/register\/rows\/([0-9a-f-]{36})\/withdraw$/, "POST", staffRegister.withdraw],
  [/^\/api\/register\/([0-9a-f-]{36})\/redact$/,     "GET",  staffRegister.redactDue],
  [/^\/api\/register\/([0-9a-f-]{36})\/redact$/,     "POST", staffRegister.redact],
  [/^\/api\/join\/register-claim$/,                   "POST", staffRegister.claim],
  // The family list (db/174): the office uploads and reads it; a parent's
  // request (POST /api/requests with `born`) is what claims a row.
  // Team invite links (db/196). /api/join/:token is signed out.
  [/^\/api\/invites$/,                              "POST", invites.make],
  [/^\/api\/posters$/,                              "POST", invites.poster],
  [/^\/api\/invites\/([^/]+)\/pupils$/,             "GET",  invites.pupils],
  [/^\/api\/invites\/([^/]+)\/renew$/,              "POST", invites.renew],
  [/^\/api\/invites\/([^/]+)\/withdraw$/,           "POST", invites.withdraw],
  [/^\/api\/invites\/([^/]+)\/resume$/,             "POST", invites.resume],
  [/^\/api\/invites\/([^/]+)\/requests$/,           "GET",  invites.requests],
  [/^\/api\/invites\/([^/]+)\/decline$/,            "POST", invites.decline],
  [/^\/api\/schools\/([^/]+)\/invites$/,            "GET",  invites.list],
  [/^\/api\/requests\/([^/]+)\/confirm$/,           "POST", invites.confirm],
  [/^\/api\/join\/([A-Za-z0-9_-]{1,64})$/,           "GET",  invites.open],
  [/^\/api\/join\/([A-Za-z0-9_-]{1,64})\/school$/,   "GET",  invites.join],
  [/^\/api\/join\/([A-Za-z0-9_-]{1,64})\/follow$/,   "POST", invites.follow],
  // A parent asking from home (db/266).
  [/^\/api\/join\/([A-Za-z0-9_-]{1,64})\/child$/,    "POST", parentHome.ask],
  [/^\/api\/invites\/([^/]+)\/letters$/,            "GET",  parentHome.letters],
  [/^\/api\/invites\/([^/]+)\/letters$/,            "POST", parentHome.print],
  [/^\/api\/parent-askings\/mine$/,                "GET",  parentHome.mine],
  [/^\/api\/parent-askings$/,                      "GET",  parentHome.cards],
  [/^\/api\/parent-askings\/([^/]+)$/,            "POST", parentHome.say],
  [/^\/api\/players\/([^/]+)\/parent-links-note$/,  "GET",  parentLinks.note],
  [/^\/api\/players\/([^/]+)\/parent-links-mark$/,  "POST", parentLinks.mark],
  [/^\/api\/parent-links-second$/,                "GET",  parentLinks.second],
  [/^\/api\/parent-links-second\/([^/]+)$/,       "POST", parentLinks.secondSay],
  [/^\/api\/parent-links\/([^/]+)$/,               "GET",  parentLinks.links],
  [/^\/api\/parent-links\/([^/]+)\/read$/,         "POST", parentLinks.read],
  [/^\/api\/family-list\/([0-9a-f-]{36})$/,          "POST", familyList.upload],
  [/^\/api\/family-list\/([0-9a-f-]{36})$/,          "GET",  familyList.list],
  [/^\/api\/family-list\/rows\/([0-9a-f-]{36})\/withdraw$/, "POST", familyList.withdraw],
  [/^\/api\/family-list\/([0-9a-f-]{36})\/redact$/,  "GET",  familyList.redactDue],
  [/^\/api\/family-list\/([0-9a-f-]{36})\/redact$/,  "POST", familyList.redact],
  // db/93: a DSO at one of its schools lifts a request cooldown.
  [/^\/api\/cooldowns\/([0-9a-f-]{36})\/lift$/,       "POST", staffRegister.liftCooldown],
  // The newsfeed. Which tier a post needs is decided by its ANCHOR, inside the
  // INSERT policy — see db/12 — so these routes carry no capability checks.
  [/^\/api\/news$/,                                 "POST", news.publish],
  [/^\/api\/news\/([^/]+)\/publish$/,               "POST", news.send],
  [/^\/api\/news\/([^/]+)\/withdraw$/,              "POST", news.withdraw],
  [/^\/api\/news\/([^/]+)\/edit$/,                  "POST", news.edit],
  [/^\/api\/news\/([^/]+)\/delete$/,                "POST", news.discard],
  // The public home page (SCRBRD-142 §3, db/83). The three functions decide
  // who: the author asks; a school-wide publisher who is not the author
  // approves; the author or any publisher at the school takes it down.
  [/^\/api\/news\/([^/]+)\/public\/request$/,       "POST", news.public_request],
  [/^\/api\/news\/([^/]+)\/public\/approve$/,       "POST", news.public_approve],
  [/^\/api\/news\/([^/]+)\/public\/withdraw$/,      "POST", news.public_withdraw],
  [/^\/api\/drills$/,                               "POST", kit.drill],
  [/^\/api\/equipment$/,                            "POST", kit.equipment],
  [/^\/api\/equipment\/([^/]+)\/issue$/,             "POST", kit.issue],
  [/^\/api\/equipment-issues\/([^/]+)\/return$/,     "POST", kit.giveBack],
  [/^\/api\/passport\/consent$/,                     "POST", kit.consent],
  [/^\/api\/passport\/consent\/([^/]+)\/withdraw$/,   "POST", kit.withdrawConsent],
  // A high school's own ceiling on an Open-band bowler's overs. Refused
  // outright for anything that is not kind = 'school' — see the trigger.
  [/^\/api\/bowling-ceiling$/,                       "POST", workload.ceiling],
  // A nets or training session's load, as a band (SCRBRD-110 phase 1): the
  // coach for his group, the boy for himself. load_entry's policy and stamp
  // decide everything; the module gate is here and in the stamp.
  [/^\/api\/load-entry$/,                           "POST", load.entry, "workload_monitoring"],
  [/^\/api\/load-entry\/([^/]+)\/take-back$/,       "POST", load.takeBack, "workload_monitoring"],
  // A boy's fitness tests (db/268): one result, and one put right or taken back.
  // No module key: the functions ask the switch for the boy's own school.
  [/^\/api\/players\/([^/]+)\/fitness-tests$/,     "POST", fitness.record],
  [/^\/api\/fitness-tests\/([^/]+)\/correct$/,     "POST", fitness.correct],
  // Health monitoring's own consent, for one child: his guardian, the office
  // from its forms, or he himself from eighteen. NOT module-gated, as the
  // scouting consent below is not: a withdrawal a school could switch off by
  // hiding a module is not a withdrawal. Where the module is off, the
  // screens (the toggle, the one-time prompt, the eighteen card) simply do
  // not draw — the `consents` read's `module_on` (SCRBRD-110 §9.1, Decided
  // 2), not this route — so no family is asked to answer through the UI;
  // this route still answers a direct POST, and its record counts again the
  // day the school switches the module on.
  [/^\/api\/players\/([^/]+)\/consents\/health$/,    "POST", load.healthConsent],
  // The physio's injury record and its reviews (GA-I19 slice A, db/111).
  // Each calls one SECURITY DEFINER function that decides who may: the
  // physio at the boy's school, never his family, never under a support
  // session (injury-api.mjs). Module-gated on Injuries, as the function is.
  [/^\/api\/injuries$/,                               "POST", injuries.record, "injuries"],
  [/^\/api\/injuries\/([^/]+)\/reviews$/,              "POST", injuries.review, "injuries"],
  // Hurt, off the field (db/226): said from the match, and how it ends.
  [/^\/api\/matches\/([^/]+)\/hurt$/,                  "POST", injuries.hurtSay, "injuries"],
  [/^\/api\/hurt\/([^/]+)\/end$/,                      "POST", injuries.hurtEnd, "injuries"],
  // A first-aider for one match (db/239). Not module-gated: each function asks Injuries itself, and a person can always be taken off.
  [/^\/api\/first-aid\/mine$/,                        "GET",  firstAid.mine],
  [/^\/api\/matches\/([^/]+)\/first-aid$/,            "GET",  firstAid.sheet],
  [/^\/api\/matches\/([^/]+)\/first-aid$/,            "POST", firstAid.say],
  [/^\/api\/first-aid\/steps\/([^/]+)\/take-back$/,   "POST", firstAid.takeBack],
  [/^\/api\/first-aiders\/([^/]+)\/understood$/,      "POST", firstAid.understood],
  [/^\/api\/first-aiders\/([^/]+)\/take-off$/,        "POST", firstAid.takeOff],
  [/^\/api\/first-aiders\/([^/]+)\/put-right$/,       "POST", firstAid.putRight],
  [/^\/api\/matches\/([^/]+)\/first-aiders$/,         "GET",  firstAid.school],
  [/^\/api\/matches\/([^/]+)\/first-aider-here$/,     "GET",  firstAid.here],
  [/^\/api\/matches\/([^/]+)\/first-aiders$/,         "POST", firstAid.putOn],
  // db/254: a pupil with the bag, his parents' word on it, and the adult off the field.
  [/^\/api\/matches\/([^/]+)\/first-aider-pupils$/,   "GET",  firstAid.pupils],
  [/^\/api\/first-aiders\/([^/]+)\/adult$/,           "POST", firstAid.adult],
  [/^\/api\/first-aid\/family$/,                      "POST", firstAid.familySay],
  [/^\/api\/match-adults\/([^/]+)\/leave$/,           "POST", firstAid.adultLeave],
  [/^\/api\/matches\/([^/]+)\/adult-choices$/,        "GET",  firstAid.adultChoices],
  [/^\/api\/matches\/([^/]+)\/side-adult$/,           "POST", firstAid.sideAdultSay],
  [/^\/api\/schools\/([^/]+)\/first-aid-page$/,       "GET",  firstAid.page],
  [/^\/api\/schools\/([^/]+)\/first-aid-page$/,       "POST", firstAid.answer],
  // A boy joins the roster one at a time, under the same authority as the
  // bulk CSV import (player.profile.manage).
  [/^\/api\/players$/,                               "POST", rosterAdd.add],
  // A session on the training calendar, under team.manage — the same
  // capability that already keeps the drill library and the kit register.
  // Tagged with the module that owns training_session. It was not, so a
  // school that switched Training off was refused the read of a session it
  // could still schedule — the half-working setting smoke-modules.mjs
  // describes, found by making that walk try every module's write.
  [/^\/api\/training$/,                              "POST", training.schedule, "training"],
  [/^\/api\/training\/([^/]+)\/change$/,          "POST", training.change, "training"],
  // GA-I26a A2 (db/105): a session's plan, keyed to the drill library and
  // replaced whole, and its register (never `injured`). Both under
  // team.training.run through the session (the team manager holds it, and
  // not team.manage); Training's, so tagged with it.
  [/^\/api\/training\/([^/]+)\/plan$/,            "POST", training.plan, "training"],
  [/^\/api\/training\/([^/]+)\/attendance$/,      "POST", training.attendance, "training"],
  // A competition's tiers, and who sits in which. competition.manage at the
  // organiser, which for a shared league is a platform-wide administrator.
  [/^\/api\/competitions\/([^/]+)\/divisions$/,      "POST", competitions.division],
  [/^\/api\/competition-entrants\/([^/]+)\/division$/, "POST", competitions.place],
  // A competition's playing conditions (SCRBRD-114, db/61): dated versions,
  // each figure with its source, published for matches to come; a match's
  // frozen document and its departures before play. Not module-gated, like
  // the fixture: the pad folds every match by them. Every decision is a
  // db/61 definer function's (playing-conditions-api.mjs).
  [/^\/api\/playing-conditions\/catalogue$/,                   "GET",  playing.catalogue],
  [/^\/api\/competitions\/entered$/,                           "GET",  playing.entered],
  [/^\/api\/competitions\/([^/]+)\/playing-conditions$/,        "GET",  playing.list],
  [/^\/api\/competitions\/([^/]+)\/playing-conditions$/,        "POST", playing.draft],
  [/^\/api\/competitions\/([^/]+)\/playing-conditions\/preview$/, "GET", playing.preview],
  [/^\/api\/condition-sets\/([^/]+)$/,                          "POST", playing.amend],
  [/^\/api\/condition-sets\/([^/]+)\/new-version$/,             "POST", playing.newVersion],
  [/^\/api\/condition-sets\/([^/]+)\/values$/,                  "POST", playing.enter],
  [/^\/api\/condition-sets\/([^/]+)\/values\/clear$/,           "POST", playing.clear],
  [/^\/api\/condition-sets\/([^/]+)\/publish$/,                 "POST", playing.publish],
  [/^\/api\/condition-sets\/([^/]+)\/withdraw$/,                "POST", playing.withdraw],
  [/^\/api\/matches\/([^/]+)\/playing-conditions$/,             "GET",  playing.match],
  [/^\/api\/matches\/([^/]+)\/playing-conditions\/override$/,   "POST", playing.override],
  // The fixture planner, phase 2 (SCRBRD-123, db/67): the inputs read for a
  // competition's manager, versioned drafts the server computes, locks, and
  // publishing through the fixture route's own insert. The ground owner's
  // windows and closures, a pitch on its field, and blackout days. Not
  // module-gated, like the fixture itself. planner-api.mjs.
  [/^\/api\/competitions\/([^/]+)\/planner\/inputs$/,           "GET",  planner.inputs],
  [/^\/api\/competitions\/([^/]+)\/plans$/,                     "GET",  planner.list],
  [/^\/api\/competitions\/([^/]+)\/plans$/,                     "POST", planner.create],
  [/^\/api\/competitions\/([^/]+)\/plans\/([^/]+)$/,            "GET",  planner.get],
  [/^\/api\/competitions\/([^/]+)\/plans\/([^/]+)\/locks$/,     "POST", planner.locks],
  [/^\/api\/competitions\/([^/]+)\/plans\/([^/]+)\/publish$/,   "POST", planner.publish],
  [/^\/api\/competitions\/([^/]+)\/blackouts$/,                 "GET",  planner.blackouts],
  [/^\/api\/competitions\/([^/]+)\/blackouts$/,                 "POST", planner.blackoutAdd],
  [/^\/api\/competition-blackouts\/([^/]+)\/remove$/,           "POST", planner.blackoutRemove],
  [/^\/api\/grounds\/([^/]+)\/windows$/,                        "GET",  planner.windows],
  [/^\/api\/grounds\/([^/]+)\/windows$/,                        "POST", planner.windowAdd],
  [/^\/api\/ground-windows\/([^/]+)\/remove$/,                  "POST", planner.windowRemove],
  [/^\/api\/grounds\/([^/]+)\/closures$/,                       "GET",  planner.closures],
  [/^\/api\/grounds\/([^/]+)\/closures$/,                       "POST", planner.closureAdd],
  [/^\/api\/ground-closures\/([^/]+)\/remove$/,                 "POST", planner.closureRemove],
  [/^\/api\/grounds\/([^/]+)\/word$/,                           "POST", planner.wordSay],
  [/^\/api\/matches\/([^/]+)\/ground-word\/wait$/,              "POST", planner.wordWait],
  // The ground staff's log (db/231): what was done, when, and by whom.
  [/^\/api\/ground-work$/,                                    "GET",  planner.workList],
  [/^\/api\/ground-work\/([^/]+)\/undo$/,                    "POST", planner.workUndo],
  [/^\/api\/grounds\/([^/]+)\/work$/,                        "POST", planner.workRecord],
  [/^\/api\/grounds\/([^/]+)\/ground-staff$/,                "GET",  planner.workStaff],
  // The strips of the square, and which one a match is on (db/234).
  [/^\/api\/ground-strips$/,                                  "GET",  planner.strips],
  [/^\/api\/grounds\/([^/]+)\/strips$/,                      "POST", planner.stripPut],
  [/^\/api\/matches\/([^/]+)\/strip$/,                       "POST", planner.stripChoose],
  // The ground staff's own routine, and what stops the work (db/247).
  [/^\/api\/ground-routine$/,                                 "GET",  planner.routine],
  [/^\/api\/grounds\/([^/]+)\/routine$/,                     "POST", planner.routinePut],
  [/^\/api\/grounds\/([^/]+)\/routine-skip$/,                "POST", planner.routineSkip],
  [/^\/api\/grounds\/([^/]+)\/limits$/,                      "POST", planner.limitSay],
  [/^\/api\/ground-limits\/([^/]+)\/end$/,                   "POST", planner.limitEnd],
  // A ground made (PILOT_LOAD.md gap 4): facility.manage at the school, the
  // table's own insert policy. Read back with GET /api/read/grounds.
  [/^\/api\/grounds$/,                                         "POST", planner.groundCreate],
  [/^\/api\/grounds\/([^/]+)\/parent$/,                         "POST", planner.parent],
  [/^\/api\/grounds\/([^/]+)\/name$/,                           "POST", planner.rename],
  [/^\/api\/grounds\/([^/]+)\/retire$/,                         "POST", planner.retire],
  [/^\/api\/grounds\/([^/]+)\/ends$/,                           "POST", planner.ends],
  // Making a league (SCRBRD-123, db/67 §8a–8c): the competition, its
  // entrants invited by the organiser and answered by the school, and its
  // first conditions from a starting point. league-api.mjs.
  [/^\/api\/competitions$/,                                     "POST", league.create],
  [/^\/api\/competitions\/([^/]+)$/,                            "POST", league.amend],
  [/^\/api\/competitions\/([^/]+)\/entrants$/,                  "GET",  league.entrants],
  [/^\/api\/competitions\/([^/]+)\/entrants$/,                  "POST", league.invite],
  [/^\/api\/competitions\/([^/]+)\/schools$/,                   "GET",  league.schools],
  [/^\/api\/competition-invitations$/,                          "GET",  league.invitations],
  [/^\/api\/competition-entrants\/([^/]+)\/accept$/,            "POST", league.accept],
  [/^\/api\/competition-entrants\/([^/]+)\/decline$/,           "POST", league.decline],
  [/^\/api\/competitions\/([^/]+)\/playing-conditions\/start$/, "POST", league.startConditions],
  // ── SCRBRD-114 phase 3a (db/69): match results and the league table ──
  // A result read from the log as its reader may read it; a decision taken
  // off the field (competition.manage at the organiser, a friendly's
  // fixture.update); the table computed on every read; points adjustments
  // and a played match's table figures (competition.conditions.manage). Not
  // module-gated, like the fixture: every decision is a db/69 definer
  // function's (results-api.mjs).
  [/^\/api\/matches\/([^/]+)\/result$/,                        "GET",  results.result],
  [/^\/api\/matches\/([^/]+)\/result-decision$/,               "POST", results.decide],
  [/^\/api\/result-decisions\/([^/]+)\/withdraw$/,             "POST", results.withdrawDecision],
  [/^\/api\/competitions\/([^/]+)\/standings$/,                "GET",  results.standings],
  [/^\/api\/competitions\/([^/]+)\/adjustments$/,              "POST", results.adjust],
  [/^\/api\/points-adjustments\/([^/]+)\/withdraw$/,           "POST", results.withdrawAdjustment],
  [/^\/api\/matches\/([^/]+)\/playing-conditions\/refix-table$/, "POST", results.refixTable],
  // ── OFFICIAL_RESULT S1 (db/114): when a result becomes official ──
  // Every rule is a db/114 definer's: who may confirm (result.confirm at the
  // organiser, or the home school's for a friendly), never a hand on the log,
  // the dispute window, and who reads which words.
  [/^\/api\/matches\/([^/]+)\/official$/,                      "GET",  results.official],
  [/^\/api\/matches\/([^/]+)\/confirm$/,                       "POST", results.confirm],
  // db/182 (Kameel, 2 Dec 2026): the director acknowledges the umpire's confirmation.
  [/^\/api\/matches\/([^/]+)\/acknowledge$/,                   "POST", results.acknowledge],
  // db/130: finishing the match (scoring.finalise at the home side), from the pad.
  [/^\/api\/matches\/([^/]+)\/finalise$/,                      "POST", results.finalise],
  [/^\/api\/matches\/([^/]+)\/dispute$/,                       "POST", results.dispute],
  [/^\/api\/results\/disputes\/([^/]+)\/clear$/,              "POST", results.clearDispute],
  [/^\/api\/results\/confirmations\/([^/]+)\/withdraw$/,      "POST", results.withdrawConfirmation],
  [/^\/api\/results\/to-confirm$/,                              "GET",  results.toConfirm],
  // A list's cards in one read (match-cards.mjs): GET /matches/:id/result's answer for each, and with lines=1 the
  // scorecard's totals and lines from the same fold of the same log the events route serves. Not module-gated, like
  // the result route it stands for.
  [/^\/api\/match-cards$/,                                      "GET",  matchCards.cards],
  // ── SCRBRD-130 R3 (db/74): venue par, at a ground and at a match ──
  [/^\/api\/grounds\/([^/]+)\/venue-par$/,                     "GET",  rain.groundVenuePar],
  [/^\/api\/matches\/([^/]+)\/venue-par$/,                     "GET",  rain.matchVenuePar],
  // ── SCRBRD-130 R2 (db/75): the DLS proposal; the operator's table routes ──
  [/^\/api\/matches\/([^/]+)\/dls$/,                           "GET",  rain.matchDls],
  [/^\/api\/matches\/([^/]+)\/par$/,                           "GET",  rain.matchPar],   // SCRBRD-133 G2
  [/^\/api\/admin\/dls-tables$/,                               "GET",  rain.dlsTables],
  [/^\/api\/admin\/dls-tables$/,                               "POST", rain.dlsLoad],
  [/^\/api\/admin\/dls-tables\/([^/]+)\/publish$/,             "POST", rain.dlsPublish],
  [/^\/api\/admin\/dls-tables\/([^/]+)\/withdraw$/,            "POST", rain.dlsWithdraw],
  // ── end SCRBRD-114 phase 3a ──
  // ── SCRBRD-114 phase 3c (db/72): knockout progression ──
  // Where each knockout side came from, and the organiser clearing a flag a
  // corrected result raised (competition.manage at the organiser).
  [/^\/api\/competitions\/([^/]+)\/progression$/,             "GET",  results.progression],
  [/^\/api\/matches\/([^/]+)\/progression\/clear$/,          "POST", results.clearProgression],
  // SCRBRD-060: a knockout competition's bracket, for whoever can reach it.
  [/^\/api\/competitions\/([^/]+)\/bracket$/,                "GET",  results.bracket],
  // ── end SCRBRD-114 phase 3c ──
  // Importing a paper scorebook (SCRBRD-120, db/63): photos of the book, a
  // card typed and ticked beside them, a second person's confirmation, and
  // then three events per innings in the log. NOT tagged with the module,
  // though it is one (off until granted, D13): every definer function behind
  // these asks feature_enabled() for the fixture's own school, and the two
  // reads ask it too — strictly stronger than this table's per-caller gate,
  // which would refuse a director of sport who is also a parent at another
  // school (the DRS reasoning below). The photos' own two routes and the
  // purge are dispatched below the table, because a photo is not JSON
  // (scorebook-api.mjs scorebookFileRoutes).
  [/^\/api\/matches\/([^/]+)\/scorebook$/,          "POST", scorebook.open],
  [/^\/api\/matches\/([^/]+)\/scorebook$/,          "GET",  scorebook.list],
  [/^\/api\/scorebook\/([0-9a-f-]{36})$/,           "GET",  scorebook.get],
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/save$/,     "POST", scorebook.save],
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/submit$/,   "POST", scorebook.submit],
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/return$/,   "POST", scorebook.return],
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/confirm$/,  "POST", scorebook.confirm],
  // Not gated: a school that switched the module off can still give up an
  // import, and its photos go at once.
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/abandon$/,  "POST", scorebook.abandon],
  // The reader (SCRBRD-120 phase 4, db/66): the page photos to a vision
  // model to pre-fill the card. Its own switch, `scorebook_reader`, is asked
  // in the database per school (a platform grant for the school, D8); not
  // tagged here for the module's reason above.
  [/^\/api\/scorebook\/([0-9a-f-]{36})\/read$/,     "POST", scorebook.read],
  // Skills owns player_skill and its read; the write was untagged. Same
  // finding as /api/training above.
  [/^\/api\/players\/([^/]+)\/assessment$/,     "POST", assess.record, "skills"],
  [/^\/api\/players\/([^/]+)\/access-request$/, "POST", access.ask],
  [/^\/api\/access-requests\/([^/]+)\/decide$/, "POST", access.decide],
  [/^\/api\/players\/([^/]+)\/notes$/,          "POST", notes.write],
  // GA-I26a A1 (db/104). A coaching point is a note carrying its evidence
  // pointer, written by coaching_point_write() under the coach's own two
  // writes; tagged with Skills, whose screen writes it. Withdrawing a score
  // is Skills' too. Withdrawing a note is untagged, as writing one is: a
  // school that switched Skills off can still take back what was written.
  [/^\/api\/players\/([^/]+)\/coaching-points$/, "POST", development.coachingPoint, "skills"],
  [/^\/api\/skills\/([^/]+)\/withdraw$/,       "POST", development.skillWithdraw, "skills"],
  [/^\/api\/notes\/([^/]+)\/withdraw$/,        "POST", development.noteWithdraw],
  [/^\/api\/notes\/([^/]+)\/share$/,           "POST", development.noteShare, "skills"],
  [/^\/api\/note-shares\/([^/]+)\/take-back$/, "POST", development.noteShareTakeBack],
  // GA-I26a A2 (db/105): a target, set and withdrawn only through
  // target_set() and target_withdraw(), under the coach's own write. Skills'.
  [/^\/api\/players\/([^/]+)\/targets$/,        "POST", development.target, "skills"],
  [/^\/api\/targets\/([^/]+)\/withdraw$/,       "POST", development.targetWithdraw, "skills"],
  // A disciplinary matter (SCRBRD-053). No module tag: a school cannot switch
  // off a safeguarding record the way it switches off Analytics, and the
  // module gate can only ever refuse — so tagging this would be a setting
  // that makes an umpire unable to file an incident.
  [/^\/api\/players\/([^/]+)\/discipline$/,     "POST", conduct.file],
  // Scouting: a guardian's own decision about their own child, and nobody
  // else's — no administrative override exists in scouting_consent_set().
  // NOT gated by the scouting module, deliberately, though everything else
  // about scouting is. This route is where a guardian GRANTS AND WITHDRAWS
  // consent for their own child, and a withdrawal that a school could disable
  // by switching off a module is not a withdrawal. Consent is the parent's,
  // not the product's; the module decides whether scouts may look, never
  // whether a family may say no.
  [/^\/api\/players\/([^/]+)\/scouting-consent$/,  "POST", scouting.consent],
  // The guardian link, which had no route at all until now.
  [/^\/api\/players\/([^/]+)\/guardians$/,             "POST", guard.establish],
  [/^\/api\/players\/([^/]+)\/guardians\/verify$/,     "POST", guard.verify],
  [/^\/api\/players\/([^/]+)\/guardians\/revoke$/,     "POST", guard.revoke],
  // One link, by its id, with a kind and a reason (db/109, D13).
  [/^\/api\/players\/([^/]+)\/guardians\/([^/]+)\/revoke$/,  "POST", guardEnd.revoke],
  [/^\/api\/players\/([^/]+)\/guardians\/consent$/,    "POST", guard.consent],
  [/^\/api\/players\/([^/]+)\/guardians\/withdraw$/,   "POST", guard.withdraw],
  [/^\/api\/notes\/([^/]+)$/,                    "PATCH", notes.revise],
  [/^\/api\/discipline\/([^/]+)$/,               "PATCH", conduct.progress],
  [/^\/api\/amendments\/([^/]+)\/decide$/,       "POST", amend.decide],
  [/^\/api\/quarantine\/([^/]+)\/resolve$/,       "POST", quarantine.resolve],
  // GA-I36 N1: every match with a correction open that the reader may see (O7).
  [/^\/api\/corrections$/,                       "GET",  corrections.open],
];

// Scouting: keyed on the scout, not on a match or a child. Registration takes
// no id at all — it always means "me" — so its capture group is simply
// absent; the dispatcher's params.id comes back undefined and the handler
// never looks at it.
/**
 * Safeguarding (db/57, docs/design/SAFEGUARDING_DSO.md). Every route calls
 * one SECURITY DEFINER function under the caller's identity; the function
 * decides who may, and logs every read of the record under the institution
 * that holds it. NEVER module-gated: a school cannot switch off a child's way
 * to tell somebody. Raising takes an Idempotency-Key like any write, so a
 * retry on a bad connection raises once.
 * @type {Route[]}
 */
const SAFEGUARDING_ROUTES = [
  [/^\/api\/safeguarding\/contacts$/,                    "GET",  safeguarding.contacts],
  [/^\/api\/safeguarding\/concerns$/,                    "POST", safeguarding.raise],
  [/^\/api\/schools\/([0-9a-f-]{36})\/safeguarding-phone$/, "POST", safeguarding.setPhone],
  [/^\/api\/safeguarding\/receipts$/,                    "GET",  safeguarding.receipts],
  [/^\/api\/safeguarding\/inbox$/,                       "GET",  safeguarding.inbox],
  [/^\/api\/safeguarding\/concerns\/([^/]+)$/,           "GET",  safeguarding.open],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/family$/,   "GET",  safeguarding.family],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/notes$/,    "POST", safeguarding.note],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/assign$/,   "POST", safeguarding.assign],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/shares$/,   "POST", safeguarding.share],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/close$/,    "POST", safeguarding.close],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/stops$/,    "GET",  safeguarding.stopCard],
  [/^\/api\/safeguarding\/concerns\/([^/]+)\/stops$/,    "POST", safeguarding.stop],
  [/^\/api\/safeguarding\/stops$/,                       "GET",  safeguarding.stops],
  [/^\/api\/safeguarding\/stops\/([^/]+)\/lift$/,        "POST", safeguarding.stopLift],
  [/^\/api\/safeguarding\/parent-links\/([^/]+)$/,         "POST", safeguarding.linkSay],
  [/^\/api\/safeguarding\/shares$/,                      "GET",  safeguarding.shares],
  [/^\/api\/safeguarding\/shares\/([^/]+)$/,             "GET",  safeguarding.shareOpen],
  [/^\/api\/safeguarding\/shares\/([^/]+)\/revoke$/,     "POST", safeguarding.shareRevoke],
  [/^\/api\/safeguarding\/appointments\/([^/]+)\/end$/,  "POST", safeguarding.endAppointment],
];

/**
 * The boarding house (db/233). NOT tagged with the module here: each function
 * asks for it at the school the row is at, which a tag, asking for the reader's
 * own, cannot. Off, every one of them answers as if there were nothing.
 * @type {Route[]}
 */
const BOARDING_ROUTES = [
  [/^\/api\/boarding\/mine$/,                                           "GET", boarding.mine],
  [/^\/api\/boarding\/schools\/([0-9a-f-]{36})$/,                                     "GET", boarding.list],
  [/^\/api\/boarding\/schools\/([0-9a-f-]{36})\/sheet$/,                               "GET", boarding.sheet],
  [/^\/api\/boarding\/schools\/([0-9a-f-]{36})\/upload$/,                              "POST", boarding.upload],
  [/^\/api\/boarding\/houses$/,                                         "POST", boarding.houseAdd],
  [/^\/api\/boarding\/houses\/([0-9a-f-]{36})$/,                                      "POST", boarding.houseSave],
  [/^\/api\/boarding\/houses\/([0-9a-f-]{36})\/close$/,                                "POST", boarding.houseClose],
  [/^\/api\/boarding\/boarders$/,                                       "POST", boarding.add],
  [/^\/api\/boarding\/boarders\/([0-9a-f-]{36})\/end$/,                                "POST", boarding.end],
  [/^\/api\/boarding\/boarders\/([0-9a-f-]{36})\/put-right$/,                          "POST", boarding.putRight],
  [/^\/api\/boarding\/boarders\/([0-9a-f-]{36})\/never$/,                              "POST", boarding.never],
];

// ── SCRBRD-124 phase 1: parent lift clubs (db/70) ─────────────────────
/**
 * Every route calls one SECURITY DEFINER function under the caller's identity
 * (services/api/write/lift-api.mjs); db/70 decides who and logs every read of
 * a name or a number. Tagged `lift_club` where the route makes or reads an
 * arrangement; NOT tagged where it ends one — a family's "no", a cancel, a
 * declaration or the policy withdrawn — because switching the module off must
 * never stop anybody stopping. Ids are UUIDs in the pattern, so the fixed
 * paths (/policy, /declaration) cannot be read as an id.
 * @type {Route[]}
 */
const LIFT_ROUTES = [
  [/^\/api\/lifts\/standing$/,                          "GET",  lifts.standing, "lift_club"],
  [/^\/api\/lifts\/policy$/,                            "GET",  lifts.policy],
  [/^\/api\/lifts\/policy$/,                            "POST", lifts.signPolicy, "lift_club"],
  [/^\/api\/lifts\/policy\/withdraw$/,                  "POST", lifts.withdrawPolicy],
  [/^\/api\/lifts\/declaration$/,                       "POST", lifts.declare, "lift_club"],
  [/^\/api\/lifts\/declaration\/withdraw$/,             "POST", lifts.withdrawDeclaration],
  [/^\/api\/matches\/([0-9a-f-]{36})\/lifts$/,          "GET",  lifts.offers, "lift_club"],
  [/^\/api\/matches\/([0-9a-f-]{36})\/lifts$/,          "POST", lifts.offer, "lift_club"],
  [/^\/api\/matches\/([0-9a-f-]{36})\/lifts\/summary$/, "GET",  lifts.summary, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})$/,                   "POST", lifts.update, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/reaffirm$/,         "POST", lifts.reaffirm, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/close$/,            "POST", lifts.close, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/cancel$/,           "POST", lifts.cancel],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/passengers$/,       "GET",  lifts.passengers, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/contacts$/,         "GET",  lifts.contacts, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/seats$/,            "POST", lifts.request, "lift_club"],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/accept$/,           "POST", lifts.accept, "lift_club"],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/decline$/,     "POST", lifts.decline, "lift_club"],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/withdraw$/,    "POST", lifts.withdraw],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/reconfirm$/,   "POST", lifts.reconfirm, "lift_club"],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/guardian-yes$/,"POST", lifts.guardianYes, "lift_club"],
  // Phase 2, the day (db/76): never module-gated — a lift on the road is
  // seen through, and the platform's watch belongs to no school.
  [/^\/api\/lifts\/([0-9a-f-]{36})\/mark$/,             "POST", lifts.mark],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/mark$/,        "POST", lifts.seatMark],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/receive$/,     "POST", lifts.receive],
  [/^\/api\/lift-seats\/([0-9a-f-]{36})\/resolve$/,     "POST", lifts.resolve],
  [/^\/api\/matches\/([0-9a-f-]{36})\/lifts\/day$/,     "GET",  lifts.day],
  [/^\/api\/matches\/([0-9a-f-]{36})\/lifts\/expected$/, "GET", lifts.expected],
  [/^\/api\/lifts\/exceptions$/,                      "GET",  lifts.exceptions],
  [/^\/api\/lifts\/mine$/,                            "GET",  lifts.mine],
  // GA-I20 A1 (N3): her own open lifts' requests, counted; no name. Gated:
  // it reads an arrangement, and a module switched off is no row, not a fault.
  [/^\/api\/lifts\/requests-mine$/,                   "GET",  lifts.requestsMine, "lift_club"],
  [/^\/api\/lifts\/watch$/,                           "POST", lifts.watch],
  [/^\/api\/lifts\/purge$/,                           "GET",  lifts.purgeDue],
  [/^\/api\/lifts\/([0-9a-f-]{36})\/purge$/,            "POST", lifts.purge],
  [/^\/api\/lift-declarations\/([0-9a-f-]{36})\/purge$/, "POST", lifts.purgeDeclaration],
];

/**
 * Pilot Match phase 2 (write/pilot-api.mjs, db/151). The id is the match's
 * uuid; anything else is not one of these routes.
 * @type {Route[]}
 */
const PILOT_ROUTES = [
  [/^\/api\/pilot\/status$/,                                  "GET",  pilotMatch.status],
  [/^\/api\/pilot\/mine$/,                                    "GET",  pilotMatch.mine],
  [/^\/api\/pilot\/matches$/,                                 "POST", pilotMatch.create],
  [/^\/api\/pilot\/delete-all$/,                              "POST", pilotMatch.removeAll],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})$/,                      "GET",  pilotMatch.header],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/names$/,               "GET",  pilotMatch.names],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/names$/,               "POST", pilotMatch.putNames],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/session\/claim$/,      "POST", pilotMatch.claim],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/session\/heartbeat$/,  "POST", pilotMatch.heartbeat],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/events$/,              "POST", pilotMatch.append],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/events$/,              "GET",  pilotMatch.list],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/finish$/,              "POST", pilotMatch.finish],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/abandon$/,             "POST", pilotMatch.abandon],
  [/^\/api\/pilot\/([0-9a-fA-F-]{36})\/delete$/,              "POST", pilotMatch.remove],
];
// ── end SCRBRD-124 ──

/**
 * The follow list (EXPERIENCE_PASS Q8, slice 3b; db/160). Signed in; the
 * caller's own list only. `today` before the id route, which takes a uuid.
 * @type {Route[]}
 */
const FOLLOW_ROUTES = [
  [/^\/api\/follows$/,                       "GET",    follows.list],
  [/^\/api\/follows$/,                       "POST",   follows.follow],
  [/^\/api\/follows\/today$/,                "GET",    follows.today],
  [/^\/api\/follows\/([0-9a-fA-F-]{36})$/,   "DELETE", follows.unfollow],
];

/**
 * The second sign-in step's keys (db/212): one route for each function the
 * application may call. Signed in; a pad's credential reaches none.
 * @type {Route[]}
 */
const SECOND_STEP_ROUTES = [
  [/^\/api\/second-step\/challenge$/,       "POST", step.challenge],
  [/^\/api\/second-step\/key$/,             "GET",  step.key],
  [/^\/api\/second-step\/set-up$/,          "POST", step.setUp],
  [/^\/api\/second-step\/pass$/,            "POST", step.pass],
  [/^\/api\/second-step\/digits$/,          "POST", step.digits],
  [/^\/api\/second-step\/lock$/,            "POST", step.lock],
  [/^\/api\/second-step\/waiting$/,         "GET",  step.waiting],
  [/^\/api\/second-step\/confirm$/,         "POST", step.confirm],
  [/^\/api\/second-step\/refuse$/,          "POST", step.refuse],
  [/^\/api\/second-step\/owner-confirm$/,   "POST", step.ownerConfirm],
  [/^\/api\/second-step\/codes$/,           "POST", step.codes],
  [/^\/api\/second-step\/code$/,            "POST", step.code],
  [/^\/api\/second-step\/lost$/,            "POST", step.lost],
  [/^\/api\/second-step\/lost-for$/,        "POST", step.lostFor],
  [/^\/api\/second-step\/turn-on$/,         "POST", step.turnOn],
];

/** @type {Route[]} */
const SCOUT_ROUTES = [
  [/^\/api\/scouts\/accreditation$/,                      "POST", scouting.registerAccreditation, "scouting"],
  [/^\/api\/scouts\/([^/]+)\/accreditation\/decide$/,   "POST", scouting.decideAccreditation, "scouting"],
  // Commercial. Neither takes an id: a sponsor is created under a school named
  // in the body, and a placement under a sponsor named in the body, so both
  // capture groups are absent exactly as registration's is above.
  // Bulk import. NOT module-gated: getting four hundred boys into the system
  // is how a school starts, and a school cannot switch off the thing it needs
  // before it has any data to switch anything off with.
  [/^\/api\/import\/([^/]+)$/,                             "POST", bulk.run],
  // The fleet. NOT module-gated: stored while Logistics is off (13 Nov 2026).
  [/^\/api\/vehicles$/,                                    "POST", trips.vehicle],
  // A person's own phone. No id: it always means "me", so the capture group
  // is absent exactly as scout registration's is. NOT module-gated — a
  // notice about a child in hospital is not a module somebody may switch off.
  [/^\/api\/devices$/,                                     "POST", devices.register],
  [/^\/api\/devices\/retire$/,                             "POST", devices.retire],
  // Publishing a notice by hand: closed (D9, S2), 410. A person's words are
  // a post (POST /api/news), and the post's trigger writes its notice (db/91).
  [/^\/api\/notifications$/,                               "POST", notices.publish],
  // Every notice in the reader's list, marked read: his own receipts only.
  [/^\/api\/notifications\/read-all$/,                      "POST", receipts.readAll],
  // Push off or on again for one kind, or one kind about one child: his own
  // row only, a child only his family's (db/120). Push only — Notices and the
  // badge show the same either way. NOT module-gated, like the devices.
  [/^\/api\/notifications\/prefs$/,                        "POST", prefs.set],
  // Email about notices, on or off: his own (db/214).
  [/^\/api\/notifications\/email$/,                        "GET",  email.read],
  [/^\/api\/notifications\/email$/,                        "POST", email.set],
  [/^\/api\/notifications\/email\/link$/,                  "POST", email.link],
  // The fixture itself. NOT module-gated: arranging a match is the product,
  // not a module somebody may switch off — and the sport it is in is gated in
  // the database, which catches a seed and an import too.
  [/^\/api\/fixtures$/,                                    "POST", fixtures.create],
  // Signing a sponsor is stored while Sponsors is off (13 Nov 2026): a brand
  // on the school's books, shown to nobody. PLACING one stays gated: a
  // placement puts the brand on a scoreboard, an overlay or a fixture list,
  // which is an outward act, not storing.
  [/^\/api\/sponsors$/,                                    "POST", sponsors.create],
  [/^\/api\/sponsorships$/,                                "POST", sponsors.place,  "sponsors"],
  // Ending one early (db/269) is NOT module-gated, though placing one is: taking
  // a brand down must work on the day the module is off as on any other, or a
  // school that switched Sponsors off would find it back when it is switched on.
  [/^\/api\/sponsorships\/([^/]+)\/end$/,                  "POST", sponsors.end],
];

/**
 * Is this module on for the caller?
 *
 * Asked under the caller's own identity, through the same SECURITY DEFINER
 * function the read path uses, so the write gate and the read gate can never
 * disagree about a module. An unauthenticated caller gets false — but that is
 * not what refuses them: the handler's own authorization does, immediately
 * afterwards and for the right reason. This only ever narrows.
 * @param {string | undefined} bearer @param {string} key
 */
async function moduleOn(bearer, key) {
  try {
    return await runAsPrincipal(pool, SECRET, bearer, async (client) => {
      const { rows } = await client.query(`select my_feature_enabled($1) as on`, [key]);
      return rows[0]?.on === true;
    });
  } catch {
    // A principal that cannot be established is not a switched-off module.
    // Returning false here would answer "module_disabled" to somebody whose
    // real problem is an expired token, and send them to a school
    // administrator to fix a sign-in.
    return true;
  }
}

/*
 * THE CLIENT, FROM THE SAME PROCESS — optional, and off unless SERVE_CLIENT
 * names a directory.
 *
 * One origin is the simplest correct deployment: no CORS, no second host, no
 * build-time API address to get wrong. Firebase Hosting achieves the same
 * thing with a rewrite (firebase.json); this is the version for a single
 * container, and the two are alternatives rather than layers.
 *
 * /api is matched BEFORE any of this, so no file can ever shadow a route.
 */
const CLIENT_DIR = process.env.SERVE_CLIENT
  ? resolve(process.env.SERVE_CLIENT)
  : null;
/** @type {Record<string, string>} */
const MEDIA = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".ico": "image/x-icon", ".webp": "image/webp", ".mp3": "audio/mpeg", ".woff2": "font/woff2", ".map": "application/json",
  ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
};

/** The paths the public home page answers (firebase.json rewrites the same two). */
const HOME_PATHS = new Set(["/", "/privacy", "/privacy/"]);

/**
 * Serve one file out of CLIENT_DIR, or the app's index for a route the client
 * owns. Returns true when it answered.
 *
 * The traversal check is the load-bearing line. A request for
 * `/../../etc/passwd` resolves OUTSIDE the directory, and a static server that
 * only string-matches the prefix will happily read it — so the resolved path
 * is compared against the directory plus a separator, which "/srv/dist-evil"
 * cannot satisfy for "/srv/dist". Anything outside is a 404, not a 403: a
 * different answer for a file that exists is itself a disclosure.
 * @param {IncomingMessage} req @param {ServerResponse} res @param {string} path
 */
async function serveClient(req, res, path) {
  if (!CLIENT_DIR || (req.method !== "GET" && req.method !== "HEAD")) return false;
  const wanted = resolve(join(CLIENT_DIR, decodeURIComponent(path)));
  const inside = wanted === CLIENT_DIR || wanted.startsWith(CLIENT_DIR + sep);
  let file = inside ? wanted : null;
  // The public home page (SCRBRD-142 §6.2): / and /privacy are home.html, the
  // signed-out page with no app in it; the app is at /app (and every other
  // client route), as before. A build without home.html falls through to the
  // app's index rather than to nothing, so / is never a blank page.
  if (HOME_PATHS.has(path) && (await stat(join(CLIENT_DIR, "home.html")).catch(() => null))) {
    file = join(CLIENT_DIR, "home.html");
  } else if (file) {
    const found = await stat(file).then((st) => (st.isDirectory() ? null : st)).catch(() => null);
    // A path the client routes rather than a file on disk: the app's own
    // index answers it and React reads the address. Never for /api, which
    // returned above, so a mistyped route cannot arrive here as HTML.
    if (!found) file = join(CLIENT_DIR, "index.html");
  } else {
    file = join(CLIENT_DIR, "index.html");
  }
  const body = await readFile(file).catch(() => null);
  if (!body) return false;
  const type = MEDIA[extname(file).toLowerCase()] ?? "application/octet-stream";
  // The index must never be cached: it names the hashed asset files, and a
  // stale one points a returning browser at bundles that no longer exist.
  const cache = file.endsWith(".html")
    ? "no-cache"
    : (path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  // The demo (/app/demo) is handed over by a person, not found by a search.
  const robots = /^\/app\/demo(\/|$)/.test(path) ? { "x-robots-tag": "noindex, nofollow" } : {};
  res.writeHead(200, { "content-type": type, "cache-control": cache, ...robots });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}

/**
 * The seven handlers a pad resume credential reaches (pad-resume.mjs
 * PAD_ROUTES names them). Each runs as who(req): the principal built here.
 * @type {Record<string, IdHandler>}
 */
const PAD_HANDLERS = {
  heartbeat: session.heartbeat, claim: session.claim,
  append: events.append, list: events.list, toss: toss.read, tossRecord: toss.record,
  release: session.release,
};

/**
 * A request signed with a resume credential, answered here and nowhere else.
 *
 * FIRST the route: a credential is good for seven, on its own match, and any
 * other path — every read, every write, /api/session, /api/health, a static
 * file — is 403 pad_scope before its body is read or a credential looked up.
 * Then the address's limit (padLimit: a 503 the pad retries by itself).
 * Then the proof (padPrincipal: the credential, the signature, this request,
 * now, its match, once). Then the handler, with the Authorization header
 * taken away, so a handler that reached for it instead of who(req) would
 * find no identity at all rather than a credential it does not understand.
 * No module gate (none of the seven has one) and no Idempotency-Key receipts
 * (the events carry their own keys; the heartbeat and claim are not retried
 * blind).
 * @param {IncomingMessage} req @param {ServerResponse} res
 */
async function servePad(req, res) {
  const target = /** @type {string} */ (req.url);
  const url = new URL(target, `http://${req.headers.host}`);
  const route = padRoute(req.method, url.pathname);
  if (!route) return json(res, 403, { error: "pad_scope" });
  try {
    padLimited(req);
    const raw = req.method === "POST" ? await readRaw(req) : Buffer.alloc(0);
    const principal = await padPrincipal({
      pool, secret: SECRET, authorization: String(req.headers.authorization), method: String(req.method),
      target, rawBody: raw, matchId: route.matchId });
    const out = shim(res);
    await PAD_HANDLERS[route.name]({
      params: { id: route.matchId }, query: Object.fromEntries(url.searchParams), body: parseJson(raw),
      headers: { ...req.headers, authorization: undefined }, principal }, out);
    out.flush();
  } catch (/** @type {any} */ err) {
    const r = padRefusal(err);
    if (r.status >= 500 && r.body.error !== "rate_limited") console.error(`${req.method} ${url.pathname} (pad) →`, safeErr(err));
    json(res, r.status, r.body);
  }
}

/**
 * The write routes that keep their own once-only rule and stand outside the
 * Idempotency-Key unit (see the dispatcher): ball events, keyed per event in
 * the batch — a fixture's, and a Pilot Match's. (The push fan-out was the
 * other; its route is closed since S2.)
 * @type {Set<unknown>}
 */
// The preview of a correction (db/190) writes nothing that outlives it, so a
// keyed copy keeps no receipt of its answer (which names guardians).
const OWN_DEDUP = new Set([events.append, pilotMatch.append, dobCapture.preview]);
// The second step's: an answer that shows digits or codes is never kept as a receipt,
// and a wrong try is committed and counted, each time it is sent.
for (const h of Object.values(step)) OWN_DEDUP.add(h);
// A PIN is in what is sent, and a receipt keeps a plain hash of that; a code is good for ten minutes and kept nowhere (db/264).
for (const h of [boysPhone.code, boysPhone.yes, boysPhone.pin, boysPhone.mine, boysPhone.officeCode, boysPhone.googleAdd]) OWN_DEDUP.add(h);

/**
 * THE OWNER'S KEY OFF THE READ PATH (PLATFORM_CONTROLS slice 6a, db/167).
 * The GET routes outside /api/read/ whose answer is about children or their
 * fixtures: after one answers the key, a platform administrator or a support
 * session, the answer is on each school's record before it leaves
 * (read/platform-reads.mjs). For anybody else log_platform_read() writes
 * nothing. Every GET route in the tables above is in this map or in
 * NOT_PLATFORM_LOGGED below, and platform-reads.test.mjs fails on one that
 * is in neither, so a new route is decided, not forgotten.
 * @type {Map<unknown, import("./read/platform-reads.mjs").PlatformRead>}
 */
const PLATFORM_LOGGED = new Map(/** @type {[unknown, import("./read/platform-reads.mjs").PlatformRead][]} */ ([
  [events.list,               { resource: "match_events",        subject: "match" }],
  [quarantine.list,           { resource: "match_quarantine",    subject: "match" }],
  [secondAccount.read,        { resource: "match_second_account", subject: "match" }],
  // SECOND_SCORER (db/183): both elevens (names), and the two books compared.
  [checkBook.sides,           { resource: "match_check_book_sides", subject: "match" }],
  [checkBook.overs,           { resource: "match_check_book_overs", subject: "match" }],
  [corrections.forMatch,      { resource: "match_corrections",   subject: "match" }],
  [corrections.open,          { resource: "corrections" }],
  [publication.read,          { resource: "match_publication",   subject: "match" }],
  [sheet.read,                { resource: "fixture_sheet",       subject: "match", squad: true }],
  // Not squad (review S3): its answer names only the boys it may show, as
  // the keys of its labels, and those are the ids logged; a masked boy is not.
  [groundNames.read,          { resource: "ground_names",        subject: "match" }],
  [publicName.read,           { resource: "public_name" }],
  [potm.state,                { resource: "player_of_match",     subject: "match" }],
  [nomination.state,          { resource: "potm_nomination",     subject: "match" }],
  [nomination.toDecide,       { resource: "potm_to_decide" }],
  [recognition.toReview,      { resource: "potm_to_review" }],
  [colours.list,              { resource: "colours_nominations" }],
  // Migration A: the office's list of pupils who said "I am a pupil here" (under-18 accounts).
  [pupilClaims.list,          { resource: "pupil_claims" }],
  // Migration C (db/174): the office's family list, which names children by their roster name.
  [familyList.list,           { resource: "family_register" }],
  [familyList.redactDue,      { resource: "family_register_due" }],
  // Migration B (db/169): a boy's own sign-in, yes or no and who gave it, read by
  // his family and the office (neither door answers the key; logged all the same).
  [ownSignin.state,           { resource: "pupil_own_signin" }],
  [boysPhone.office,          { resource: "pupil_phone_office" }],
  // db/261: how a boy bats and bowls and who set it, to himself, his family and his side's staff.
  [ownHand.read,              { resource: "player_hand" }],
  [signIn.accountSignIns,     { resource: "account_sign_ins",    subject: "account" }],
  [signIn.preview,            { resource: "account_preview",     subject: "account" }],
  [signIn.namePreview,        { resource: "account_name",        subject: "account" }],
  [signIn.emailPreview,       { resource: "account_address",     subject: "account" }],
  [results.result,            { resource: "match_result",        subject: "match" }],
  [results.official,          { resource: "match_official",      subject: "match" }],
  // db/222: the school's own umpires, with a phone and an email.
  [matchOfficials.sheet,      { resource: "match_officials_sheet", subject: "match" }],
  // db/239: the names on both sheets to its first-aider (the function keeps the log's own row too), and who he is.
  [firstAid.mine,             { resource: "first_aid_mine" }],
  [firstAid.sheet,            { resource: "first_aid_sheet",     subject: "match" }],
  [firstAid.school,           { resource: "first_aiders",        subject: "match" }],
  [firstAid.here,             { resource: "first_aider_here",    subject: "match" }],
  // db/254: which pupils could be first-aider, a parent's own child, the names on the sheet to the adult off the field, and the staff who could be.
  [firstAid.pupils,           { resource: "first_aider_pupils",  subject: "match" }],
  [firstAid.adultChoices,     { resource: "match_adult_choices", subject: "match" }],
  [firstAid.page,             { resource: "first_aid_page",      subject: "school" }],
  [results.toConfirm,         { resource: "results_to_confirm" }],
  // The cards' results and scorecard lines: a row per card that carries anything, its match the subject, so each
  // lands under the fixture's schools as /matches/:id/result's does (review B1), every boy on a line by id.
  [matchCards.cards,          { resource: "match_cards", each: "cards" }],
  [scorebook.list,            { resource: "scorebook_imports",   subject: "match" }],
  [scorebook.get,             { resource: "scorebook_import" }],
  [pilotMatch.header,         { resource: "pilot_match",         subject: "match" }],
  [pilotMatch.names,          { resource: "pilot_names",         subject: "match" }],
  [pilotMatch.list,           { resource: "pilot_events",        subject: "match" }],
]));
/**
 * The GET routes that are not: no child in the answer (a school's settings,
 * a competition's, the toss, the weather of a ground), a read that writes its
 * own row (rewards, the lifts), or one the key cannot open (safeguarding).
 * @type {Set<unknown>}
 */
const NOT_PLATFORM_LOGGED = new Set([
  // The ground staff's log and the staff to enter it for (db/231): grounds, work and staff names; no child.
  planner.workList, planner.workStaff,
  // The strips of a square and what was bowled on them (db/234): balls, dates and staff names; no child.
  planner.strips,
  // The ground staff's routine and what stops the work (db/247): tasks, days and staff names; no child.
  planner.routine,
  // How many numbers are still kept plain (db/238), to the owner alone: a count, and no child.
  identityNumbers.onFile,
  // The schools added whose office has not signed in yet (db/241), to the owner alone: schools and one adult each; no child.
  requests.schoolStarts,
  // A school's sides (db/242): codes, a count of boys and coaches' names; no child.
  schoolSides.list,
  // The school office's numbers to check, and two of its records side by side (db/232): the office's question
  // (player_born_office()), which a platform-wide key does not pass, as "Coming of age" below.
  identityNumbers.school, identityNumbers.beside,
  // The school office's joins, and two records side by side before one (db/236): the same question.
  playerJoins.list, playerJoins.beside,
  // Whether a coach may call his friendly off today, and whom to ring: a fixture and staff names; no child (db/225).
  fixtures.onTheDay,
  // The owner's switch for staying signed in (db/220): on or off, and a count of phones; no child.
  signIn.stayState,
  // The caller's own claim state: his own account, not a child he reads.
  pupilClaims.state, pupilClaims.asked, pupilClaims.seconds,
  // Her own child's phones and where his sign-in stands (db/264): a parent's link and no key of the platform's answers it.
  boysPhone.state,
  // The Google account a boy added to his own sign-in: himself about himself (db/267).
  boysPhone.googleState,
  // The check book's state (db/183): may I, is one open; no child.
  checkBook.state,
  // Am I this match's captain of the day (db/194): the caller about himself,
  // through his own verified self link (never a support hour); no other child.
  sheet.captaincy,
  // The "Scorers" line (db/195): which side scores, one book or two; no child, no name.
  checkBook.scorers,
  toss.read, listing.read, publicName.namesOff, rewards.figures, requests.schools,
  // The platform's public switches (db/179): schools' names and the platform's own rows.
  platformPublic.read, platformPublic.holds,
  // The control log (§6): the platform's own acts, a school's name, a role; never a child.
  controlLog.list,
  staffRegister.list, staffRegister.redactDue,
  playing.catalogue, playing.entered, playing.list, playing.preview, playing.match,
  planner.inputs, planner.list, planner.get, planner.blackouts, planner.windows, planner.closures,
  league.entrants, league.schools, league.invitations,
  results.standings, results.progression, results.bracket,
  rain.groundVenuePar, rain.matchVenuePar, rain.matchDls, rain.matchPar, rain.dlsTables,
  safeguarding.contacts, safeguarding.receipts, safeguarding.inbox, safeguarding.open, safeguarding.family,
  safeguarding.shares, safeguarding.shareOpen, safeguarding.stopCard, safeguarding.stops,
  lifts.standing, lifts.policy, lifts.offers, lifts.summary, lifts.passengers, lifts.contacts,
  lifts.day, lifts.expected, lifts.exceptions, lifts.mine, lifts.requestsMine, lifts.purgeDue,
  pilotMatch.status, pilotMatch.mine, follows.list, follows.today,
  // A boy's date-of-birth changes (db/172): the office of his school only,
  // never under a platform-wide key (player_born_office()), so nothing to log.
  dobCapture.changes,
  // "Coming of age" (db/173): the same office, the same refusal of the key.
  dobCapture.comingOfAge,
  // The links a correction dated (db/176): the same office, the same refusal.
  dobCapture.linksToReview,
  // "After a correction" (db/188): the same office, the same refusal.
  dobCapture.followups,
  // The day of his corrected date (db/190): answered to his own family and to
  // him alone; a platform-wide key is answered nothing.
  dobCapture.corrected,
  // The boys a corrected date took off a sheet (db/190): never to a
  // platform-wide key or a support session (Kameel, 9 Dec 2026).
  dobCapture.takenOff,
  // "Contact the parent" (PARENT_UNANSWERED §(c)): writes its own row on every
  // opening, through log_restricted_read(), which stamps a platform-wide or
  // support reader itself (db/20, db/22), as lifts.contacts does.
  contactParent.open,
  // The leaving sheet's preview (db/180): the office of his school only, never
  // under a platform-wide key or a support session (player_departure_office()).
  roster.preview,
  // Team invite links (db/196): the side's holders at the school only, never a
  // platform-wide key or a support hour (team_invite_may_for()); the join read
  // names a school and a side, never a child.
  invites.list, invites.requests, invites.pupils, invites.open, invites.join,
  // The boys of his own side whose parent has set up a phone (db/265): to their coach, by the side he holds now.
  pupilClaims.coachPhones,
  // Parent links (db/216): the school's own office, principal and DSO, a platform
  // key only inside a support session there (pupil_claim_office()). The week's
  // page writes its own row; the note is a mark and a date, and names nobody's parent.
  parentLinks.note, parentLinks.links,
  // The parents who wait for a second person (db/252): the school's own safeguarding officer or principal, by name.
  parentLinks.second,
  // db/266: her own askings; and the cards and the letters, which the school's own staff alone read (parent_home_may(), team_invite_office_for()).
  parentHome.mine, parentHome.cards, parentHome.letters,
  // The second step (db/212): the caller's own key, and the staff whose keys she may confirm; no child.
  step.key, step.waiting,
  // The boarding house (db/233): the school's own office, never a platform-wide key or
  // a support session (boarding_office()), its reads logged there; and a family's own boys.
  boarding.list, boarding.sheet, boarding.mine,
  // The caller's own email switch and address (db/214); no child.
  email.read,
]);
// Decided, not forgotten: a GET route in neither stops the server at boot,
// so the first walk that starts it says which. Neither set may hold
// undefined: a handler renamed in its module would otherwise match nothing,
// silently, in either.
for (const h of [...PLATFORM_LOGGED.keys(), ...NOT_PLATFORM_LOGGED])
  if (typeof h !== "function") throw new Error("server.mjs: PLATFORM_LOGGED or NOT_PLATFORM_LOGGED holds a handler that is not a function (PLATFORM_CONTROLS slice 6a)");
for (const [pattern, method, handler] of [...MATCH_ROUTES, ...PLAYER_ROUTES, ...SCOUT_ROUTES, ...SAFEGUARDING_ROUTES, ...BOARDING_ROUTES, ...LIFT_ROUTES, ...PILOT_ROUTES, ...FOLLOW_ROUTES, ...SECOND_STEP_ROUTES]) {
  if (method === "GET" && !PLATFORM_LOGGED.has(handler) && !NOT_PLATFORM_LOGGED.has(handler))
    throw new Error(`server.mjs: GET ${pattern.source} is in neither PLATFORM_LOGGED nor NOT_PLATFORM_LOGGED (PLATFORM_CONTROLS slice 6a)`);
}

// Each request with its own note of the second sign-in step, and its headers.
const server = createServer((req, res) => withStepHeaders(req, res, () => answer(req, res)));

/** @param {IncomingMessage} req @param {ServerResponse} res @returns {Promise<unknown>} */
async function answer(req, res) {
  // The browser protections, on every answer, before anything writes one
  // (security-headers.mjs). A route's own value for one of them wins.
  setSecurityHeaders(res);
  if (req.method === "OPTIONS") return json(res, 204, {});

  // The signed-out pages, before anything reads a credential: they run as
  // nobody whatever the request carries (public/public-api.mjs).
  if (await publicSite.handle(req, res)) return;

  // An email's stop link, and Postmark's word on an address: signed out, both
  // (notify/email-api.mjs).
  if (await email.handle(req, res, /** @type {string} */ (req.url).split("?")[0])) return;

  // A resume credential goes no further than servePad(): see there.
  if (isPadAuthorization(req.headers.authorization)) return servePad(req, res);

  // An http.Server request always carries its url; the type allows undefined
  // only for an IncomingMessage read on the client side of a connection.
  const url = new URL(/** @type {string} */ (req.url), `http://${req.headers.host}`);
  const path = url.pathname;

  // Is there a server? The phone asks when a read ran out of time (lib/api.js serverAnswers()), and nothing that waits
  // for the database may keep that answer: a busy one is a slow page, not no signal.
  if (req.method === "GET" && url.pathname + url.search === "/api/health?up=1") return json(res, 200, { ok: true });

  // What the content policy would have refused, as a browser reports it: signed out, 204 always, no database.
  if (req.method === "POST" && path === "/api/policy-report") return policyReport(req, res);

  if (req.method === "GET" && path === "/api/health") {
    let db = "unreachable";
    try { await pool.query("select 1"); db = "ok"; } catch { /* reported as unreachable */ }
    // Whether ball_event_live reads the fast way (db/152): false is correct
    // but slow, every career and live-score read paying the whole log, until
    // the owner runs ball_log_repin() (DEPLOYING.md). null when not asked.
    /** @type {boolean | null} */
    let ballLogPinned = null;
    if (db === "ok") {
      try { ballLogPinned = (await pool.query("select ball_log_pinned() as pinned")).rows[0]?.pinned === true; }
      catch { /* reported as null */ }
    }
    // Is staying signed in on (db/220)? The sign-in page offers it only where it is.
    // Asked of no session: "is this one a real sign-in?" is yes only while it is off.
    let stayOn = false;
    if (db === "ok") {
      try { stayOn = (await pool.query("select stay_real_sign_in(null) as off")).rows[0]?.off === false; }
      catch { /* a database without db/220: off */ }
    }
    return json(res, 200, {
      ok: db === "ok",
      db,
      stay: stayOn ? "on" : "off",
      // The newest connection to the database, read from its own socket:
      // "encrypted, certificate checked"; "encrypted, certificate NOT checked"
      // while DB_CERTIFICATE_CHECK=off; "not encrypted" on this machine only.
      db_connection: dbLine,
      ball_log_pinned: ballLogPinned,
      ai: aiConfigured() ? "configured" : "no_credentials",
      auth: DEV && process.env.ALLOW_DEV_LOGIN === "1" ? "dev_login_enabled" : "token_only",
      read: liveResources(),
      write: "mounted",
      handover: "mounted",
      public: PUBLIC_ON ? (publicSite.listening() ? "on" : "on_without_notifications") : "off",
      // The platform's in-app switch (db/179), as the public router reads it:
      // "on"; "off" with the variable off or the switch off; "unreadable" when
      // the database cannot answer it (K6: nothing is served either way).
      public_switch: await publicSite.switchState(),
      // Pushes to phones (db/202): off | on | on_without_key. Never the key.
      push: PUSH,
      // Notices by email (db/214): off | on | incomplete (a key without its other settings: nothing is sent). Never the key.
      email: emailOut.state,
      // Where scorebook photos go (SCRBRD-120): supabase | local | unconfigured.
      pages: pageStore.kind,
      // The scorebook reader's provider (SCRBRD-120 phase 4): anthropic, a
      // recorded replay (development only), or none. Whether a school may use
      // it is its grant, in the database.
      reader: readerConfig().mode,
      // The weather hint (Practice Match): configured | unconfigured. Never the key.
      weather: weather.configured() ? "configured" : "unconfigured",
      // The second sign-in step's address (SECOND_STEP_RP_ID, SECOND_STEP_ORIGINS):
      // configured | not_configured | malformed. Unless configured, nobody sets up or passes with a phone.
      second_step: stepKeys.configured(),
      // The commit this process was built from (RENDER_GIT_COMMIT, else
      // GIT_COMMIT), or null: how a running revision is tied to a reviewed
      // commit (DEPLOYING.md, "The deployed revision"). A commit id only.
      revision: revisionFromEnv(process.env),
    });
  }

  try {
    if (req.method === "GET" && path === "/api/session")
      return json(res, 200, await sessionProfile(pool, SECRET, req.headers.authorization));

    // The weather hint: any enrolled person, 30 a minute each; no-store,
    // because it is Google's and briefly true (weather/weather-api.mjs).
    if (req.method === "GET" && path === "/api/weather/hint") {
      const r = await weather.hint({ query: Object.fromEntries(url.searchParams), authorization: req.headers.authorization });
      res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...(r.headers ?? {}) });
      res.end(JSON.stringify(r.body));
      return;
    }

    // A file, from the same read. Every guarantee — row-level security, the
    // masking views, the module gate, the access_log entry — comes from
    // readResource() inside exportResource(); this only sets the headers.
    // The template a school fills in, given rather than documented: a school
    // told to send "full_name, team_code, born" will send "Name, Team, DOB".
    {
      const m = req.method === "GET" && /^\/api\/import\/([^/]+)\/template$/.exec(path);
      // The RAW response, not the JSON shim: these two write their own
      // content-type and content-disposition and end with bytes. Handed the
      // shim they would throw on writeHead, which is how this was found.
      if (m) return bulk.template({ params: { id: m[1] } }, rawRes(res));
    }

    // A scorebook page's photo (SCRBRD-120): up, as its own bytes (never
    // JSON, and larger than any JSON body), and down, proxied — no URL to a
    // photo ever leaves this process; and off the import (DELETE), because
    // the store's object goes with the row. The module is the definer functions'
    // to ask, per school, as for the import's other routes; they decide who.
    // The purge is the platform's (scorebook_import_purge_due() names nothing
    // due to anybody else): photos go on the clock, switch or none.
    {
      const up = req.method === "POST" && /^\/api\/scorebook\/([0-9a-f-]{36})\/pages$/.exec(path);
      const down = req.method === "GET" && /^\/api\/scorebook\/([0-9a-f-]{36})\/pages\/([1-9]\d?)$/.exec(path);
      const gone = req.method === "DELETE" && /^\/api\/scorebook\/([0-9a-f-]{36})\/pages\/([1-9]\d?)$/.exec(path);
      if (up) {
        // No token, no 8 MB read: refuse before the body is taken.
        if (!req.headers.authorization) return rawRes(res).status(401).json({ error: "missing_token" });
        const bytes = await readRaw(req, PAGE_MAX_BYTES + 1);
        return scorebookFiles.upload({ id: up[1], bytes, authorization: req.headers.authorization }, rawRes(res));
      }
      if (down) return scorebookFiles.read({ id: down[1], pageNo: Number(down[2]), authorization: req.headers.authorization }, rawRes(res));
      if (gone) return scorebookFiles.remove({ id: gone[1], pageNo: Number(gone[2]), authorization: req.headers.authorization }, rawRes(res));
      if (req.method === "POST" && path === "/api/scorebook/purge") {
        return scorebookFiles.purge({ authorization: req.headers.authorization }, rawRes(res));
      }
    }

    if (req.method === "GET" && path.startsWith("/api/export/")) {
      return exporter({
        params: { resource: decodeURIComponent(path.slice("/api/export/".length)) },
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
      }, rawRes(res));
    }

    if (req.method === "GET" && path.startsWith("/api/read/")) {
      const shimmed = shim(res);
      const resource = decodeURIComponent(path.slice("/api/read/".length));
      // A union's list and its pickers are kept nowhere (db/125, D7): set
      // before the answer is written, so writeHead() carries it, error or not.
      if (readIsNoStore(resource)) res.setHeader("cache-control", "no-store");
      await read({
        params: { resource },
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
      }, shimmed);
      shimmed.flush();
      return;
    }

    for (const [pattern, method, handler, module] of [...MATCH_ROUTES, ...PLAYER_ROUTES, ...SCOUT_ROUTES, ...SAFEGUARDING_ROUTES, ...BOARDING_ROUTES, ...LIFT_ROUTES, ...PILOT_ROUTES, ...FOLLOW_ROUTES, ...SECOND_STEP_ROUTES]) {
      const m = req.method === method && pattern.exec(path);
      if (!m) continue;
      // The write side of the module gate, in the one place every write route
      // is dispatched.
      //
      // The read path closes the door on the way out; this closes it on the
      // way in. Without it a school that switched off Officials would stop
      // being able to READ appointments while still being able to make them,
      // which is a setting that half works — the worst kind, because the half
      // that works is the half nobody checks.
      //
      // A refusal only. my_feature_enabled() resolves the caller's own
      // schools, and the handler's own authorization runs afterwards exactly
      // as before: nothing here lets anybody write anything they could not
      // already write.
      if (module && !(await moduleOn(req.headers?.authorization, module))) {
        return json(res, 403, { error: "module_disabled", module });
      }
      const body = (req.method === "POST" || req.method === "PATCH") ? await readJson(req) : {};
      // A second capture group (/competitions/:id/plans/:planId, SCRBRD-123)
      // is `sub`; every other route has one group, or none.
      const request = { params: { id: m[1], ...(m[2] !== undefined ? { sub: m[2] } : {}) },
                        query: Object.fromEntries(url.searchParams), body, headers: req.headers, socket: req.socket };

      // THE ANSWER LEAVES AFTER THE HANDLER RESOLVES — see shim(). For a
      // write, that is after withPrincipal() has committed, so a 200 on the
      // wire means a row in the database, and a client that reads the moment
      // it hears back finds what it was told about.
      const out = shim(res);
      // A read kept nowhere (the big screen's one answer, db/153): set before
      // the answer is written, as the read path's readIsNoStore() is.
      if (NO_STORE_ROUTES.has(handler)) res.setHeader("cache-control", "no-store");
      // A team link's signed-out read (db/196): noindex, no-store, no referrer.
      if (handler === invites.open) for (const [k, v] of Object.entries(JOIN_HEADERS)) res.setHeader(k, v);

      // A RETRY WRITES ONCE. A write that carries an Idempotency-Key header
      // is answered from its receipt (db/15_request_replay.sql) when the same
      // person sends the same request with the same key again, and the
      // handler does not run. Done here, in the one place every write is
      // dispatched, rather than in each handler.
      //
      // ONE TRANSACTION, KEY TO RECEIPT (GA-I01, write/replay.mjs): the key is
      // claimed under a lock, so a second copy waits for the first and then
      // replays it; the handler's own writes join that transaction; the
      // receipt is written beside them and both commit together, before the
      // answer leaves. A changed body under a used key is refused (422), not
      // answered from the first. Only an answer the handler stood behind
      // (not a 5xx) is kept; a 5xx keeps nothing, rows included, and the
      // retry runs afresh. All under the person's own session — the table's
      // policy lets nobody read or write another's receipts.
      //
      // Two routes stand aside, each because it already writes once on its
      // own and must not run inside one long transaction: ball events (a key
      // per event inside the batch, db/36 — the scoring append path is not
      // this layer's) and the push fan-out (a delivery row per device that
      // is never sent twice, written as each recipient, with the network in
      // between). With a key they run exactly as without one.
      const idem = (req.method === "POST" || req.method === "PATCH") ? String(req.headers["idempotency-key"] ?? "").trim() : "";
      const keyed = Boolean(idem && req.headers.authorization) && !OWN_DEDUP.has(handler);
      if (keyed) {
        const route = `${req.method} ${pattern.source.replace(/\\\//g, "/").replace(/\(\[\^\/\]\+\)/g, ":id").replace(/[\^$]/g, "")}${m[1] ? ` ${m[1]}` : ""}${m[2] ? ` ${m[2]}` : ""}`;
        const outcome = await keyedWrite({
          pool, secret: SECRET, bearer: /** @type {string} */ (req.headers.authorization), key: idem, route,
          fp: fingerprint({ route, query: request.query, body }),
          run: async () => { await handler(request, out); return out._pending; },
        });
        if (outcome.kind === "ran") return void (out.flush() ?? json(res, 500, { error: "no_answer" }));
        // Replayed or refused: the handler did not run, or its answer was not
        // kept; either way, what goes back is the receipt's or the refusal.
        out._pending = null;
        if (outcome.kind === "replayed") res.setHeader("idempotent-replayed", "true");
        return json(res, outcome.answer.status, outcome.answer.body);
      }

      // THE KEY'S READ IS ON THE RECORD BEFORE IT LEAVES (slice 6a, db/167).
      // A route PLATFORM_LOGGED names asks first, cheaply, whether the caller
      // is platform-wide or in a support session (isPlatformReader: once per
      // session a half-minute). For a school reader that is all: no scan, no
      // second transaction, never not_logged. For the platform, a 2xx answer
      // is written to each school's record by a strict writer before it
      // leaves, and a row that cannot be written refuses the answer.
      const asPlatform = req.method === "GET" && req.headers.authorization ? PLATFORM_LOGGED.get(handler) : undefined;
      const logIt = asPlatform ? await isPlatformReader(pool, SECRET, /** @type {string} */ (req.headers.authorization)) : false;
      await handler(request, out);
      if (asPlatform && logIt && out._pending && out._pending.status < 300) {
        try {
          await logPlatformRead(pool, SECRET, /** @type {string} */ (req.headers.authorization), asPlatform, m[1], out._pending.body);
        } catch (/** @type {any} */ e) {
          console.error(`${req.method} ${url.pathname} → not_logged`, safeErr(e));
          out._pending = null;
          return json(res, 503, { error: "not_logged" });
        }
      }
      out.flush();
      return;
    }

    const exact = EXACT[`${req.method} ${path}`];
    // The request is passed as well as the body: /api/auth/invite is an
    // AUTHENTICATED route and needs the caller's identity to check that they
    // may issue a code for the address they named.
    if (exact) return json(res, 200, await exact(await readJson(req), req));

    // Only now, after every route has had its turn: the client, if this
    // process was asked to serve it. An /api path that reached here is a
    // genuine 404 and stays one.
    if (!path.startsWith("/api/") && await serveClient(req, res, path)) return;

    return json(res, 404, { error: "not_found" });
  } catch (/** @type {any} */ err) {   // CaughtError in api-types.mjs
    // A bare SQLSTATE in a response is unhelpful and a stack trace in one is
    // unsafe; the code goes to the client. The log takes the code, the
    // constraint and the table, never Postgres's DETAIL: on a unique
    // violation that is the duplicate email or ID number (log-safe.mjs, D24).
    if (!err.status) console.error(`${req.method} ${path} →`, safeErr(err));
    // A route's own refusal may carry the sentence a screen shows (`detail`,
    // only where the route set a status: never a Postgres error's).
    return json(res, err.status || 500, { error: err.code || err.message || "internal_error",
                                         ...(err.status && typeof err.detail === "string" ? { detail: err.detail } : {}),
                                         // How many goes at his PIN are left (db/264).
                                         ...(err.status && Number.isInteger(err.tries) ? { tries: err.tries } : {}),
                                         // The two words another phone of his shows, to that phone alone (db/265).
                                         ...(err.status && typeof err.words === "string" ? { words: err.words } : {}) });
  }
}

// Not the host's own health probe, which comes through no proxy.
server.on("request", (req) => { if (req.url !== "/api/health") checkProxy(req); });

assertDevLoginNotProduction();
await assertDatabaseIsWhoItSays();
await assertRlsApplies();
await assertSchemaCurrent();

// The two lapse notices of a grant with an end date (db/178): the database
// writes them; this asks it at boot and once an hour (notify/lapse-sweep.mjs).
// The same hour tells the DSOs of a safeguarding concern nobody has opened in a
// day, once (db/213, notify/waiting-concern.mjs), and a school's principal and the
// owner of a parent link nobody has read in fourteen (db/216, notify/unread-links.mjs).
const lapseSweep = startLapseSweep(pool, { also: async () => { await tellWaitingConcerns(pool); await tellUnreadLinks(pool); await lapseIdentityNumbers(pool); } });
server.on("close", () => lapseSweep.stop());
// db/255 (Kameel 30 Dec 2026): each match's figures kept, so that a career opens at once
// (read/career-keeper.mjs). A read is right whether or not this has run.
const careerKeeper = startCareerKeeper(pool);
server.on("close", () => careerKeeper.stop());
// db/182 (Kameel, 2 Dec 2026): the director's reminder of results outstanding
// 48 hours after the finish, then each morning from 08:00; the database writes
// it (result_ack_reminders(), idempotent), this asks at boot and hourly.
const resultAckSweep = startResultAckSweep(pool);
server.on("close", () => resultAckSweep.stop());
// db/201 (PARENT_UNANSWERED, Kameel 16 Dec 2026): the availability reminders,
// 72 and 24 hours before a fixture, to the guardians of a boy nobody has
// answered for. The database writes each once; this asks at boot and every
// fifteen minutes. Not on a dev-login server unless AVAILABILITY_REMINDERS=on
// (notify/availability-sweep.mjs says why).
if (remindersOn(process.env)) {
  const availabilitySweep = startAvailabilitySweep(pool);
  server.on("close", () => availabilitySweep.stop());
}
// db/238 (Kameel 26 Dec 2026): what SCRBRD asks people for by itself, every fifteen
// minutes, and missed lifts every five (notify/asks-sweep.mjs). Not on a dev-login
// server unless SCRBRD_ASKS=on.
if (asksOn(process.env)) {
  const asksSweep = startAsksSweep(pool, { numbersKept: numbers.ready });
  server.on("close", () => asksSweep.stop());
}
// db/202 (NOTIFICATIONS S3, Kameel 21 Dec 2026): each medium or high notice to
// the phones of the people who may read it, after commit. Off, it tells the
// database so and stops: no notice is queued to be sent later.
const pushWorker = startPushWorker({ pool, transport: pushOut, on: PUSH_ON, listenUrl: DATABASE_URL });
server.on("close", () => pushWorker.stop());
// db/214: the same notices by email, one email a person. Off, it says so once and stops.
const emailWorker = startEmailWorker({ pool, email: emailOut });
server.on("close", () => emailWorker.stop());

server.listen(PORT, () => {
  console.log(`SCRBRD API on http://localhost:${PORT}`);
  const { host, database } = dbPlace(DATABASE_URL);
  console.log(`  db:   ${host}/${database}, ${dbLine} (row-level security applies)`);
  console.log(`  ai:   ${aiConfigured() ? "configured" : "NO CREDENTIALS — Stats-Magic and commentary return null"}`);
  console.log(`  scorebook reader: ${readerConfig().mode}${readerConfig().mode === "replay" ? " (a recorded answer, never a real read)" : ""}`);
  console.log(`  weather hint: ${weather.configured() ? "configured" : "unconfigured (GOOGLE_WEATHER_API_KEY unset: 503, the scorer picks)"}`);
  console.log(`  push: ${{ off: "off (set PUSH_DELIVERY=on)", on: "ON (PUSH_DELIVERY=on)", on_without_key: "ON WITHOUT A KEY (FCM_SERVICE_ACCOUNT missing or unreadable): notices wait" }[PUSH]}`);
  console.log(`  email: ${{ off: "off (set POSTMARK_SERVER_TOKEN)", on: "ON", incomplete: "INCOMPLETE (EMAIL_FROM, POSTMARK_WEBHOOK_SECRET or an https WEB_ORIGIN missing): nothing is sent" }[emailOut.state]}`);
  console.log(keyRingLine(KEYS));
  console.log(`  second step: ${stepKeys.configured()}; owner's key secret: ${stepKeys.ownerSecret()}`);
  if (CLIENT_DIR) console.log(`  web:  serving the client from ${CLIENT_DIR}`);
  if (!process.env.SESSION_SECRET) console.log("  auth: EPHEMERAL dev secret — tokens die on restart");
  if (firebase.test) console.log("  auth: FIREBASE TEST KEYS — Google sign-in verifies the walk's own key, for a test project only");
  if (DEV && process.env.ALLOW_DEV_LOGIN === "1") console.log("  auth: DEV LOGIN ENABLED — /api/auth/dev-login mints tokens without a code");
  console.log(`  public pages: ${PUBLIC_ON ? "ON (PUBLIC_PAGES=on), while the platform's in-app switch is on (db/179, read per request)" : "off (set PUBLIC_PAGES=on once the information officer has confirmed PUBLIC_DATA.md)"}`);
  if (PUBLIC_ON && !process.env.PUBLIC_PSEUDONYM_SECRET) console.log("  public: EPHEMERAL dev pseudonym secret — pseudonyms change on restart");
});

export { server, pool };

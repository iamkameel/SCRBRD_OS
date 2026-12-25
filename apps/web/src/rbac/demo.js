/**
 * SCRBRD: the demonstration, and the one module that reads its people
 * (data/mock.js).
 *
 * Fetched only when somebody presses Demo, or has: rbac/index.js loadDemo().
 * Nobody signed in ever downloads it, and nobody on the sign-in page does.
 */

import { authorize } from "@scrbrd/policy/authorize";
// Whether a session exists. NOT an authorization answer — it is the switch
// between "this is a demo on mock data" and "a server is deciding".
import { signedIn } from "../lib/api.js";
import { principalForRole } from "./index.js";
import { RESOURCE, anchorsOf, assignmentsOf, demoAnchors, maskRow } from "./records.js";
import {
  COACHES, COMPETITIONS, GROUNDS, INJURIES, MATCHES, NOTIFICATIONS,
  PLAYERS, SKILLS_MATRIX, STAFF, TRAINING_SESSIONS, USERS_INITIAL, WEATHER,
} from "../data/mock.js";

demoAnchors.players = PLAYERS;
demoAnchors.matches = MATCHES;

// ── Reading data ────────────────────────────────────────
const SOURCE = {
  players: () => PLAYERS,
  profiles: () => [...COACHES, ...STAFF],
  coaches: () => COACHES,
  staff: () => STAFF,
  injuries: () => INJURIES,
  // As the server's `injury_status` read: open injuries, cut to whose and when back.
  injury_status: () => INJURIES.filter((i) => i.phase !== "cleared")
    .map((i) => ({ player: i.player, open: true, rtw: i.rtw ?? null, leftSchool: null })),
  matches: () => MATCHES,
  competitions: () => COMPETITIONS,
  grounds: () => GROUNDS,
  training: () => TRAINING_SESSIONS,
  notifications: () => NOTIFICATIONS,
  users: () => USERS_INITIAL,
  accounts: () => USERS_INITIAL,
  pitch_report: () => demoPitchReports(),
  trips: () => demoTrips(),
  match_duties: () => demoDuties(),
};

// ── The demo fixtures' per-fixture rows, in the adapted shape lib/live.js gives the live reads ──
/** The strip a demo fixture is played on: its ground's first pitch. @param {any} m */
const demoPitchOf = (m) => (m.groundId ? GROUNDS.find((g) => g.id === m.groundId)?.pitches?.[0] ?? null : null);
const demoName = (/** @type {string | undefined} */ id) => (id ? STAFF.find((x) => x.id === id)?.name ?? null : null);
function demoPitchReports() {
  return MATCHES.filter((m) => demoPitchOf(m)).map((m) => {
    const p = demoPitchOf(m);
    return { matchId: m.id, surface: p.surface ?? null, grass: p.grass ?? null, bounce: p.bounce ?? null, pace: null,
             favours: null, coversOn: null, outfield: null, notes: p.condition ?? null, reportedAt: null, live: false };
  });
}
function demoTrips() {
  return MATCHES.filter((m) => m.transport?.bus).map((m) => ({
    id: `trip-${m.id}`, matchId: m.id, reg: m.transport.vehicle ?? null, vehicleDescription: null, capacity: m.transport.seats ?? null,
    driverName: demoName(m.transport.driverId), pickup: null, state: "scheduled",
    departAt: m.transport.depart ? `${m.date}T${m.transport.depart}:00+02:00` : null,
    returnAt: m.transport.return ? `${m.date}T${m.transport.return}:00+02:00` : null, live: false }));
}
function demoDuties() {
  const row = (/** @type {any} */ m, /** @type {string} */ duty, /** @type {string | null} */ who, /** @type {string} */ state) =>
    ({ matchId: m.id, duty, who, state, status: null, held: null, detail: null, at: null, live: false });
  return MATCHES.flatMap((m) => [
    ...(m.scorerId ? [row(m, "scorer", demoName(m.scorerId), "named")] : []),
    ...(m.transport?.bus ? [row(m, "transport", demoName(m.transport.driverId), "arranged")] : []),
    ...(demoPitchOf(m) ? [row(m, "ground", null, "recorded")] : []),
  ]);
}

/**
 * The choke point — and, in a live session, a closed door.
 *
 * This function filters MOCK rows through a client-side copy of authorize().
 * That was the right thing while there was no server: the alternative was
 * nineteen views each filtering the whole dataset in their own component. It
 * is the wrong thing the moment a session exists, because a decision made here
 * is a decision made in the browser, and the browser does not get to decide.
 *
 * So it refuses. When someone is signed in, this returns nothing at all and
 * the rows come from lib/live.js, which asks the API, which asks Postgres,
 * which applies the same policy this file is a copy of. The copy remains for
 * exactly one purpose: the demo that has to open on a laptop with no backend.
 *
 * Returning [] rather than throwing is deliberate. A missed call site should
 * degrade to an empty list — visibly wrong, trivially found — and not take
 * down a screen a scorer is standing in a field holding. The console warning
 * is how it gets found; the empty list is how nobody gets hurt while it is
 * being found.
 */
export function getData(resource, principal) {
  if (signedIn()) {
    if (typeof console !== "undefined" && !warned.has(resource)) {
      warned.add(resource);
      console.warn(
        `[scrbrd] getData("${resource}") was called in a live session and refused. ` +
        `Client-side scoping is demo-only — read through useLive("${resource}", role) ` +
        `in lib/live.js so the server decides.`);
    }
    return [];
  }
  const def = RESOURCE[resource];
  if (!def) return [];
  const assignments = assignmentsOf(principal);
  const rows = (SOURCE[resource] ?? (() => []))();
  return rows
    .filter((row) => authorize({ assignments, capability: def.r, resource: anchorsOf(resource, row) }).allowed)
    .map((row) => maskRow(resource, row, assignments));
}

/** One warning per resource, not one per render. */
const warned = new Set();

// ── The accessor views use ──────────────────────────────
/**
 * `scoped(resource, role)` — the read a view performs instead of importing a
 * mock constant.
 *
 * Views previously did `import { PLAYERS } from "../data/mock.js"` and
 * filtered in the component, which meant every list, every count and every
 * search result was computed over the whole dataset regardless of who was
 * looking. Eighteen modules did this. Binding the same name from here instead
 * keeps each view's body unchanged while putting the decision back in front of
 * the data.
 *
 * `data/mock.js` is imported by this module and by nothing else; a test in
 * rbac.test.mjs fails the build if that changes.
 */
export function scoped(resource, role) {
  return getData(resource, principalForRole(role));
}

/**
 * Skills are keyed by player id rather than being a list, so scoping means
 * keeping only the entries for players this principal may read.
 */
export function scopedSkills(role) {
  // Reads SKILLS_MATRIX directly rather than through getData(), so the guard
  // above does not cover it — it needs its own. Live sessions read the
  // `skills` resource, which is governed by player.development.read in
  // Postgres and reaches a coach's own squad only.
  if (signedIn()) return {};
  const visible = new Set(scoped("players", role).map((p) => p.id));
  return Object.fromEntries(Object.entries(SKILLS_MATRIX).filter(([id]) => visible.has(id)));
}

/**
 * The dashboard's figures, for the DEMO ONLY.
 *
 * In a live session this function is never the source of a number: lib/live.js
 * calls /api/read/summary and every figure is a scalar subquery against the
 * same masked view the detail query reads, so a count receives the identical
 * authorisation scope as the records it counts. That is the whole point, and
 * counting here instead would put the decision back in the browser.
 *
 * It returns null when signed in rather than an empty object, so a caller that
 * wires this up by mistake renders nothing visible rather than a plausible
 * zero. A wrong number that looks right is the failure this file exists to
 * avoid; an obviously missing card gets found in a minute.
 *
 * Counting through scoped() rather than the mock constants keeps the demo
 * honest too — a demo dashboard showing school-wide totals to a team coach
 * would misrepresent the product to the person being shown it.
 */
export function demoSummary(role) {
  if (signedIn()) return null;
  const players = scoped("players", role);
  const injuries = scoped("injuries", role);
  const notifications = scoped("notifications", role);
  const training = scoped("training", role);
  const matches = scoped("matches", role);
  const upcoming = matches.filter((m) => m.status === "upcoming");
  return {
    activePlayers:    players.length,
    injuriesActive:   injuries.filter((i) => i.restricted).length,
    unreadAlerts:     notifications.filter((n) => !n.read).length,
    sessionsThisWeek: training.length,
    upcomingMatches:  upcoming.length,
    // The demo carries no results ladder, and inventing a win rate to fill the
    // card would be exactly the fabrication the live query refuses to make.
    winRatePct:       null,
    nextMatchAt:      upcoming[0]?.date ?? null,
    scopeMatches:     matches.length,
    scopePlayers:     players.length,
    // The demo has no ball log to derive a career from, and a plausible
    // average is worse than an obviously absent one.
    myRuns:           null,
    myBattingAverage: null,
    myStrikeRate:     null,
  };
}

/** Weather is keyed by match id, and carries no personal data. */
export function scopedWeather(role) {
  // Same reasoning as scopedSkills: WEATHER is read straight from the mock, so
  // the choke point never sees it.
  if (signedIn()) return {};
  const visible = new Set(scoped("matches", role).map((m) => m.id));
  return Object.fromEntries(Object.entries(WEATHER).filter(([id]) => visible.has(id)));
}


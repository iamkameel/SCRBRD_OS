/**
 * THE MATCHES INSPECTOR (Stitch slice 25, STITCH_FULL_MAP §4, map rows 1 and 22):
 * the fixture tapped in the Matches list, opened beside it, with everything
 * about it. This file decides WHICH blocks, FOR WHOM and IN WHAT ORDER, and
 * what each block says; views/matchcentre/inspector/ draws them, one file a
 * block, so slices 26 (the coach's match day) and 27 (the scorer's desk) add
 * their own blocks without touching another's.
 *
 * NOTHING HERE READS, AND NOTHING HERE PERMITS. Each block names the read it
 * stands on, which already exists and is scoped in Postgres; the reach below
 * only decides whether the block is DRAWN for this reader, the same courtesy
 * holdsCapability() is everywhere else (design/homes.js does the same for a
 * home's sections). A reach that is wrong shows or hides a block: it cannot
 * hand a row to someone the read would not.
 *
 *   block        its read                          drawn for
 *   competition  competitions (the list's own)     fixture.read
 *   ground       the fixture's own row (venue)     fixture.read
 *   readiness    match_duties (four chips)         staff, a fixture still to finish
 *   pitch        pitch_report ?matchId             fixture.read, Fields on
 *   duties       match_duties (DutyRoster)         staff
 *   transport    trips ?matchId                    transport.read, Logistics on
 *   weather      weather (match_weather), one line staff (§2.3: never /api/weather/hint)
 *   phone        match_duties (the scoring row's      a reader who may score this fixture, live or to come
 *                `held`) and this phone's outbox      (slice 27, lib/scorerDesk.js)
 *   provisional  the list's own fold of the log       fixture.read, decided on the pad, not yet confirmed
 *   officials    officials ?matchId                   a scorer's bundle (slice 27)
 *
 * STAFF is a capability, never a role name: a reader who holds any of the
 * capabilities that run a fixture (STAFF_CAPS). No family role, no pupil, no
 * spectator and no analyst holds one (apps/web/test/match-inspector.test.mjs
 * checks that against every role in the policy), so the lines that are staff
 * lines (readiness, the duty roster, the weather, a driver's name) stay staff
 * lines. Adults on duty are named only on the duty roster, which names them
 * exactly as the details panel did before this slice, and on the transport
 * block's driver line, for staff alone.
 *
 * Left out, each because its read does not exist yet: the week strip (slice
 * 24a's agenda) and first aid on the roster (no first-aider is held).
 */

import { READY_SLOTS, chipOrder } from "./readyChips.js";
import { isDeskReader } from "./scorerDesk.js";
import { saClock, saDate } from "./saTime.js";

/**
 * The capabilities that run a fixture: arrange or amend it, name its side,
 * appoint or stand as its officials, run its bus or its ground, score it.
 * Any one of them makes a reader staff for the inspector's staff lines.
 */
export const STAFF_CAPS = Object.freeze([
  "fixture.create", "fixture.update", "team.select", "officiating.assign", "officiating.report",
  "transport.manage", "facility.manage", "scoring.edit",
]);

/** Is this reader staff for the inspector: any of STAFF_CAPS. @param {(cap: string) => boolean} holds */
export const isFixtureStaff = (holds) => STAFF_CAPS.some((c) => holds(c));

/** A fixture whose play is over: readiness asks nothing of it. @param {any} m */
const over = (m) => m?.status === "complete" || m?.status === "abandoned" || !!m?.calledOff;

/**
 * @typedef {{ holds: (cap: string) => boolean, match: any, off?: { logistics?: boolean, fields?: boolean },
 *             scores?: boolean, decided?: boolean }} Reader
 *   `scores`: he may score this fixture (lib/enterScoring.js, the list row's check); `decided`: its log decides it
 * @typedef {{ key: string, read: string, reach: (r: Reader & { staff: boolean }) => boolean }} Block
 */

/**
 * The blocks, in the order they are drawn. Slices 26 and 27 add theirs here,
 * each with its read and its reach, and a file of their own beside the view.
 * @type {readonly Block[]}
 */
export const BLOCKS = Object.freeze([
  // Slice 27, the scorer's desk (lib/scorerDesk.js): which phone, what is unsent, and a result waiting on the coach.
  { key: "phone",       read: "match_duties",
    reach: (r) => !!r.scores && (r.match?.status === "live" || r.match?.status === "upcoming") && !r.decided && !r.match?.calledOff },
  { key: "provisional", read: "matches",
    reach: (r) => r.holds("fixture.read") && r.match?.status === "live" && !!r.decided },
  { key: "competition", read: "competitions",
    reach: (r) => r.holds("fixture.read") && !!(r.match?.competitionId ?? r.match?.competition) },
  { key: "ground",      read: "matches",
    reach: (r) => r.holds("fixture.read") && !!r.match?.venue },
  { key: "officials",   read: "officials",
    reach: (r) => isDeskReader(r.holds) },
  { key: "readiness",   read: "match_duties",
    reach: (r) => r.staff && r.holds("fixture.read") && !over(r.match) },
  { key: "pitch",       read: "pitch_report",
    reach: (r) => r.holds("fixture.read") && !r.off?.fields },
  { key: "duties",      read: "match_duties",
    reach: (r) => r.staff && r.holds("fixture.read") },
  { key: "transport",   read: "trips",
    reach: (r) => r.holds("transport.read") && !r.off?.logistics },
  { key: "weather",     read: "weather",
    reach: (r) => r.staff && r.holds("fixture.read") },
]);

/**
 * Which blocks this reader is shown for this fixture, in order. Pure.
 * @param {Reader} reader
 * @returns {string[]}
 */
export function inspectorBlocks({ holds, match, off = {}, scores = false, decided = false }) {
  if (!match) return [];
  const r = { holds, match, off, scores, decided, staff: isFixtureStaff(holds) };
  return BLOCKS.filter((b) => b.reach(r)).map((b) => b.key);
}

/**
 * The inspector's one filled button, by reach, and at most one quieter one
 * beside it. Pure.
 *
 *   "Resume scoring" / "Start scoring"  where this reader scores this fixture
 *       (`scores`: lib/enterScoring.js, the list row's own check) and it is
 *       live or still to come and not decided on the pad (`decided`, slice 4)
 *   "Arrange a fixture"  a fixture called off, for a holder of fixture.create:
 *       its replacement is arranged as any fixture is (match_insert decides)
 *   "Open match"  everyone else, and the quiet second beside either of those
 *
 * @param {{ match: any, holds: (cap: string) => boolean, scores?: boolean, decided?: boolean }} p
 * @returns {{ primary: { kind: "score" | "arrange" | "open", label: string }, also: { kind: "open", label: string } | null }}
 */
export function inspectorAction({ match, holds, scores = false, decided = false }) {
  const open = /** @type {const} */ ({ kind: "open", label: "Open match" });
  const playable = match?.status === "live" || match?.status === "upcoming";
  if (scores && playable && !decided && !match?.calledOff) {
    return { primary: { kind: "score", label: match.status === "live" ? "Resume scoring" : "Start scoring" }, also: open };
  }
  if (match?.calledOff && holds("fixture.create")) return { primary: { kind: "arrange", label: "Arrange a fixture" }, also: open };
  return { primary: open, also: null };
}

/**
 * The readiness chips for a fixture, from its match_duties rows: Today's four
 * (lib/readyChips.js), the ones not done first, Transport left out when
 * Logistics is switched off. Each is a word and a state, never a figure.
 * @param {any[]} rows  match_duties, adapted (lib/live.js asDuty)
 * @param {{ logisticsOff?: boolean }} [o]
 * @returns {{ key: string, on: boolean, words: string }[]}
 */
export function readinessChips(rows, { logisticsOff = false } = {}) {
  const held = new Set((rows ?? []).map((r) => r.duty));
  const has = (/** @type {string} */ k) => held.has(k);
  const slots = logisticsOff ? READY_SLOTS.filter((s) => s.key !== "transport") : READY_SLOTS;
  return chipOrder(slots, has).map((s) => {
    const on = s.on(has);
    return { key: s.key, on, words: `${s.label} · ${on ? "on record" : s.missing ? s.missing(has) : "nothing on record"}` };
  });
}

const GRASS = Object.freeze({ bare: "Bare", light: "Light grass", covered: "Good grass cover", green: "Green" });
const cap = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The pitch report as labelled lines, only what the report holds: a field it
 * left empty is left out, never printed as "—". Null when there is no report.
 * @param {any} p  pitch_report, adapted (lib/live.js asPitchReport)
 * @returns {{ lines: [string, string][], notes: string | null } | null}
 */
export function pitchLines(p) {
  if (!p) return null;
  /** @type {[string, string | null][]} */
  const all = [
    ["Surface", p.surface ? cap(String(p.surface)) : null],
    ["Grass", p.grass ? GRASS[/** @type {keyof typeof GRASS} */ (p.grass)] ?? cap(String(p.grass)) : null],
    ["Bounce", p.bounce ? cap(String(p.bounce)) : null],
    ["Pace", p.pace ? cap(String(p.pace)) : null],
    ["Favours", p.favours ? (p.favours === "even" ? "An even contest" : cap(String(p.favours))) : null],
    ["Outfield", p.outfield ? cap(String(p.outfield)) : null],
    ["Covers", p.coversOn === true ? "On" : p.coversOn === false ? "Off" : null],
  ];
  const lines = /** @type {[string, string][]} */ (all.filter(([, v]) => v != null));
  const notes = typeof p.notes === "string" && p.notes.trim() ? p.notes.trim() : null;
  return lines.length || notes ? { lines, notes } : null;
}

const TRIP_STATE = Object.freeze({ scheduled: "Arranged", under_way: "On the road", arrived: "Arrived", cancelled: "Cancelled" });

/** "12:15", or "Sat 21 Mar · 12:15" when the trip is not on the fixture's day. @param {unknown} at @param {string | null} day */
function tripTime(at, day) {
  const clock = saClock(at);
  if (!clock) return null;
  const d = saDate(at);
  if (!d || !day || d === day) return clock;
  const dt = new Date(`${d}T12:00:00Z`);
  return `${dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} · ${clock}`;
}

/**
 * One trip as labelled lines. The driver is named to staff alone, and only as
 * the trips read names him (a reader who may not see his account gets no name
 * from the server either); the registration is staff's too. Everyone the
 * block reaches gets when, from where, the vehicle and where the bus is.
 * @param {any} t  trips, adapted (lib/live.js asTrip)
 * @param {{ staff: boolean, day?: string | null }} o  `day`: the fixture's SA day
 * @returns {[string, string][]}
 */
export function transportLines(t, { staff, day = null }) {
  if (!t) return [];
  const vehicle = [t.vehicleDescription || null, staff && t.reg ? t.reg : null].filter(Boolean).join(" · ") || null;
  /** @type {[string, string | null][]} */
  const all = [
    ["Departs", tripTime(t.departAt, day)],
    ["Returns", tripTime(t.returnAt, day)],
    ["From", t.pickup || null],
    ["Vehicle", vehicle],
    ["Driver", staff ? t.driverName || null : null],
    ["Where it is", TRIP_STATE[/** @type {keyof typeof TRIP_STATE} */ (t.state)] ?? null],
  ];
  return /** @type {[string, string][]} */ (all.filter(([, v]) => v != null));
}

/**
 * The trips worth drawing: the live ones first in departure order, a cancelled
 * one only when there is nothing else to say. @param {any[]} trips
 */
export function tripsToShow(trips) {
  const all = trips ?? [];
  const running = all.filter((t) => t.state !== "cancelled");
  return running.length ? running : all.slice(0, 1);
}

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
 *   report       the match page's own (a link)     fixture.read, a match played to a result (slice 26)
 *   potm         GET .../player-of-match           a played match, his side's decider (slice 26)
 *   selection    match_squad ?matchId (counts)     team.select over this fixture's side (slice 26)
 *   readiness    match_duties (four chips)         staff, a fixture still to finish
 *   pitch        pitch_report ?matchId             fixture.read, Fields on
 *   other        opposition_context ?matchId       opposition.read, Opposition on, a fixture still to
 *                (never opposition_squad)          be played; the read decides the side (slice 26)
 *   duties       match_duties (DutyRoster)         staff
 *   transport    trips ?matchId                    transport.read, Logistics on
 *   weather      weather (match_weather), one line staff (§2.3: never /api/weather/hint)
 *   phone        match_duties (the scoring row's      a reader who may score this fixture, while it is live
 *                `held`) and this phone's outbox      (slice 27, lib/scorerDesk.js)
 *   provisional  the list's own fold of the log       fixture.read, decided on the pad, not yet confirmed
 *   officials    officials ?matchId                   a scorer's bundle (slice 27)
 *
 * Since the list rework (16 Dec 2026) the inspector is the match page's Match
 * details tab (views/matchcentre/inspector/Inspector.jsx), whose own rows say
 * the competition, the ground and the weather from the same reads: those three
 * keep their reach here, and the tab draws them, not a block.
 *
 * "Over this fixture's side" is the cockpit's gate (lib/cockpit.js
 * cockpitGate): one of the reader's assignments covers an end of THIS fixture
 * and grants the panel's capability (ADR 0001: one assignment, never a union).
 * The view works it out from the session and hands it in as `gate`; a coach of
 * another side at the same school has no gate here, and none of its blocks.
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

import { READY_SLOTS, chipOrder, slotWords } from "./readyChips.js";
import { isDeskReader } from "./scorerDesk.js";
import { saClock, saDate } from "./saTime.js";
import { isWithin, startMs } from "./cockpit.js";
import { clockTime, deadlineAt, tossWords } from "./queue.js";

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
/** A match played to its end: a report to read and a Player of the Match to decide. @param {any} m */
const played = (m) => m?.status === "complete" && !m?.calledOff;

/**
 * @typedef {{ end: "home" | "away", panels: Record<string, boolean> } | null | undefined} Gate  lib/cockpit.js cockpitGate, with withSwitches applied
 * @typedef {{ holds: (cap: string) => boolean, match: any, gate?: Gate,
 *             off?: { logistics?: boolean, fields?: boolean, opposition?: boolean, officials?: boolean },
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
    reach: (r) => !!r.scores && r.match?.status === "live" && !r.decided },
  { key: "provisional", read: "matches",
    reach: (r) => r.holds("fixture.read") && r.match?.status === "live" && !!r.decided },
  { key: "competition", read: "competitions",
    reach: (r) => r.holds("fixture.read") && !!(r.match?.competitionId ?? r.match?.competition) },
  { key: "ground",      read: "matches",
    reach: (r) => r.holds("fixture.read") && !!r.match?.venue },
  { key: "officials",   read: "officials",
    reach: (r) => isDeskReader(r.holds) && !r.off?.officials },
  { key: "report",      read: "matches",
    reach: (r) => r.holds("fixture.read") && played(r.match) },
  { key: "potm",        read: "player-of-match",
    reach: (r) => played(r.match) && !!r.gate && r.holds("recognition.match.award") },
  { key: "selection",   read: "match_squad",
    reach: (r) => r.match?.status === "upcoming" && !r.match?.calledOff && !!r.gate?.panels?.select },
  { key: "readiness",   read: "match_duties",
    reach: (r) => r.staff && r.holds("fixture.read") && !over(r.match) },
  { key: "pitch",       read: "pitch_report",
    reach: (r) => r.holds("fixture.read") && !r.off?.fields },
  { key: "other",       read: "opposition_context",
    // By the capability alone, not the cockpit's gate: the analyst holds opposition.read and enters no cockpit, and the
    // dossier is for him. opposition_context decides per side and answers a reader with no standing with no row,
    // and the block then draws nothing.
    reach: (r) => r.holds("opposition.read") && r.match?.status === "upcoming" && !r.match?.calledOff && !r.off?.opposition },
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
export function inspectorBlocks({ holds, match, gate = null, off = {}, scores = false, decided = false }) {
  if (!match) return [];
  const r = { holds, match, gate, off, scores, decided, staff: isFixtureStaff(holds) };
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
 * @param {{ logisticsOff?: boolean, holds?: (cap: string) => boolean }} [o]  `holds`: a sheet he is not sent is said as not shown, never as missing
 * @returns {{ key: string, on: boolean, words: string }[]}
 */
export function readinessChips(rows, { logisticsOff = false, holds = () => true } = {}) {
  const held = new Set((rows ?? []).map((r) => r.duty));
  const has = (/** @type {string} */ k) => held.has(k);
  const slots = logisticsOff ? READY_SLOTS.filter((s) => s.key !== "transport") : READY_SLOTS;
  return chipOrder(slots, has).map((s) => {
    return { key: s.key, on: s.on(has), words: slotWords(s, has, holds) };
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

// ── Slice 26: the coach's match day ──────────────────────────────

/**
 * The Selection block's line, from the match_squad read for this fixture, our
 * end only, as counts: "11 picked · 12th named". No name is said here; the
 * sheet itself is the team sheet's. With nothing picked, when it is due: the
 * queue's own clock (S6, a side is named the day before, lib/queue.js CLOCK),
 * "Due Thu 18:00", and once that has passed, "Due before the toss (09:30)".
 * @param {any[] | null | undefined} squad  match_squad rows, adapted (lib/live.js asSquadLine)
 * @param {{ match: any, end: "home" | "away", now: number }} o
 * @returns {{ named: boolean, words: string }}
 */
export function selectionWords(squad, { match, end, now }) {
  const ours = (squad ?? []).filter((r) => r.side === end && (r.matchId == null || r.matchId === match?.id));
  const xi = ours.filter((r) => !r.twelfth).length;
  const twelfth = ours.some((r) => r.twelfth);
  if (xi || twelfth) return { named: true, words: [`${xi} picked`, twelfth ? "12th named" : null].filter(Boolean).join(" · ") };
  const d = deadlineAt("sheet", match);
  if (!d) return { named: false, words: "Not picked yet" };
  const start = startMs(match);
  if (now >= d.at && start != null) return { named: false, words: `Due ${tossWords(start, now)}` };
  return { named: false, words: `Due ${DAYS[new Date(d.at + 2 * 3600e3).getUTCDay()]} ${clockTime(d.at)}` };
}
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * "The other side": what opposition_context says, and nothing it does not.
 * Never opposition_squad, which names the other school's boys and is logged
 * against that school: this block only says whether the dossier may be read
 * and, while it may, links to it. No figure, no count, no name: a closed
 * window that said how much there would be to read has disclosed it.
 * @param {any[] | null | undefined} rows  opposition_context, adapted (lib/live.js asOppositionContext)
 * @param {string} matchId
 * @returns {{ open: true, closesAt: string | null } | { open: false, reason: string, opensAt: string | null, closesAt: string | null } | null}
 *   null: no standing on this fixture, said as nothing
 */
export function otherSide(rows, matchId) {
  const r = (rows ?? []).find((x) => x.matchId == null || x.matchId === matchId);
  if (!r) return null;
  if (r.open === true) return { open: true, closesAt: r.closesAt ?? null };
  return { open: false, reason: String(r.reason ?? "unavailable"), opensAt: r.opensAt ?? null, closesAt: r.closesAt ?? null };
}

/**
 * The coach's two filters (Stitch row 2), by reach and the rows the list
 * already has.
 *
 *   Selection due  a fixture in the next seven days whose side this reader
 *                  names (`gate.panels.select`), with no team sheet on record
 *                  (the match_duties "squad" row, the readiness chips' own)
 *   To review      a match his side played to a result in the last fourteen
 *                  days (`gate`): its report and its Player of the Match
 *
 * @param {"selection" | "review"} filter
 * @param {any} match  @param {{ gate: Gate, sheetOnRecord?: boolean | null, now: number }} o
 *   `sheetOnRecord` null while the duties read has not answered: not "due" on a guess
 */
export function inCoachFilter(filter, match, { gate, sheetOnRecord = null, now }) {
  if (!gate || !match) return false;
  if (filter === "selection") return !!gate.panels?.select && !match.calledOff && isWithin(match, now, 7) && sheetOnRecord === false;
  if (filter === "review") {
    const t = startMs(match);
    return played(match) && t != null && now - t <= REVIEW_DAYS * 24 * 3600e3;
  }
  return false;
}
/** How far back "To review" looks. */
export const REVIEW_DAYS = 14;

/**
 * THE MATCH-DAY QUEUE, PHASES A0 AND A1 (docs/design/GA-I09-I11_match_day_queue.md
 * §2–§5, §7). A0 is the two plain parts the coach's match-day card needs to
 * grow from one fixture to a list; A1 is the rest of the queue over the reads
 * the app already makes, with no new read, no new gate and no migration.
 *
 *   chooseFixtures()  which fixtures get a card, in what order, and which
 *                     fold under "Later". One call to `cockpitGate` per
 *                     fixture, so each card is admitted by ONE assignment
 *                     and never by a union of two (ADR 0001); a fixture the
 *                     gate does not admit is not here, and nothing says it
 *                     is missing (§4.2 rule 6).
 *   countOf()         the card's per-fixture count: "N to resolve", from the
 *                     feed's cards that this reader has not marked seen, and
 *                     a "Couldn't load X" for every read that was asked for
 *                     and did not answer. A read that failed is `null`; a
 *                     read that answered with nothing is `[]` and says
 *                     nothing (I08): "0 to resolve" with a failed read and
 *                     "Nothing to resolve" with every read answered are
 *                     different sentences on purpose.
 *   queueGate()       who enters the school-wide screen, and by which single
 *                     assignment: the cockpit's entry or any office capability.
 *   chooseSchoolFixtures()  the fixtures it draws: seven days, then "Later".
 *   fixtureRows()     one fixture's rows (S7, S3, S6, S1, O8, S8/O4, S10, S9, O5),
 *                     each a COUNT with its source, owner, the queue's clock
 *                     and one door; a failed read is a row that says so.
 *   officeReader() / officeRows()   the office list O1, O2, O3, and the
 *                     principal's Friday row O7 (O6 is a tap).
 *   groupByDay() / headerOf()       date then team; the header's three numbers.
 *   resultsReader() / resultRows()  OFFICIAL_RESULT (db/114): the results the
 *                     reader may confirm or settle (R1 to confirm, R2 blocked,
 *                     R3 under review), from GET /api/results/to-confirm.
 *
 * What it never says (design §5): no child's name, no medical, safeguarding or
 * disciplinary detail, and no "done", "ready" or percentage. Counts and the
 * names of reads only; apps/web/test/queue.test.mjs holds the source to it.
 * One reader hears two rows again by name, and not from this file (Kameel,
 * 25 Nov): on Today, a coach, assistant coach or team manager of that side is
 * told who has not answered (S7) and who is marked unavailable (S3), by
 * lib/queueNames.js, from the readiness read this queue already made. A
 * restricted boy is a health fact and stays a count for every reader; his
 * name is on the side the row opens. No other row names anybody.
 *
 * Pure, so it is proved under plain node: no DOM, no database, no clock (the
 * caller passes `now`).
 */
import { PAST_WORDS, dayOfMatch, pastOf } from "./matchDay.js";
import { mayChangeFixture, mayEnterScoring } from "./enterScoring.js";
import { SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { busOf, cockpitGate, endCovered, entersAs, isMatchDay, isSoon, isWithin, liftCounts, onSheetAs, panelsOf, saDay, shortDate, startMs, unanswered } from "./cockpit.js";
import { busesWrong } from "./busFit.js";
import { sidesLine, sidesOf } from "./matchCentre.js";
import { humanDate } from "./format.js";
import { keptWords, couldNotRead, readsFailed } from "./readState.js";
import { RULES, SIDE, ruleS1, ruleS4b, ruleS8, ruleS9, ruleS10 } from "./signals.js";

/** The window the card looks across, in days (design D5). */
export const WINDOW_DAYS = 7;
/** Cards drawn at once; the rest fold under "Later" and are drawn on a tap. */
export const SHOWN = 3;

/**
 * @typedef {NonNullable<ReturnType<typeof cockpitGate>>} Gate
 * @typedef {{match: any, gate: Gate}} Pick
 */

/**
 * Every fixture within the window that one assignment admits, in `starts_at`
 * order with today's first, split into the cards drawn now and those folded
 * under "Later". `cockpitGate` already takes the one assignment that grants the
 * most panels (the first on a tie); it is asked once per fixture.
 *
 * @param {any[] | null | undefined} matches  the Match Centre's fixture rows
 * @param {Parameters<typeof cockpitGate>[0]} assignments  the session's own
 * @param {number} now  ms
 * @param {{days?: number, shown?: number}} [o]
 * @returns {{all: Pick[], shown: Pick[], later: Pick[]}}
 */
export function chooseFixtures(matches, assignments, now, { days = WINDOW_DAYS, shown = SHOWN } = {}) {
  /** @type {Pick[]} */
  const all = [];
  for (const match of matches ?? []) {
    if (!isWithin(match, now, days)) continue;
    const gate = cockpitGate(assignments, match);
    if (gate) all.push({ match, gate });
  }
  const today = (/** @type {Pick} */ p) => (isMatchDay(p.match, now) ? 0 : 1);
  all.sort((a, b) => today(a) - today(b) || (startMs(a.match) ?? 0) - (startMs(b.match) ?? 0) || String(a.match.id).localeCompare(String(b.match.id)));
  return { all, shown: all.slice(0, shown), later: all.slice(shown) };
}

/**
 * The reads the feed's rules are evaluated over, said in words, each with the
 * condition that the cockpit asked for it at all. A read that was never asked
 * for (the reader's gate does not grant its panel, or the lifts on a day that
 * is not the match day) is not one that failed. `reads` is the cockpit's own
 * (views/cockpit/useCockpit.js): `null` is a failed read, `[]` an empty one.
 *
 * @type {{key: string, label: string, asked: (g: Gate, o: {lifts: boolean}) => boolean, failed?: (reads: Record<string, any>) => boolean}[]}
 */
const READS = [
  { key: "squad",          label: "the sheet",             asked: (g) => !!(g.panels.team || g.panels.select) },
  { key: "readiness",      label: "who has answered",      asked: (g) => !!g.panels.side },
  { key: "trips",          label: "the bus",               asked: (g) => !!g.panels.bus },
  { key: "lifts",          label: "the lifts",             asked: (g, o) => o.lifts && !!g.panels.lifts },
  { key: "liftExceptions", label: "the lift exceptions",   asked: (g, o) => o.lifts && !!g.panels.liftOffice },
  { key: "duties",         label: "the duties",            asked: (g) => !!g.panels.day },
  { key: "conditions",     label: "the playing conditions", asked: (g) => !!g.panels.day, failed: (r) => r.conditions?.state === "failed" },
  { key: "weatherRows",    label: "the weather",           asked: (g) => !!g.panels.day },
  // `weekUnsaid`: the cockpit could not tell whose load may be said (views/cockpit/useCockpit.js), so the week is not drawn.
  { key: "workload",       label: "the bowlers' week",     asked: (g) => !!g.panels.load, failed: (r) => r.workload == null || r.weekUnsaid === true },
  { key: "notices",        label: "the notices",           asked: (g) => roleGrants(g.role, "news.read") },
];

/**
 * The reads this reader's card asked for that did not answer, in a fixed order.
 * @param {Record<string, any> | null | undefined} reads
 * @param {Gate} gate
 * @param {{lifts?: boolean}} [o]
 * @returns {{key: string, label: string}[]}
 */
export function unreadOf(reads, gate, { lifts = false } = {}) {
  if (!reads || !gate) return [];
  return READS.filter((r) => r.asked(gate, { lifts }) && (r.failed ? r.failed(reads) : reads[r.key] == null))
    .map(({ key, label }) => ({ key, label }));
}

/**
 * The card's count for one fixture.
 *
 * `open` is the number of feed cards this reader has not marked seen (the
 * drawer's own number). `unread` is every read that failed. `line` is
 * "N to resolve", or "Nothing to resolve" only when nothing is open AND every
 * read answered: zero blockers and a failed read never read the same.
 *
 * @param {{open: number, reads?: Record<string, any> | null, gate: Gate, lifts?: boolean}} o
 * @returns {{open: number, unread: {key: string, label: string, text: string}[], line: string, clear: boolean}}
 */
export function countOf({ open, reads = null, gate, lifts = false }) {
  const unread = unreadOf(reads, gate, { lifts }).map((r) => ({ ...r, text: couldNotRead(r.label) }));
  const clear = open === 0 && unread.length === 0;
  return { open, unread, clear, line: clear ? "Nothing to resolve" : `${open} to resolve` };
}

// ════════════════════════════════════════════════════════════════════════
//  PHASE A1 — the queue over what exists (design §2, §3.2, §3.3, §5)
// ════════════════════════════════════════════════════════════════════════
//
// A row is a fact the data can prove, with an owner, a clock and one door
// (§2.1). It is re-derived from its source every time the queue is opened and
// nobody closes it: it leaves when the fact changes. Nothing is ranked, scored
// or marked done, and there is no "Seen" here (D7): a school-wide blocker is
// open until its fact changes.

const HOUR = 3600e3;

/**
 * @typedef {object} Deadline
 * @property {string} clock   which of the queue's clocks: "answers" | "sheet" | "firstBall" | "bus" | "record"
 * @property {number | null} at   ms, or null for a record's own date that carries none
 * @property {boolean} due    has the clock run out
 * @property {string} words   "by Thu 09:00" or "was due Thu 09:00"
 */
/**
 * @typedef {object} Row
 * @property {string} id
 * @property {string} rule        "S7" | "S3" | "S6" | "S1" | "O4" | "S10" | "S9" | "O5" | "O1" | "O2" | "O3" | "O6" | "O7" | "O8" | "read"
 * @property {"open" | "info" | "could_not_read"} state   a failed read is a row that says so (I08); `info` is drawn and counted as none
 * @property {string} fact        one sentence in the source's own words, with its count
 * @property {number} count
 * @property {string | null} source   the read it came from, in words
 * @property {string | null} owner    a role word on the side, or "the office"
 * @property {Deadline | null} deadline
 * @property {string | null} age      "oldest 4 days" where the record has no deadline
 * @property {{kind: string, label: string, matchId?: string, team?: string | null, school?: string, requestId?: string | null} | null} action   exactly one door
 * @property {any[] | null} [items]   an adult's own clearance rows, for the register row only
 * @property {string} [read]      for a failed read: which
 * @property {string | null} [error]
 */

// ── The queue's clock (design §2.4, D3) ─────────────────────────────────
/**
 * Constants, said on the screen as "the queue's clock", never "the school's
 * rule": a school-set deadline is a `school_setting` row and a paste (D3).
 * `hours` before the fixture's `starts_at`; the bus is the trip's own
 * `depart_at`, else the first ball. Requests and claims have none: the office
 * decides its own pace, and their age is shown instead. A clearance has its
 * record's own date.
 */
export const CLOCK = Object.freeze({
  answers:   Object.freeze({ hours: 48 }),               // S7, S3 (the feed's own "soon", cockpit.js isSoon)
  sheet:     Object.freeze({ hours: 24 }),               // S6: a side is named the day before
  firstBall: Object.freeze({ hours: 0 }),                // O4, S10, O5
  bus:       Object.freeze({ hours: 0, trip: true }),    // S1: the trip's depart_at, else the first ball
});


const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sa = (/** @type {number} */ ms) => new Date(ms + 2 * HOUR);
/** "09:00" on the SA clock. @param {number} ms */
export const clockTime = (ms) => sa(ms).toISOString().slice(11, 16);
/** "Sat 10 Oct". @param {number} ms */
export const dayWords = (ms) => `${DAY_NAMES[sa(ms).getUTCDay()]} ${sa(ms).getUTCDate()} ${MONTH_NAMES[sa(ms).getUTCMonth()]}`;
const whenWords = (/** @type {number} */ ms) => `${DAY_NAMES[sa(ms).getUTCDay()]} ${clockTime(ms)}`;

/**
 * When a clock runs out for this fixture, in ms, or null (no start on record).
 * @param {keyof typeof CLOCK} clock  @param {any} match  @param {any[] | null} [trips]  @param {string | null} [school]
 * @returns {{clock: string, at: number} | null}
 */
export function deadlineAt(clock, match, trips = null, school = null) {
  const c = /** @type {{hours: number, trip?: boolean} | undefined} */ (CLOCK[clock]);
  const t = startMs(match);
  if (!c || t == null) return null;
  if (c.trip) {
    const left = Date.parse(busOf(trips, school ?? "")?.departAt ?? "");
    if (Number.isFinite(left)) return { clock: "bus", at: left };
    return { clock: "firstBall", at: t };
  }
  return { clock, at: t - c.hours * HOUR };
}

/** Has the clock run out: true AT the threshold and false one millisecond short. @param {number | null} at @param {number} now */
export const isDue = (at, now) => at != null && now >= at;

/**
 * "before the toss (09:00)": a fixture's deadline once its clock has run out (DESIGN_DIRECTION question 8, decided
 * 19 Nov: "a deadline already past shows 'before the toss'", never "overdue" and never in red). The time is the
 * fixture's start, with its day when that is not today. @param {number} start @param {number} now
 */
export const tossWords = (start, now) => `before the toss (${saDay(start) === saDay(now) ? clockTime(start) : whenWords(start)})`;

/**
 * A row's deadline in words: "by Thu 09:00" while the queue's clock runs, and once it has run out, while the
 * fixture is still to come, "before the toss (…)". `due` still says the clock ran out.
 * @param {{clock: string, at: number} | null} d @param {number} now @param {number | null} [start] the fixture's start, ms
 * @returns {Deadline | null}
 */
function deadlineOf(d, now, start = null) {
  if (!d) return null;
  const due = isDue(d.at, now);
  if (due && start != null) return { clock: d.clock, at: d.at, due, words: tossWords(start, now) };
  const what = d.clock === "firstBall" ? `first ball (${whenWords(d.at)})` : d.clock === "bus" ? `the bus's departure (${whenWords(d.at)})` : whenWords(d.at);
  return { clock: d.clock, at: d.at, due, words: `${due ? "was due" : "by"} ${what}` };
}

/** "today", "1 day", "4 days": whole days since an instant. @param {string | number | null | undefined} when @param {number} now */
export function ageWords(when, now) {
  const t = typeof when === "number" ? when : Date.parse(String(when ?? ""));
  if (!Number.isFinite(t)) return null;
  const d = Math.floor((now - t) / (24 * HOUR));
  return d <= 0 ? "today" : d === 1 ? "1 day" : `${d} days`;
}
const oldestOf = (/** @type {(string | null | undefined)[]} */ isos) =>
  isos.map((s) => Date.parse(String(s ?? ""))).filter(Number.isFinite).sort((a, b) => a - b)[0] ?? null;

// ── Owners, derived from the capability that can change the fact (§2.2) ──
const ROLE_WORD = /** @type {Record<string, string>} */ ({ coach: "coach", assistantcoach: "assistant coach", teammanager: "team manager" });
/** Everything that is not a side's: the school's office (the holders of a school-scoped capability). */
export const OFFICE = "the office";
const ORGANISER = "the competition's organiser";
/** Whoever books the school's buses (transport.manage): the coordinator, or the office. */
const BUSES = "the transport coordinator or the office";

/**
 * The side's staff who hold what the rule needs, said as role words:
 * "the U15A coach or team manager". Derived from the rule's own capabilities
 * (signals.js RULES) over the team-scoped roles in roles.mjs; never typed per row.
 * @param {keyof typeof RULES} rule  @param {string | null} team
 */
export function sideOwner(rule, team) {
  const caps = RULES[rule].via;
  const words = TEAM_SCOPED_ROLES.filter((r) => caps.every((c) => roleGrants(r, c))).map((r) => ROLE_WORD[r] ?? r);
  if (!words.length) return OFFICE;
  const list = words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}` : words[0];
  return `the ${team ? `${team} ` : ""}${list}`;
}

/** Where each row comes from, as a teacher would say it ("from the boys' answers"), for ADR 0001's "why am I seeing this". */
export const SOURCE = Object.freeze({
  readiness: "the boys' answers", squad: "the team sheet", trips: "the bus booking", duties: "the duties",
  conditions: "the playing conditions", weather: "the weather",
  requests: "the requests to join", claims: "the sign-ins", register: "the clearance register",
  pupils: "the pupils' accounts", parentLinks: "the parent links",
});

// ── Who enters (§1.1) ───────────────────────────────────────────────────
/**
 * The capabilities that open the school-wide screen beside the cockpit's own
 * entry. `fixture.read` alone is NOT a door: a scorer, an official and a
 * spectator hold it and are not readers (§1, "Not readers"), so the fixture
 * groups need it as well as one of these.
 */
export const OFFICE_CAPS = Object.freeze(["clearance.read", "user.role.assign", "user.invite", "guardian.link.manage", "transport.lift.oversee"]);

/** Does this role read fixtures on the queue: fixture.read, and the cockpit's entry or an office capability. @param {string} role */
export const entersQueue = (role) => !SUBJECT_SCOPED_ROLES.includes(role) && roleGrants(role, "fixture.read")
  && (entersAs(role) || OFFICE_CAPS.some((c) => roleGrants(role, c)));

/**
 * Is this person a reader of the school-wide screen at all: one assignment
 * that names a school and no person or single fixture, held in a role that
 * reads fixtures on the queue or holds an office capability. A coach with a
 * side that has nothing in the week is a reader with nothing to read; a
 * scorer, a parent and a pupil are not readers.
 * @param {Parameters<typeof cockpitGate>[0]} assignments
 */
export function isQueueReader(assignments) {
  return (assignments ?? []).some((/** @type {any} */ a) => !!a?.role && !!a.school && !a.fixture && (a.subjects?.length ?? 0) === 0
    && (entersQueue(a.role) || OFFICE_CAPS.some((c) => roleGrants(a.role, c))))
    || resultsReader(assignments);
}

/**
 * Does this person stand behind results (OFFICIAL_RESULT §3: the organiser's
 * home, the director's To-resolve)? One assignment granting result.confirm
 * that names no person and no single fixture — a league's organiser may be
 * appointed with no school at all. Layout, not authority: the read is
 * decided again by db/114's results_to_confirm().
 * @param {Parameters<typeof cockpitGate>[0]} assignments
 */
export function resultsReader(assignments) {
  return (assignments ?? []).some((/** @type {any} */ a) => !!a?.role && !a.fixture && (a.subjects?.length ?? 0) === 0
    && roleGrants(a.role, "result.confirm"));
}

/**
 * The matches whose day has gone by with no result (lib/matchDay.js), for whoever may put each right: he may score
 * it, or give it a new date or call it off. The latest first; one row each, by itself until the record says what
 * happened. A match among the results to confirm (`shown`) has its row there. Sides and a day only: no child.
 * @param {{matches: any[] | null | undefined, assignments: any[] | null | undefined, now: number, shown?: Set<string>}} o
 * @returns {{rows: Row[], unread: Row[], open: number, failed: number}}
 */
export function pastRows({ matches, assignments, now, shown = new Set() }) {
  const out = (matches ?? []).filter((m) => m?.id && !shown.has(String(m.id)) && pastOf(m, now)
      && (mayEnterScoring(assignments, m, now) || mayChangeFixture(assignments, m, now)))
    .sort((a, b) => String(b.startsAt ?? b.date ?? "").localeCompare(String(a.startsAt ?? a.date ?? "")))
    .map((m) => mk({ id: `past:${m.id}`, rule: "P1", fact: `${PAST_WORDS[/** @type {"unfinished" | "unscored"} */ (pastOf(m, now))].state} · ${sidesLine(m)} · ${humanDate(dayOfMatch(m))}`,
      source: "the fixtures", owner: "you", action: { kind: "putright", label: "Put it right", matchId: m.id } }));
  return { rows: out, unread: [], open: out.length, failed: 0 };
}

/** What a blocked result waits on, said on its row (D6). */
const RESULT_BLOCK = Object.freeze({
  innings_unsealed: "the scorer has not closed an innings yet",
  amendment_pending: "a correction is awaiting approval",
  ball_held: "the scorers' books are still to be settled",
  you_wrote_this_log: "your hand is on its scorecard, so somebody else confirms it",
});

/** db/182 (Kameel, 2 Dec 2026): 48 hours after the finish, unacknowledged, the row says so first. */
const pendingWords = (/** @type {any} */ r) => (r.pendingSince ? "Pending · " : "");

/**
 * The results rows: one per match, oldest first, each with its door to the
 * fixture. Counts and sides only — no child, no note, no person (§5).
 * `rows` is the read's answer, `null` a read that failed.
 * @param {{rows: any[] | null, now: number, error?: string | null}} o
 * @returns {{rows: Row[], unread: Row[], open: number, failed: number}}
 */
export function resultRows({ rows, now, error = null }) {
  if (rows == null) {
    return { rows: [], unread: [unreadRow("results:read", "results", "the results to confirm", error)], open: 0, failed: 1 };
  }
  /** @type {Row[]} */
  const out = rows.map((r) => {
    const sides = `${r.home} v ${r.away}`;
    const at = Date.parse(r.startsAt);
    const ago = Number.isFinite(at) ? ageWords(at, now) : null;
    if (r.kind === "review") {
      const closes = r.windowClosesAt ? Date.parse(r.windowClosesAt) : null;
      return mk({ id: `result:${r.matchId}`, rule: "R3", count: 1, fact: `Under review · ${sides}`,
        source: "the results to confirm", owner: r.competitionId ? "the organiser" : "the school",
        deadline: closes != null ? { clock: "record", at: closes, due: closes < now, words: `${closes < now ? "window closed" : "window closes"} ${dayWords(closes)}` } : null,
        action: { kind: "result", label: "Settle it", matchId: r.matchId } });
    }
    // The umpire settles the scorers' books: the row says whose turn it is, and it is not the reader's.
    const umpires = r.kind === "blocked" && r.umpireSettles === true;
    const owner = umpires ? "the umpire" : "you";
    const waits = umpires ? "the umpire settles the scorers' books first" : r.kind === "blocked" ? RESULT_BLOCK[/** @type {keyof typeof RESULT_BLOCK} */ (r.blockedBy)] ?? "not yet confirmable" : null;
    // db/182: the umpire confirmed it; the reader acknowledges or queries it.
    const pend = Date.parse(r.pendingSince ?? "");
    const deadline = Number.isFinite(pend) ? { clock: "record", at: pend, due: pend <= now, words: "48 hours passed" } : null;
    if (r.kind === "acknowledge" || (r.kind === "blocked" && r.umpireConfirmedAt)) {
      return mk({ id: `result:${r.matchId}`, rule: r.kind === "blocked" ? "R2" : "R1", count: 1,
        fact: `${pendingWords(r)}Result to acknowledge · ${sides} · confirmed by the umpire${r.umpireAlso ? ` (${r.umpireAlso})` : ""}${waits ? ` · ${waits}` : ""}`,
        source: "the results to confirm", owner, age: ago ? `played ${ago === "today" ? "today" : `${ago} ago`}` : null, deadline,
        action: { kind: "result", label: r.kind === "blocked" ? "Open the fixture" : "Acknowledge or query", matchId: r.matchId } });
    }
    return mk({ id: `result:${r.matchId}`, rule: r.kind === "blocked" ? "R2" : "R1", count: 1, deadline,
      fact: `${pendingWords(r)}Result to confirm · ${sides}${waits ? ` · ${waits}` : ""}`,
      source: "the results to confirm", owner, age: ago ? `played ${ago === "today" ? "today" : `${ago} ago`}` : null,
      action: { kind: "result", label: r.kind === "blocked" ? "Open the fixture" : "Confirm", matchId: r.matchId } });
  });
  return { rows: out, unread: [], open: out.length, failed: 0 };
}

/**
 * The gate for one fixture on the school-wide screen: cockpitGate's own rule
 * with the queue's entry. One assignment, never a union (ADR 0001), school- or
 * team-scoped, never one that names a person or a single fixture; the one
 * granting the most panels, the first on a tie. Layout, not authority: every
 * read behind it is decided again by the database.
 * @param {Parameters<typeof cockpitGate>[0]} assignments  @param {any} match
 */
export function queueGate(assignments, match) {
  if (!match?.id) return null;
  /** @type {ReturnType<typeof cockpitGate>} */
  let best = null;
  let bestN = -1;
  for (const a of assignments ?? []) {
    if (!a?.role || !a.school || !entersQueue(a.role)) continue;
    if ((a.subjects?.length ?? 0) > 0) continue;
    if (a.fixture && a.fixture !== match.id) continue;
    const end = endCovered(a, match);
    if (!end) continue;
    const panels = panelsOf(a.role);
    const n = Object.values(panels).filter(Boolean).length;
    if (n > bestN) {
      bestN = n;
      best = { end, role: a.role, school: a.school, team: a.team ?? null, teamCode: (end === "home" ? match.homeTeam : match.awayTeamCode) ?? null, panels };
    }
  }
  return best;
}

/**
 * The fixtures the school-wide screen draws: seven days of them (D5) in
 * `starts_at` order, and the upcoming ones after that, which fold under
 * "Later" and are read on a tap. A fixture called off inside the window is
 * drawn too (O5's first clause); one already played or live is not.
 * @param {any[] | null | undefined} matches  @param {Parameters<typeof cockpitGate>[0]} assignments  @param {number} now
 * @param {{days?: number}} [o]
 * @returns {{inWindow: Pick[], later: Pick[]}}
 */
export function chooseSchoolFixtures(matches, assignments, now, { days = WINDOW_DAYS } = {}) {
  /** @type {Pick[]} */ const inWindow = [];
  /** @type {Pick[]} */ const later = [];
  for (const match of matches ?? []) {
    const t = startMs(match);
    if (t == null || t <= now - 6 * HOUR) continue;
    const off = match.calledOff === true;
    if (match.status !== "upcoming" && !off) continue;
    const gate = queueGate(assignments, match);
    if (!gate) continue;
    if (t - now <= days * 24 * HOUR) inWindow.push({ match, gate });
    else if (!off) later.push({ match, gate });
  }
  const byStart = (/** @type {Pick} */ a, /** @type {Pick} */ b) => (startMs(a.match) ?? 0) - (startMs(b.match) ?? 0) || String(a.match.id).localeCompare(String(b.match.id));
  return { inWindow: inWindow.sort(byStart), later: later.sort(byStart) };
}

// ── One fixture's rows ──────────────────────────────────────────────────
/** The other arms of the duties read: a trip, the pitch report, the sheet, the scoring session. None of them is somebody appointed. */
const NOT_AN_APPOINTMENT = new Set(["transport", "ground", "squad", "scoring"]);

/** The reads the school-wide screen makes of a fixture: the cockpit's, less the bowlers' week, the notices and the lift exceptions. */
const QUEUE_READ_KEYS = new Set(["squad", "readiness", "trips", "lifts", "duties", "conditions", "weatherRows"]);

/** "U15A v Kearsney": our side first, as the match-day card names it. @param {any} match @param {{end: "home" | "away"}} gate */
export function fixtureLabel(match, gate) {
  const s = sidesOf(match);
  return gate.end === "home" ? `${s.home.full} v ${s.away.full}` : `${s.away.full} v ${s.home.full}`;
}

const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many = `${one}s`) => (n === 1 ? one : many);

/** @param {Partial<Row> & {id: string, rule: string, fact: string}} o @returns {Row} */
const mk = (o) => ({ state: "open", count: 1, source: null, owner: null, deadline: null, age: null, action: null, ...o });

/** A failed read, as a row: its name and, where the read said one, its error. @param {string} id @param {string} key @param {string} label @param {string | null} [error] @param {string} [school] */
function unreadRow(id, key, label, error = null, school) {
  return /** @type {Row} */ ({ id, rule: "read", state: "could_not_read", read: key, error, count: 1,
    fact: keptWords(label, error) ?? `${couldNotRead(label)}${error ? ` (${error})` : ""}`, source: null, owner: null, deadline: null, age: null,
    action: { kind: "retry", label: "Try again", ...(school ? { school } : {}) } });
}

/**
 * One fixture's rows for the school-wide screen, in the fixed order of §2.5
 * (S7, S3, S6, S1, O8, S8 as O4, S10, S9, then O5). Every school row is a COUNT:
 * it carries no child's name and no id of one (§5, D8), only what the side
 * read, the sheet, the bus, the duties and the conditions say in numbers; a
 * name is one tap deeper, inside the fixture his gate admits. Reads are the
 * cockpit's own and `null` is a read that failed (I08).
 *
 * @param {{match: any, gate: Gate, reads: Record<string, any> | null | undefined, now: number, errors?: Record<string, string | null>}} o
 * @returns {{id: string, label: string, start: number | null, team: string | null, school: string | null, end: "home" | "away", mayStatus: boolean, calledOff: boolean, loading: boolean,
 *   dutyKeys: string[] | null, rows: Row[], unread: Row[], open: number, failed: number, clear: boolean, line: string}}
 */
export function fixtureRows({ match, gate, reads, now, errors = {} }) {
  const id = String(match.id);
  const base = { id, label: fixtureLabel(match, gate), start: startMs(match), team: gate.teamCode ?? null, school: gate.school ?? null, end: gate.end, mayStatus: !!gate.panels.status, calledOff: match.calledOff === true, groundId: match.groundId ?? null,
    // Which duties have somebody on record (the duties read, as the fixture's own roster counts them), or null if it was not read or did not answer.
    dutyKeys: /** @type {string[] | null} */ (reads?.duties ? [...new Set(reads.duties.map((/** @type {any} */ r) => String(r.duty)))] : null) };
  if (!reads) return { ...base, loading: true, rows: [], unread: [], open: 0, failed: 0, clear: false, line: "Reading…" };

  const p = gate.panels;
  const team = gate.teamCode ?? null;
  const go = (/** @type {string} */ kind, /** @type {string} */ label) => ({ kind, label, matchId: id });
  const lifts = isMatchDay(match, now);
  /** @type {Row[]} */ const rows = [];

  const readiness = reads.readiness ?? null;
  const mine = readiness ? readiness.filter((/** @type {any} */ r) => r.team == null || team == null || r.team === team) : null;

  if (base.calledOff) {
    // O5, first clause: called off with work still on record.
    // The duties read also carries the trip, the pitch report, the sheet and the scoring session as rows of their own: only an appointment is a duty.
    const duties = (reads.duties ?? []).filter((/** @type {any} */ r) => !NOT_AN_APPOINTMENT.has(r.duty)).length;
    const bus = busOf(reads.trips ?? [], gate.school)?.vehicles ?? 0;
    if (duties || bus) {
      rows.push(mk({ id: `${id}:O5`, rule: "O5", count: duties + bus,
        fact: `Called off: ${[duties ? `${duties} ${plural(duties, "duty", "duties")}` : null, bus ? `${bus} ${plural(bus, "bus", "buses")}` : null].filter(Boolean).join(" and ")} still on record`,
        source: SOURCE.duties, owner: OFFICE, deadline: deadlineOf(deadlineAt("firstBall", match), now, base.start), action: go("fixture", "Open the fixture") }));
    }
  } else {
    // S7 · answers: the count of those who have not answered, never a name.
    if (p.side && mine && isSoon(match, now)) {
      // The one set (cockpit.js unanswered): the card's foot says the same number "to chase".
      const none = unanswered(readiness, team).length;
      if (none) rows.push(mk({ id: `${id}:S7`, rule: "S7", count: none, fact: `${none} ${none === 1 ? "has" : "have"} not answered`,
        source: SOURCE.readiness, owner: sideOwner("S7", team), deadline: deadlineOf(deadlineAt("answers", match), now, base.start), action: { ...go("answers", "Open the answers"), team } }));
    }
    // S3 · on the sheet but may not play: counted by state (the physio's tier only for a reader who holds it).
    if (p.select && p.side && readiness) {
      const restricted = onSheetAs(readiness, gate.end, { status: p.status }, "restricted").length;
      const out = onSheetAs(readiness, gate.end, { status: p.status }, "unavailable").length;
      const when = deadlineOf(deadlineAt("answers", match), now, base.start);
      if (restricted) rows.push(mk({ id: `${id}:S3:restricted`, rule: "S3", count: restricted, fact: `${restricted} restricted ${plural(restricted, "boy")} on the sheet`,
        source: SOURCE.readiness, owner: sideOwner("S3", team), deadline: when, action: go("side", "Open the side") }));
      if (out) rows.push(mk({ id: `${id}:S3:unavailable`, rule: "S3", count: out, fact: `${out} marked unavailable on the sheet`,
        source: SOURCE.readiness, owner: sideOwner("S3", team), deadline: when, action: go("side", "Open the side") }));
    }
    // S6 · the sheet is thin.
    if (p.select && reads.squad && isSoon(match, now)) {
      const n = reads.squad.filter((/** @type {any} */ r) => r.side === gate.end && !r.twelfth).length;
      if (n < SIDE) rows.push(mk({ id: `${id}:S6`, rule: "S6", count: n, fact: n === 0 ? "The sheet is empty" : `${n} named · a side needs ${SIDE}`,
        source: SOURCE.squad, owner: sideOwner("S6", team), deadline: deadlineOf(deadlineAt("sheet", match), now, base.start), action: go("pick", "Pick the side") }));
    }
    // The signals' own rules run over the same reads for S1, S8, S9 and S10: their words, their gates.
    const weather = reads.weatherRows ? reads.weatherRows.find((/** @type {any} */ w) => w.matchId === match.id) ?? null : null;
    // The bus (Kameel, 25 Nov: one fact on Today and To resolve before the match day): the lifts are read only on
    // the match day, so before it the bus row says "lifts not counted" to everyone, a lift holder included, rather
    // than staying silent for him until a read nobody made.
    const s1Gate = lifts ? gate : { ...gate, panels: { ...p, lifts: false } };
    const ctx = /** @type {any} */ ({ now, match, gate: s1Gate, squad: reads.squad ?? null, readiness, workload: null, spells: null, trips: reads.trips ?? null,
      lifts: reads.lifts != null ? liftCounts(reads.lifts, now) : null, liftExceptions: null, weather, duties: reads.duties ?? null,
      conditions: reads.conditions ?? { state: "failed", cap: null, freeHit: null }, notices: null, matchups: null, fielding: [], capFor: null });
    for (const c of ruleS1(ctx)) rows.push(mk({ id: `${id}:S1`, rule: "S1", count: c.count, fact: c.lines[0], source: SOURCE.trips, owner: sideOwner("S1", team),
      deadline: deadlineOf(deadlineAt("bus", match, reads.trips, gate.school), now, base.start), action: go("bus", "Open the bus") }));
    // O8 · the bus does not fit the start (lib/busFit.js): it leaves after it, or the match is on another day.
    const wrong = p.bus ? busesWrong(reads.trips, gate.school, base.start) : null;
    if (wrong) rows.push(mk({ id: `${id}:O8`, rule: "O8", count: wrong.count, fact: wrong.fact, source: SOURCE.trips, owner: BUSES,
      deadline: deadlineOf(deadlineAt("firstBall", match), now, base.start), action: go("bus", "Open the bus") }));
    for (const c of ruleS8(ctx)) rows.push(mk({ id: `${id}:${c.base}`, rule: "O4", count: 1, fact: c.lines[0], source: SOURCE.duties, owner: OFFICE,
      deadline: deadlineOf(deadlineAt("firstBall", match), now, base.start), action: go("duties", "Open the duties") }));
    // A friendly has no competition, so no organiser and no conditions anybody could set: nothing to resolve.
    if (match.competitionId) for (const c of ruleS10(ctx)) rows.push(mk({ id: `${id}:S10`, rule: "S10", count: 1, fact: c.lines[0], source: SOURCE.conditions, owner: ORGANISER,
      deadline: deadlineOf(deadlineAt("firstBall", match), now, base.start), action: go("conditions", "Open the conditions") }));
    for (const c of ruleS9(ctx)) rows.push(mk({ id: `${id}:S9`, rule: "S9", state: "info", count: 0, fact: c.lines.join(" · "), source: SOURCE.weather }));
    // O5 · the fixture moved: the only on-record trace is the answers asked again (the amend route writes no `amended_at`, phase B).
    if (p.side && mine) {
      const again = mine.filter((/** @type {any} */ r) => r.declaredStatus === "needs_reconfirming").length;
      if (again) rows.push(mk({ id: `${id}:O5`, rule: "O5", count: again, fact: `Moved: ${again} ${plural(again, "answer")} to ask again`,
        source: SOURCE.readiness, owner: `${OFFICE}; ${sideOwner("S7", team)} for the answers`, deadline: deadlineOf(deadlineAt("firstBall", match), now, base.start), action: go("fixture", "Open the fixture") }));
    }
  }

  // Every read that was asked for and did not answer: a row that says so, never an empty group (I08).
  const keep = base.calledOff ? new Set(["duties", "trips"]) : QUEUE_READ_KEYS;
  const unread = unreadOf(reads, gate, { lifts }).filter((r) => keep.has(r.key))
    .map((r) => unreadRow(`${id}:read:${r.key}`, r.key, r.label, errors[r.key] ?? null));
  const open = rows.filter((r) => r.state === "open").length;
  const clear = open === 0 && unread.length === 0;
  return { ...base, loading: false, rows, unread, open, failed: unread.length, clear, line: clear ? "Nothing to resolve" : `${open} to resolve` };
}

/** @typedef {ReturnType<typeof fixtureRows>} FixtureGroup */

/**
 * Date, then team (§2.5): each day's fixtures in start order, then by team.
 * Nothing is ranked.
 * @param {FixtureGroup[]} groups
 * @returns {{day: string, label: string, groups: FixtureGroup[]}[]}
 */
export function groupByDay(groups) {
  /** @type {Map<string, FixtureGroup[]>} */ const byDay = new Map();
  for (const g of groups) {
    if (g.start == null) continue;
    const day = saDay(g.start);
    byDay.set(day, [...(byDay.get(day) ?? []), g]);
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, gs]) => ({
    day, label: dayWords(/** @type {number} */ (gs[0].start)),
    groups: gs.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || String(a.team).localeCompare(String(b.team)) || a.id.localeCompare(b.id)),
  }));
}

// ── The office list (§2.3, §3.3) ────────────────────────────────────────
/**
 * The schools where this reader holds a school-scoped assignment (no team, no
 * person, no single fixture) whose role grants an office capability, and which
 * rows each may read. Each row checks its own capability (§1.1); layout, not
 * authority: the reads decide again.
 * @param {Parameters<typeof cockpitGate>[0]} assignments
 * @returns {{school: string, schoolName: string | null, may: {requests: boolean, claims: boolean, register: boolean, lifts: boolean, pupils: boolean}}[]}
 */
export function officeReader(assignments) {
  /** @type {Map<string, {school: string, schoolName: string | null, may: {requests: boolean, claims: boolean, register: boolean, lifts: boolean, pupils: boolean}}>} */
  const bySchool = new Map();
  for (const a of /** @type {any[]} */ (assignments ?? [])) {
    if (!a?.role || !a.school || a.team != null || a.fixture || (a.subjects?.length ?? 0) > 0 || SUBJECT_SCOPED_ROLES.includes(a.role)) continue;
    const may = { requests: roleGrants(a.role, "user.role.assign"), claims: roleGrants(a.role, "user.invite") || roleGrants(a.role, "guardian.signin.confirm"),
      register: roleGrants(a.role, "clearance.read"), lifts: roleGrants(a.role, "transport.lift.oversee"),
      // db/176: a pupil's account waiting for the office to open it (the claims' readers, R4).
      pupils: roleGrants(a.role, "guardian.link.manage") };
    if (!Object.values(may).some(Boolean)) continue;
    const had = bySchool.get(a.school);
    bySchool.set(a.school, { school: a.school, schoolName: a.schoolName ?? had?.schoolName ?? null,
      may: { requests: !!had?.may.requests || may.requests, claims: !!had?.may.claims || may.claims, register: !!had?.may.register || may.register,
             lifts: !!had?.may.lifts || may.lifts, pupils: !!had?.may.pupils || may.pupils } });
  }
  return [...bySchool.values()];
}

/** The statuses the register gives a gap, worst first (db/08's clearance_status). */
const GAPS = Object.freeze(["missing", "expired", "revoked", "expiring"]);

/**
 * O1, O2 and O3 for one school. `requests` is the `role_requests` read
 * (adapted), `claims` the raw `sign_in_claims` rows, `register` the adapted
 * `clearance_register`; `null` is a read that failed, and a read the reader's
 * capability does not cover is never asked for, so it is not a failure.
 *
 * O1 counts a request that was asked before the email was verified (db/84)
 * beside the others and never drops one for it. Age is shown where a record
 * carries no deadline (O1, O2); O3 runs on the record's own date. The register
 * row carries the adults' own rows (`items`): the register names adults, never
 * children; nothing here reads a name.
 *
 * `pupils` is pupil_accounts_waiting()'s count for the school (db/176): the
 * pupils whose guardian's yes is in force and whose account waits for the
 * office to open it. A count; the claims list names them, a tap deeper.
 *
 * `parentLinks` is parent_links_waiting()'s one row (db/216): on a Friday (the
 * server's, in South Africa) the principal is asked to read the parent links
 * nobody has read, however old, while one is left. It counts nothing and names nobody.
 *
 * @param {{school: string, may: {requests: boolean, claims: boolean, register: boolean, pupils?: boolean}, requests?: any[] | null, claims?: any[] | null, register?: any[] | null, pupils?: number | null, parentLinks?: { unread?: boolean, friday?: boolean, principal?: boolean, may_sign?: boolean } | null, now: number, errors?: Record<string, string | null>}} o
 * @returns {{rows: Row[], unread: Row[], open: number, failed: number}}
 */
export function officeRows({ school, may, requests = [], claims = [], register = [], pupils = 0, parentLinks = {}, now, errors = {} }) {
  /** @type {Row[]} */ const rows = [];
  /** @type {Row[]} */ const unread = [];
  const here = (/** @type {any} */ r) => r.school == null || r.school === school;

  if (may.requests) {
    if (requests == null) unread.push(unreadRow(`office:${school}:read:requests`, "requests", "the requests", errors.requests ?? null, school));
    else {
      const all = requests.filter((r) => r.state === "pending" && r.decidable === true && here(r));
      // "A parent is waiting" (EXPERIENCE_PASS §1.10, Slice 6): a parent asking to be linked to a child is its own
      // row, the office's first, and lands on the oldest such request. A count; the child is a tap deeper.
      const parents = all.filter((r) => r.role === "guardian");
      if (parents.length) {
        const oldest = [...parents].sort((a, b) => String(a.requestedAt ?? "").localeCompare(String(b.requestedAt ?? "")))[0];
        rows.push(mk({ id: `office:${school}:O1P`, rule: "O1", count: parents.length,
          fact: parents.length === 1 ? "A parent is waiting" : `${parents.length} parents are waiting`,
          source: SOURCE.requests, owner: OFFICE, age: `oldest ${ageWords(oldestOf(parents.map((r) => r.requestedAt)) ?? now, now)}`,
          action: { kind: "requests", label: "Decide", school, requestId: oldest?.id ?? null } }));
      }
      const waiting = all.filter((r) => r.role !== "guardian");
      const unverified = waiting.filter((r) => r.askedUnverified === true).length;
      if (waiting.length) rows.push(mk({ id: `office:${school}:O1`, rule: "O1", count: waiting.length,
        fact: `${waiting.length} ${plural(waiting.length, "request")} waiting${unverified ? ` · ${unverified} asked before the email was verified` : ""}`,
        source: SOURCE.requests, owner: OFFICE, age: `oldest ${ageWords(oldestOf(waiting.map((r) => r.requestedAt)) ?? now, now)}`,
        action: { kind: "requests", label: "Decide", school } }));
    }
  }
  if (may.claims) {
    if (claims == null) unread.push(unreadRow(`office:${school}:read:claims`, "claims", "the sign-ins", errors.claims ?? null, school));
    else {
      // One this reader may not answer (she listed the parent, or is family) is somebody else's row (db/215).
      const waiting = claims.filter((c) => (c.school_id == null || c.school_id === school) && !c.withheld);
      if (waiting.length) rows.push(mk({ id: `office:${school}:O2`, rule: "O2", count: waiting.length,
        fact: `${waiting.length} Google ${plural(waiting.length, "sign-in")} ${waiting.length === 1 ? "matches" : "match"} an enrolled account`,
        source: SOURCE.claims, owner: OFFICE, age: `oldest ${ageWords(oldestOf(waiting.map((c) => c.requested_at)) ?? now, now)}`,
        action: { kind: "claims", label: "Confirm", school } }));
    }
  }
  if (may.pupils) {
    if (pupils == null) unread.push(unreadRow(`office:${school}:read:pupils`, "pupils", "the pupil claims", errors.pupils ?? null, school));
    else if (pupils > 0) rows.push(mk({ id: `office:${school}:O2Y`, rule: "O2", count: pupils,
      fact: pupils === 1 ? "A pupil's account waits for you to open it" : `${pupils} pupils' accounts wait for you to open them`,
      source: SOURCE.pupils, owner: OFFICE, action: { kind: "pupils", label: "Open", school } }));
  }
  if (may.pupils) {
    if (parentLinks == null) unread.push(unreadRow(`office:${school}:read:parentlinks`, "parentLinks", "the parent links to read", errors.parentLinks ?? null, school));
    else if (parentLinks.friday && parentLinks.unread && parentLinks.principal && parentLinks.may_sign) rows.push(mk({ id: `office:${school}:O2L`, rule: "O7", count: 1,
      fact: "Parent links are waiting for you to read them",
      source: SOURCE.parentLinks, owner: "the principal", action: { kind: "parentlinks", label: "Read them", school } }));
  }
  if (may.register) {
    if (register == null) unread.push(unreadRow(`office:${school}:read:register`, "register", "the clearance register", errors.register ?? null, school));
    else {
      const gaps = register.filter((r) => GAPS.includes(r.status) && here(r));
      // One entry for each adult: the worst gap he has, and the earliest date among them.
      const worst = new Map();
      for (const r of gaps) {
        const k = r.personId ?? r.id;
        const had = worst.get(k);
        const rank = GAPS.indexOf(r.status);
        if (!had || rank < GAPS.indexOf(had.status) || (rank === GAPS.indexOf(had.status) && String(r.expiresOn ?? "9") < String(had.expiresOn ?? "9"))) worst.set(k, r);
      }
      const items = [...worst.values()].sort((a, b) => GAPS.indexOf(a.status) - GAPS.indexOf(b.status) || String(a.expiresOn ?? "9").localeCompare(String(b.expiresOn ?? "9")));
      if (items.length) {
        const n = (/** @type {string} */ s) => items.filter((r) => r.status === s).length;
        const parts = GAPS.map((s) => (n(s) ? `${n(s)} ${s}` : null)).filter(Boolean);
        // The earliest date on ANY gap, not only the worst one: an adult who is missing one check and expired in another is due from the expiry.
        const dated = gaps.filter((r) => r.expiresOn).sort((a, b) => String(a.expiresOn).localeCompare(String(b.expiresOn)))[0];
        const at = dated ? Date.parse(`${dated.expiresOn}T00:00:00+02:00`) : null;
        rows.push(mk({ id: `office:${school}:O3`, rule: "O3", count: items.length, items,
          fact: `${items.length} ${plural(items.length, "adult")} without a current clearance: ${parts.join(", ")}`,
          source: SOURCE.register, owner: OFFICE,
          deadline: dated && at != null ? { clock: "record", at, due: at < now, words: `${at < now ? "expired" : "expires"} ${shortDate(dated.expiresOn)}` } : null,
          action: { kind: "register", label: "The register", school } }));
      }
    }
  }
  return { rows, unread, open: rows.length, failed: unread.length };
}

/**
 * O6 on a tap: the lift exceptions the office asked for, in S4b's own five
 * sentences (signals.js ruleS4b), by name, to `transport.lift.oversee` only.
 * The read is logged by the database against the children it names, so it is
 * never made on opening the queue (D6).
 * @param {any[] | null} exceptions  GET /api/lifts/exceptions
 * @returns {{rule: "O6", id: string, fact: string, detail: string | null}[]}
 */
export function liftExceptionRows(exceptions) {
  const gate = { end: "home", school: "", teamCode: null, panels: { liftOffice: true } };
  return ruleS4b(/** @type {any} */ ({ gate, liftExceptions: exceptions ?? null }))
    .map((c) => ({ rule: /** @type {"O6"} */ ("O6"), id: c.base, fact: c.lines[0], detail: c.lines[1] ?? null }));
}

// ── The header's three numbers (§3.2) ───────────────────────────────────
/**
 * Open rows, reads that failed, fixtures in the window: always all three. A
 * screen with 0 open and 1 failed says so, never "all clear".
 * @param {FixtureGroup[]} groups  @param {{open: number, failed: number}[]} [offices]
 */
export function headerOf(groups, offices = []) {
  const open = groups.reduce((n, g) => n + g.open, 0) + offices.reduce((n, o) => n + o.open, 0);
  const failed = groups.reduce((n, g) => n + g.failed, 0) + offices.reduce((n, o) => n + o.failed, 0);
  return { open, failed, fixtures: groups.length, loading: groups.filter((g) => g.loading).length };
}

/** "5 open · 1 could not be read · 7 fixtures"; with every read answered, "5 open · 7 fixtures". @param {ReturnType<typeof headerOf>} h */
export const headerWords = (h) => `${h.open} open${h.failed ? ` · ${readsFailed(h.failed)}` : ""} · ${h.fixtures} ${plural(h.fixtures, "fixture")}`;

// ════════════════════════════════════════════════════════════════════════
//  THE COACH'S QUEUE (redesign slice 11; DESIGN_DIRECTION §2.6, §3.3, question 8)
// ════════════════════════════════════════════════════════════════════════
//
// How "Needs you" reads, over the same rows as To resolve: one count, each row
// naming its fixture and carrying one verb, and a deadline already past said as
// "before the toss" (tossWords above). Rows only the office can clear stay off
// a reader's "Needs you" unless he is the office there (question 8, decided
// 19 Nov: "rows only the office can clear stay off his 'Needs you'"); they are
// shown on the fixture as the office's. Layout, not authority: nothing here
// reads, and the rows are To resolve's own.

/** The capabilities, beside the office's own (OFFICE_CAPS), with which one assignment clears an office row. */
const CLEARS_OFFICE_ROWS = Object.freeze([...OFFICE_CAPS, "officiating.assign", "fixture.update"]);

/** A row whose only owner is the office: nobody on record for a duty (O4), a called-off fixture's leftovers (O5). @param {Row} row */
export const officeOnly = (row) => row.owner === OFFICE;

/**
 * Is this reader the office at this school: ONE assignment there that names a school and no team, person or single
 * fixture, in a role that holds an office capability or appoints officials. One assignment, never a union.
 * @param {Parameters<typeof cockpitGate>[0]} assignments  @param {string | null | undefined} school
 */
export function officeAt(assignments, school) {
  if (!school) return false;
  return (assignments ?? []).some((/** @type {any} */ a) => !!a?.role && a.school === school && a.team == null && !a.fixture
    && (a.subjects?.length ?? 0) === 0 && !SUBJECT_SCOPED_ROLES.includes(a.role) && CLEARS_OFFICE_ROWS.some((c) => roleGrants(a.role, c)));
}

/** A row whoever books the buses clears: a bus that does not fit the start (O8). @param {Row} row */
export const busesOnly = (row) => row.owner === BUSES;

/**
 * Is this reader the side's manager: the bus that does not fit is his to chase, though the office changes it.
 * @param {Parameters<typeof cockpitGate>[0]} assignments  @param {Pick<FixtureGroup, "school" | "team">} group
 */
const managesSide = (assignments, group) => (assignments ?? []).some((/** @type {any} */ a) => a?.role === "teammanager" && a.school === group.school
  && (a.team == null || a.team === group.team) && !a.fixture && (a.subjects?.length ?? 0) === 0);

/** A row whose owner is the competition's organiser: no playing conditions set (S10). @param {Row} row */
export const organiserOnly = (row) => row.owner === ORGANISER;

/**
 * Does this reader hold the organiser's right: ONE assignment, naming no person or single fixture, in a role that
 * sets a competition's playing conditions, at this school or at none (a league's organiser). Layout, not authority:
 * the conditions' own write asks competition_conditions_manager() again.
 * @param {Parameters<typeof cockpitGate>[0]} assignments  @param {string | null | undefined} school
 */
export function organiserAt(assignments, school) {
  return (assignments ?? []).some((/** @type {any} */ a) => !!a?.role && !a.fixture && (a.subjects?.length ?? 0) === 0
    && (a.school == null || a.school === school) && roleGrants(a.role, "competition.conditions.manage"));
}

/**
 * One fixture's open rows split for this reader: `mine`, on his "Needs you"; `office`, the rows only the office can
 * clear (question 8, 19 Nov); and `organiser`, the rows only the competition's organiser can (S10; Kameel, 25 Nov).
 * The last two are shown to him on the fixture as the office's and the organiser's, and are his own where he holds
 * that right there. A bus that does not fit the start (O8) is the coordinator's, the office's and the side's
 * manager's; to anybody else on the side it is the office's.
 * @param {Pick<FixtureGroup, "rows" | "school" | "team">} group  @param {Parameters<typeof cockpitGate>[0]} assignments
 * @returns {{mine: Row[], office: Row[], organiser: Row[]}}
 */
export function splitForReader(group, assignments) {
  const open = (group.rows ?? []).filter((r) => r.state === "open");
  const office = officeAt(assignments, group.school) ? [] : open.filter((r) => officeOnly(r) || (busesOnly(r) && !managesSide(assignments, group)));
  const organiser = organiserAt(assignments, group.school) ? [] : open.filter(organiserOnly);
  return { mine: open.filter((r) => !office.includes(r) && !organiser.includes(r)), office, organiser };
}

/**
 * The one verb a fixture row carries on "Needs you" (DESIGN_DIRECTION §3.3: "5 … haven't answered · Chase"), said
 * only where its door lands on the place the verb is done; elsewhere the door's own words stand. Null: no verb.
 * @param {Row} row
 */
export function verbOf(row) {
  switch (row.rule) {
    case "S7": return "Chase";
    case "S3": return row.count === 1 ? "Swap him" : "Swap them";
    case "S6": return "Pick the side";
    case "S1": case "O8": return "Check the bus";
    case "O4": return "Appoint";
    case "S10": return "Set the conditions";
    default: return null;
  }
}

/**
 * The one count, said the same on "Needs you" and on each match-day card: "3 need you", "1 needs you", and
 * "Nothing needs you" only when nothing is open AND every read answered. A failed read is added to the count's
 * line only where it is not said on its own line (`sayFailed`), and only when there is one (DESIGN_DIRECTION §2.4).
 * @param {{open: number, failed?: number, sayFailed?: boolean}} o
 */
export function needsYouWords({ open, failed = 0, sayFailed = true }) {
  if (open === 0 && failed === 0) return "Nothing needs you";
  const base = `${open} ${open === 1 ? "needs" : "need"} you`;
  return failed > 0 && sayFailed ? `${base} · ${readsFailed(failed)}` : base;
}

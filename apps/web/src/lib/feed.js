/**
 * THE NEWSFEED'S ARRANGER (docs/design/NEWSFEED.md, slices 1 to 4).
 *
 * Every first screen draws the same block, "News": what happened and what is
 * coming, in sentences. This module turns rows the reader was ALREADY SENT
 * into those sentences, puts them in the screen's fixed order of lanes, and
 * picks the few that fit. It is pure: no React, no request, no clock of its
 * own, nothing kept.
 *
 * WHAT IT DECIDES: how a row is said, and where. Never who may read it: each
 * read behind a lane decided that at the server before its rows arrived
 * (§3.1). So nothing here can add a row, and a wrong answer here hides or
 * shows a row the reader already holds. `from` on every item names the row it
 * was drawn from, and test/feed.test.mjs holds every item to it.
 *
 * WHAT NEVER APPEARS (§3.4): health, conduct, a concern, a missing consent, a
 * reason, a judgement, anything addressed to one person, and no count of any
 * of them. Two closed lists keep the notices lanes to that: the kinds
 * (FEED_KINDS, @scrbrd/policy/notifications) and, inside a kind, the titles
 * the record itself writes (CHANGES, HONOURS below). A notice whose title is
 * on neither list is work for somebody or is his alone, and stays in Notices.
 *
 * THE LANES (§3.2), by letter: R results, U coming up, C changed, H honours,
 * P posted, L the league, S sponsors, G the ground, T the road, X the
 * platform, O in the open.
 *
 * A CHILD'S BLOCK (slice 3) is arranged from his share of the rows and nobody
 * else's: childRows() below narrows what was sent to one child before a word
 * is written, and everything after it sees only that.
 *
 * @typedef {"R"|"U"|"C"|"H"|"P"|"L"|"S"|"G"|"T"|"X"|"O"} Lane
 * @typedef {{ to: string, match?: string, post?: string, part?: string, competition?: string, session?: string, notice?: string }} Door
 * @typedef {object} Item
 * @property {string} key     one of a kind in the feed
 * @property {Lane} lane
 * @property {{ read: string, id: string }} from  the row it was drawn from
 * @property {string | null} kicker  whose it is, only where the reader has more than one school
 * @property {string | null} word    a match's state, in a word
 * @property {string} text    one sentence
 * @property {string | null} under   a line under it: the answers so far, the bus
 * @property {string | null} age
 * @property {string} by      who wrote it: SCRBRD from a named record, or a desk
 * @property {number | null} at      when it happened, where the row says; what "New" is asked of
 * @property {boolean} fresh  New
 * @property {number} mine    0 his side, 1 his school, 2 neither
 * @property {"week" | "quiet" | "old"} when  this week's; a quiet day's line; older, for the full feed alone
 * @property {Door | null} door
 * @property {string | null} match   the match it is about, where it is about one
 */
import { FEED_KINDS } from "@scrbrd/policy/notifications";
import { boardsOf, leadWords, leagueOf } from "./firstDoors.js";
import { isOff, onGround } from "./groundsDay.js";
import { changeWords, schoolWords, whatWords, whoWords } from "./controlLog.js";
import { atSchool, endOf, isTheirs, noticesFor, termsGated } from "./family.js";
import { humanDate, humanDay } from "./format.js";
import { resultSaidOf } from "./matchCard.js";
import { sidesLine, sidesOf } from "./matchCentre.js";
import { kindOf } from "./matchDay.js";
import { deskOf, kickerOf } from "./newsFeed.js";
import { agoWords } from "./readState.js";
import { saClock, saDate } from "./saTime.js";

const DAY = 864e5;
/** How long an item stands on a first screen, and in the full feed (§5.4). */
export const WEEK_DAYS = 7;
export const FULL_DAYS = 60;

/**
 * The order belongs to the first screen, not to a role (§2.1). `first` is the
 * lane whose items are taken before any other's: the spectator's posts, which
 * his Today led with before (FanNews) and whose matches and results have their
 * own blocks above. `lead`: how many of them, three where it is not said; a
 * keeper's two leave room for a match on his fields that changed.
 * @type {Readonly<Record<string, { order: Lane[], first?: Lane, lead?: number }>>}
 */
export const SCREENS = Object.freeze({
  platform: { order: ["X", "P", "O"] },
  staff:    { order: ["S", "R", "U", "C", "H", "P", "L"] },
  league:   { order: ["L", "R", "C", "P"] },
  fan:      { order: ["R", "U", "C", "P", "L"], first: "P" },
  family:   { order: ["U", "R", "C", "H", "P"] },
  pupil:    { order: ["R", "P", "U", "C", "H"] },
  scorer:   { order: ["R", "C", "P"] },
  driver:   { order: ["T", "P"] },
  grounds:  { order: ["G", "C", "U", "P"], first: "G", lead: 2 },
  open:     { order: ["O"] },
});

/** Said when nothing at all is true (§5.5). */
export const NOTHING_NEW = "Nothing new. When there is a match, a result or a post, it will be here.";
/** The same to somebody with no school yet (§2.4). */
export const NOTHING_OPEN = "Nothing here yet. When a school adds you, its news will be here.";
export const NO_SIGNAL = "No signal. The news will be here when you are back.";

const BY = Object.freeze({
  card: "SCRBRD · from the scorecard",
  sealed: "SCRBRD · sealed by the scorer",
  fixtures: "SCRBRD · from the fixture list",
  table: "SCRBRD · from the table",
  boards: "SCRBRD · from the boards",
  trips: "SCRBRD · from the trips",
  fields: "SCRBRD · from the fixture list and the forecast",
  ground: "SCRBRD · from the ground's closures",
  platform: "SCRBRD · from the platform's record",
  open: "SCRBRD · from the public page",
});

const ms = (/** @type {unknown} */ v) => { const t = v == null ? NaN : typeof v === "number" ? v : Date.parse(String(v)); return Number.isFinite(t) ? t : null; };
/** Whole SA days from `a` to `b`; null without both. */
function daysBetween(/** @type {unknown} */ a, /** @type {unknown} */ b) {
  const x = saDate(a), y = saDate(b);
  return x && y ? Math.round((Date.parse(`${y}T00:00:00Z`) - Date.parse(`${x}T00:00:00Z`)) / DAY) : null;
}

/** The day in words: "Today", "Yesterday", "Fri 25 Dec". @param {unknown} at @param {number} now */
export function dayAge(at, now) {
  const d = daysBetween(at, now);
  return d == null ? null : d === 0 ? "Today" : d === 1 ? "Yesterday" : humanDay(at, now);
}
/** "2 hours ago", and the day in words from the day before (§5.2). @param {unknown} at @param {number} now */
export function ageWords(at, now) {
  const t = ms(at);
  if (t == null) return dayAge(at, now);
  return t <= now && daysBetween(t, now) === 0 ? agoWords(now - t) : dayAge(t, now);
}
/** "Today", "Tomorrow", "Sat 9 Jan": a day to come. */
const dayAhead = (/** @type {unknown} */ at, /** @type {number} */ now) => {
  const d = daysBetween(now, at);
  return d === 0 ? "Today" : d === 1 ? "Tomorrow" : humanDay(at, now);
};

/**
 * @typedef {object} Ctx
 * @property {number} now
 * @property {{ schools: Set<string>, sides: Set<string> }} reader  lib/newsFilters.js readerOf()
 * @property {string[]} nav            the pages his menu reaches: an item is a door only to one of them
 * @property {Map<string, string>} [names]  his schools, id to name; a kicker is drawn only for two or more
 * @property {number | null} [seenAt]  when he last opened the feed on this device
 * @property {Child | null} [child]    whose block this is, on a parent's Home or a pupil's own; null on every other screen
 * @property {string | null} [kicker]  the child's side and school, said on each item where her children are at two schools
 * @property {boolean} [confirms]      a scorer's: a finished match is one the school has confirmed, and it says so
 * @property {boolean} [sealed]        a parent's: her own sealed notice of her child's mark is hers to see here
 * @typedef {{ id: string, school: string, team: string | null, name?: string, knownAs?: string | null, schoolName?: string | null, consent?: string | null, standing?: string | null }} Child
 */
const sideKey = (/** @type {unknown} */ school, /** @type {unknown} */ team) => `${school}|${String(team ?? "").toUpperCase()}`;
const mineOf = (/** @type {Ctx} */ c, /** @type {[unknown, unknown][]} */ ends) =>
  (ends.some(([s, t]) => c.reader.sides.has(sideKey(s, t))) ? 0 : ends.some(([s]) => c.reader.schools.has(String(s))) ? 1 : 2);
const ends = (/** @type {any} */ m) => /** @type {[unknown, unknown][]} */ ([[m.schoolId, m.homeTeam], [m.awaySchoolId, m.awayTeamCode]]);
const kick = (/** @type {Ctx} */ c, /** @type {(string | null | undefined)[]} */ ids) => {
  if (c.child) return c.kicker ?? null;
  if (!c.names || c.names.size < 2) return null;
  for (const id of ids) { const n = id ? c.names.get(id) : null; if (n) return n; }
  return null;
};
const door = (/** @type {Ctx} */ c, /** @type {Door} */ d) => (c.nav.includes(d.to) ? d : null);
const isFresh = (/** @type {Ctx} */ c, /** @type {number | null} */ at) => at != null && at > (c.seenAt ?? 0);
const inPast = (/** @type {Ctx} */ c, /** @type {unknown} */ at, /** @type {number} */ days) => { const d = daysBetween(at, c.now); return d != null && d >= 0 && d <= days; };
/** @param {Partial<Item> & Pick<Item, "key" | "lane" | "from" | "text" | "by">} i @returns {Item} */
const item = (i) => ({ kicker: null, word: null, under: null, age: null, at: null, fresh: false, mine: 2, when: "week", door: null, match: null, ...i });

// ── One child's share (slice 3) ──────────────────────────────────────

/** A mark made in one match, by the titles db/140 writes to one guardian; a figure across matches is not one (§3.4). */
const FAMILY_MARK = /^.+'s (?:first )?(fifty|hundred|five-for|hat-trick)$/;
const FAMILY_TAKEN = /^The (?:first )?(fifty|hundred|five-for|hat-trick) noticed for .+ was withdrawn after the scorecard was corrected\.$/;

/**
 * What of these rows is this child's: his side's matches and training, the notices about him, his side or his school,
 * and the posts to his side, his school and the leagues his side plays in. `others`: her other children, whose own
 * honours are theirs and are in their blocks. A narrowing of rows already sent; it can add none.
 * @param {Child} child  @param {string[]} others  the ids of her other children
 * @param {{ matches?: any[], training?: any[], notices?: any[], posts?: any[] }} rows
 */
export function childRows(child, others, { matches = [], training = [], notices = [], posts = [] }) {
  const his = matches.filter((m) => isTheirs(m, child)), ids = new Set(his.map((m) => m.id));
  const leagues = new Set(his.map((m) => m.competitionId).filter(Boolean));
  const side = (/** @type {any} */ n) => n.school === child.school && n.team === child.team;
  // A mark's notice names its boy; the side's is the side's to read, and a family's sealed one is about her own child alone.
  const honours = notices.filter((n) => n.type === "recognition" && side(n) && (n.subjectPerson == null || n.subjectPerson === child.id || (!others.includes(n.subjectPerson) && !isSealed(n))));
  return {
    matches: his,
    training: training.filter((t) => t.school === child.school && t.team === child.team),
    notices: [...noticesFor(notices.filter((n) => n.type !== "recognition"), child).filter((n) => (n.school != null || n.type === "notice") && (n.subjectKind !== "match" || ids.has(n.subjectId))), ...honours],
    posts: posts.filter((p) => (p.scope === "team" ? p.schoolId === child.school && p.teamCode === child.team
      : p.scope === "school" ? p.schoolId === child.school : p.scope === "competition" && leagues.has(p.competitionId))),
  };
}
const isSealed = (/** @type {any} */ n) => SEALED.test(n.body ?? "") || FAMILY_TAKEN.test(n.body ?? "");

/**
 * The reader of one child's block: the child's own side and school, never what else she holds. His items open what
 * his own fixtures open and his posts; a page his family has not is a sentence and no door.
 * @param {Ctx} c  @param {Child} child  @param {{ kicker?: boolean, sealed?: boolean }} [o]
 * @returns {Ctx}
 */
export const childCtx = (c, child, { kicker = false, sealed = false } = {}) => ({ ...c, child, sealed, names: new Map(), nav: ["matches", "news"],
  reader: { schools: new Set([child.school]), sides: new Set([sideKey(child.school, child.team)]) },
  kicker: kicker ? [child.team, child.schoolName].filter(Boolean).join(" · ") || null : null });

/**
 * A coach's own half of the news, where he is also a parent: without what came from a school he knows only through
 * his child (§2.3: his child's news is on Home, and the two are kept apart). A match stays where an end of it is a
 * school he works at. Anybody who is a parent and nothing else, or is nobody's parent, has his rows as they were sent.
 * @param {any[] | null | undefined} assignments  the session's, as shown
 * @param {{ matches: any[], training: any[], notices: any[], posts?: any[] }} rows
 */
export function staffRows(assignments, { matches, training, notices, posts = [] }) {
  const all = assignments ?? [], staff = all.filter((a) => a?.role !== "guardian"), works = new Set(staff.map((a) => a.school));
  const apart = new Set(all.filter((a) => a?.role === "guardian" && a.school && !works.has(a.school)).map((a) => a.school));
  if (!apart.size || !staff.length || staff.some((a) => a.school == null)) return { matches, training, notices, posts };
  const stays = (/** @type {any} */ s) => !apart.has(s);
  return { matches: matches.filter((m) => (stays(m.schoolId) && stays(m.awaySchoolId)) || works.has(m.schoolId) || works.has(m.awaySchoolId)),
    training: training.filter((t) => stays(t.school)), notices: notices.filter((n) => stays(n.school)), posts: posts.filter((p) => stays(p.schoolId)) };
}

/**
 * The one line a coach who is also a parent has at the end of his news: whose news is on Home, and nothing of it.
 * Her children as the family screens show them: a link waiting, ended, or whose terms she has not agreed says nothing.
 * @param {Child[]} kids  my_children, as read  @param {(name: string, knownAs?: string | null) => string} nameOf
 * @returns {{ words: string, child: string } | null}
 */
export function homeLine(kids, nameOf) {
  const open = openChildren(kids), names = [...new Set(open.map((k) => nameOf(k.name ?? "", k.knownAs)))];
  if (!open.length) return null;
  return { words: names.length > 2 ? "Your children's news is on Home" : `${names.map((n) => `${n}'s`).join(" and ")} news is on Home`, child: open[0].id };
}
/** The children a parent has a block for: at a school, and the terms answered on her own link (lib/family.js). @template {Child} K @param {K[] | null | undefined} kids @returns {K[]} */
export const openChildren = (kids) => atSchool(kids ?? []).filter((k) => !termsGated(k));

/**
 * The posts a parent reads on News: not one from a school, or to a side, she knows only through a child who has no
 * block (above). A post the league sent is the league's. It takes rows out, and can add none.
 * @param {any[]} posts  @param {any[] | null | undefined} assignments  @param {Child[]} kids
 */
export function parentPosts(posts, assignments, kids) {
  const all = assignments ?? [], works = new Set(all.filter((a) => a?.role !== "guardian").map((a) => a.school));
  const hers = new Set(all.filter((a) => a?.role === "guardian").map((a) => a.school)), open = openChildren(kids);
  if (works.has(null) || !hers.size) return posts;
  return posts.filter((p) => !p.schoolId || works.has(p.schoolId) || !hers.has(p.schoolId) || (open.some((k) => k.school === p.schoolId)
    && (p.scope !== "team" || !kids.some((k) => k.school === p.schoolId && k.team === p.teamCode) || open.some((k) => k.school === p.schoolId && k.team === p.teamCode))));
}

/**
 * The lift in two words, from the offers her own fixture's lifts read sent: confirmed, or nothing. Never who drives,
 * whose car, or who else is in it; and nothing while the driver has still to stand behind a fixture that moved.
 * @param {any[] | null | undefined} offers  @param {string} childId  @returns {string | null}
 */
export function liftWords(offers, childId) {
  if (!Array.isArray(offers)) return null;
  const on = offers.filter((o) => !o.awaitingDriver && o.state !== "cancelled" && (o.mySeats ?? []).some((/** @type {any} */ s) => s.playerId === childId && s.status === "confirmed" && !s.needsYes)).map((o) => o.leg);
  return on.includes("out") ? "Lift confirmed" : on.includes("back") ? "Lift home confirmed" : null;
}
/** The bus in two words, from his own trip: when it leaves, and nothing of who drives it. @param {any} trip */
export const busWords = (trip) => (trip?.state === "scheduled" && saClock(trip.departAt) ? `Bus ${saClock(trip.departAt)}` : null);

// ── R · results ──────────────────────────────────────────────────────

/**
 * A result in one sentence, in the scorecard's own words: "Westville 1XI beat
 * Hilton 1XI by 4 wickets". Where somebody decided it, only what was decided:
 * never why (§3.4). Null where the record does not say one.
 * @param {any} m  @param {any} route  the result route's answer, off the match card
 */
export function resultSentence(m, route) {
  const r = route?.result;
  const said = resultSaidOf(route);
  const sides = sidesLine(m);
  if (!r || !said) return null;
  const s = sidesOf(m), W = r.winnerSide === "home" ? s.home.full : r.winnerSide === "away" ? s.away.full : null;
  const L = r.winnerSide === "home" ? s.away.full : s.home.full;
  if (r.decision) return W ? `${W} were awarded the match against ${L}` : `${sides} · decided with no winner`;
  const label = r.winnerSide === "home" ? route.home : r.winnerSide === "away" ? route.away : null;
  if (W && label && said.startsWith(`${label} won by `)) return `${W} beat ${L} by ${said.slice(`${label} won by `.length)}`;
  return `${sides} · ${said}`;
}

/** Was it decided on the pad, and not yet confirmed? @param {any} m @param {any} route */
const decidedLive = (m, route) => m.status === "live" && !!route?.result && route.result.outcome !== "in_progress" && !!resultSaidOf(route);

/**
 * The matches whose result this feed says, so their cards can be asked for:
 * every one that finished in the window, his newest whatever its age ("Last
 * time out"), and those being played.
 * @param {any[]} matches  @param {Ctx} c  @param {number} days  @param {number} [max]
 */
export function resultIds(matches, c, days, max = 40) {
  const over = finished(matches, c);
  const last = over.find((m) => mineOf(c, ends(m)) < 2);
  const live = (matches ?? []).filter((m) => m.status === "live").map((m) => m.id);
  const ids = [...(last ? [last.id] : []), ...live, ...over.filter((m) => inPast(c, m.startsAt ?? m.date, days)).map((m) => m.id)];
  return [...new Set(ids)].slice(0, max);
}
const finished = (/** @type {any[]} */ matches, /** @type {Ctx} */ c) => (matches ?? [])
  .filter((m) => m.status === "complete" && !m.calledOff && m.date)
  .sort((a, b) => mineOf(c, ends(a)) - mineOf(c, ends(b)) || String(b.startsAt ?? b.date).localeCompare(String(a.startsAt ?? a.date)));

/** @param {any[]} matches @param {Record<string, any>} cards @param {Ctx} c @param {number} days @returns {Item[]} */
export function resultItems(matches, cards, c, days) {
  const over = finished(matches, c);
  const last = over.find((m) => mineOf(c, ends(m)) < 2) ?? null;
  const out = [];
  for (const m of over) {
    const week = inPast(c, m.startsAt ?? m.date, WEEK_DAYS);
    if (!week && m !== last && !inPast(c, m.startsAt ?? m.date, days)) continue;
    const card = cards?.[m.id], line = resultSentence(m, card?.result);
    const put = ms(card?.lines?.correctedAt);
    out.push(item({ key: `R:${m.id}`, lane: "R", from: { read: "matches", id: m.id }, match: m.id, kicker: kick(c, [m.schoolId, m.awaySchoolId]),
      word: c.confirms && line ? "Confirmed" : !week && m === last ? "Last time out" : "Result", text: line ?? `${sidesLine(m)} · the result is on the match page`,
      age: [dayAge(m.startsAt ?? m.date, c.now), put != null ? `Updated ${daysBetween(put, c.now) === 0 ? saClock(put) : humanDay(put, c.now)}` : null].filter(Boolean).join(" · ") || null,
      at: ms(m.startsAt), fresh: week && isFresh(c, ms(m.startsAt)), mine: mineOf(c, ends(m)), by: BY.card,
      when: week ? "week" : m === last ? "quiet" : "old", door: door(c, { to: "matches", match: m.id }) }));
  }
  for (const m of (matches ?? []).filter((x) => x.status === "live")) {
    if (!decidedLive(m, cards?.[m.id]?.result)) continue;
    out.unshift(item({ key: `R:${m.id}`, lane: "R", from: { read: "matches", id: m.id }, match: m.id, kicker: kick(c, [m.schoolId, m.awaySchoolId]), word: "Provisional",
      text: `${resultSentence(m, cards[m.id].result)}, until it is confirmed`, age: dayAge(m.startsAt ?? m.date, c.now), at: ms(m.startsAt),
      fresh: isFresh(c, ms(m.startsAt)), mine: mineOf(c, ends(m)), by: BY.card, door: door(c, { to: "matches", match: m.id }) }));
  }
  return out;
}

// ── U · coming up ────────────────────────────────────────────────────

/** "9 yes · 2 no · 4 not yet", and who is in doubt where anybody said so: counts alone, never a name or a reason (§3.2 U+). Null where nothing was sent. @param {any[] | null | undefined} rows */
export function answersLine(rows) {
  if (!rows?.length) return null;
  const n = (/** @type {string} */ s) => rows.filter((r) => r.status === s).length;
  const yes = n("available"), no = n("unavailable"), doubt = n("doubtful");
  return `${yes} yes · ${no} no${doubt ? ` · ${doubt} doubtful` : ""} · ${rows.length - yes - no - doubt} not yet`;
}

/** The next match of his that is still to come: the one whose answers and bus are worth a read. @param {any[]} matches @param {Ctx} c */
export const nextMine = (matches, c) => coming(matches, c).find((m) => mineOf(c, ends(m)) < 2) ?? null;
/**
 * The match whose answers are asked for: his next, where nothing of his school's is sooner. Somebody who has the whole
 * school and a side of his own is told of the nearer match, and a far one's answers are not read for him.
 * @param {any[]} matches @param {Ctx} c
 */
export function answersFor(matches, c) {
  const mine = nextMine(matches, c);
  const day = (/** @type {any} */ m) => String(m.startsAt ?? m.date);
  return mine && !coming(matches, c).some((m) => mineOf(c, ends(m)) < 2 && day(m) < day(mine)) ? mine : null;
}
const coming = (/** @type {any[]} */ matches, /** @type {Ctx} */ c) => (matches ?? [])
  .filter((m) => m.status === "upcoming" && kindOf(m, c.now) === "upcoming" && m.date && (ms(m.startsAt) == null || Number(ms(m.startsAt)) > c.now))
  .sort((a, b) => mineOf(c, ends(a)) - mineOf(c, ends(b)) || String(a.startsAt ?? a.date).localeCompare(String(b.startsAt ?? b.date)));

/**
 * @param {{ matches: any[], training?: any[], cards?: Record<string, any>, answers?: { match: string, rows: any[] } | null, bus?: { match: string, at: string } | null, how?: { match: string, words: string } | null }} o
 *   how: how her child gets there, in words (slice 3)
 * @param {Ctx} c  @param {number} days  @returns {Item[]}
 */
export function comingItems({ matches, training = [], cards = {}, answers = null, bus = null, how = null }, c, days) {
  const out = [];
  for (const m of (matches ?? []).filter((x) => x.status === "live" && kindOf(x, c.now) === "live")) {
    if (decidedLive(m, cards?.[m.id]?.result)) continue;
    out.push(item({ key: `U:${m.id}`, lane: "U", from: { read: "matches", id: m.id }, match: m.id, kicker: kick(c, [m.schoolId, m.awaySchoolId]), word: "Playing now",
      text: sidesLine(m), mine: mineOf(c, ends(m)), by: BY.fixtures, door: door(c, { to: "matches", match: m.id }) }));
  }
  const next = nextMine(matches, c);
  for (const m of coming(matches, c)) {
    const d = Number(daysBetween(c.now, m.startsAt ?? m.date));
    const week = d <= WEEK_DAYS;
    if (!week && m !== next && d > days) continue;
    const end = c.child ? endOf(m, c.child) : m.mySide, where = end === "home" || end === "away" ? end : null;
    const quiet = !week && m === next;
    const under = [answers?.match === m.id ? answersLine(answers?.rows) : null, bus?.match === m.id && bus?.at ? `Bus ${bus.at}` : null, how?.match === m.id ? how.words : null].filter(Boolean).join(" · ");
    out.push(item({ key: `U:${m.id}`, lane: "U", from: { read: "matches", id: m.id }, match: m.id, kicker: kick(c, [m.schoolId, m.awaySchoolId]),
      word: quiet ? "Next" : dayAhead(m.startsAt ?? m.date, c.now),
      text: [quiet ? humanDay(m.startsAt ?? m.date, c.now) : null, sidesLine(m), where, quiet ? `in ${d} days` : m.time].filter(Boolean).join(" · "),
      under: under || null, mine: mineOf(c, ends(m)), by: BY.fixtures, when: week ? "week" : quiet ? "quiet" : "old", door: door(c, { to: "matches", match: m.id }) }));
  }
  // His side's training, where the read sent it: the next session, and the week's in the full feed.
  const sessions = (training ?? []).filter((s) => s.date && !s.cancelled && mineOf(c, [[s.school, s.team]]) < 2 && Number(daysBetween(c.now, s.date)) >= 0
      && !(s.date === saDate(c.now) && s.time && s.time <= String(saClock(c.now))))
    .sort((a, b) => mineOf(c, [[a.school, a.team]]) - mineOf(c, [[b.school, b.team]]) || `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`));
  for (const s of sessions) {
    const d = Number(daysBetween(c.now, s.date)), week = d <= WEEK_DAYS, first = s === sessions[0];
    if (!week && !first && d > days) continue;
    out.push(item({ key: `U:${s.id}`, lane: "U", from: { read: "training", id: s.id }, kicker: kick(c, [s.school]), word: week ? dayAhead(s.date, c.now) : "Training",
      text: week ? [`${s.team ? `${s.team} training` : "Training"}`, s.time].filter(Boolean).join(" · ") : `${s.team ? `${s.team} training` : "Training"} starts again ${humanDay(s.date, c.now)}`,
      mine: mineOf(c, [[s.school, s.team]]), by: BY.fixtures, when: week ? "week" : first ? "quiet" : "old", door: door(c, { to: "training", session: s.id }) }));
  }
  return out;
}

// ── G · the ground, and T · the road ─────────────────────────────────

/** Above this many in 100 the forecast is "likely". */
const LIKELY = 50;
/**
 * The week on the grounds somebody keeps: how many matches, the rain the forecast gives one of them, and a ground
 * that can't be played on since before today (today's closure is on the ground itself). Sides, grounds and days alone:
 * never a boy, never why a ground is closed, and no hour for the rain, which the forecast does not say.
 * @param {{ matches: any[], grounds: any[], closures?: Record<string, any[]>, weather?: any[] }} o  closures: by ground
 * @param {Ctx} c  @returns {Item[]}
 */
export function groundItems({ matches, grounds, closures = {}, weather = [] }, c) {
  const week = (matches ?? []).filter((m) => grounds.some((g) => onGround(g, m)) && !isOff(m) && m.status === "upcoming" && Number(ms(m.startsAt)) > c.now && Number(daysBetween(c.now, m.startsAt)) < WEEK_DAYS)
    .sort((a, b) => Number(ms(a.startsAt)) - Number(ms(b.startsAt)));
  const wet = week.map((m) => ({ m, in100: (weather ?? []).find((w) => w.matchId === m.id)?.rainChancePct })).filter((x) => x.in100 > LIKELY);
  const day = (/** @type {any} */ m) => { const d = Number(daysBetween(c.now, m.startsAt)); return d === 0 ? "today" : d === 1 ? "tomorrow" : humanDay(m.startsAt, c.now)?.slice(0, 3); };
  const out = week.length ? [item({ key: "G:week", lane: "G", from: { read: "matches", id: week[0].id }, text: `${week.length} ${week.length === 1 ? "match" : "matches"} on your fields this week`,
    under: wet.length ? `Rain likely ${[...new Set(wet.map((x) => `${day(x.m)}, ${Math.max(...wet.filter((y) => day(y.m) === day(x.m)).map((y) => y.in100))} in 100`))].join(" · ")}` : null, by: wet.length ? BY.fields : BY.fixtures, mine: 0 })] : [];
  for (const g of grounds) {
    const shut = (closures[g.id] ?? []).filter((x) => Number(ms(x.from)) <= c.now && Number(ms(x.to)) > c.now && Number(daysBetween(x.from, c.now)) > 0).sort((a, b) => Number(ms(a.from)) - Number(ms(b.from)))[0];
    if (shut) out.push(item({ key: `G:${shut.id}`, lane: "G", from: { read: "ground_closures", id: shut.id }, text: `${g.name} can't be played on since ${humanDay(shut.from, c.now)}`, by: BY.ground, mine: 0 }));
  }
  return out;
}

/** A driver's week, where there is more than the one trip his day already shows: how many, and when the first leaves. His own trips alone, and nobody on them. @param {any[]} trips @param {Ctx} c @returns {Item[]} */
export function tripItems(trips, c) {
  const week = (trips ?? []).filter((t) => t.state === "scheduled" && Number(ms(t.departAt)) > c.now && Number(daysBetween(c.now, t.departAt)) < WEEK_DAYS).sort((a, b) => Number(ms(a.departAt)) - Number(ms(b.departAt)));
  if (week.length < 2) return [];
  const d = Number(daysBetween(c.now, week[0].departAt)), day = d === 0 ? "today" : d === 1 ? "tomorrow" : humanDay(week[0].departAt, c.now)?.slice(0, 3);
  return [item({ key: "T:week", lane: "T", from: { read: "trips", id: week[0].id }, text: `${week.length} trips this week · first leaves ${day} ${saClock(week[0].departAt)}`, by: BY.trips, mine: 0 })];
}

/** A day screen's posts: the newest stands until there is a newer one, read or not (§2.2). @param {Item[]} items @returns {Item[]} */
export function lastPost(items) {
  const newest = items.filter((i) => i.lane === "P").sort((a, b) => Number(b.at) - Number(a.at))[0];
  return items.map((i) => (i === newest && i.when === "old" ? { ...i, when: "quiet" } : i));
}

/** A scorer's quiet day: nothing older is repeated, and the sentence says since when. @param {Item[]} items @param {number} now @returns {{ items: Item[], quiet: string }} */
export function sinceLast(items, now) {
  const at = Math.max(0, ...items.filter((i) => i.lane !== "U").map((i) => i.at ?? 0).filter((t) => t <= now));
  return { items: items.map((i) => (i.lane === "R" && i.when === "quiet" ? { ...i, when: "old" } : i)), quiet: at ? `Nothing new since ${humanDay(at, now)}.` : NOTHING_NEW };
}

// ── C · changed, and H · honours: the reader's own notices ───────────

const first = (/** @type {string} */ body) => body.split(/(?<=\.)\s+/)[0] ?? "";
const having = (/** @type {RegExp} */ re) => (/** @type {string} */ body) => body.split(/(?<=\.)\s+/).find((s) => re.test(s)) ?? null;
/**
 * The titles the fixture's own record writes to a whole side, before " · ",
 * and which sentence of the body says it. A notice with any other title is
 * somebody's work (a result to confirm, a ball set aside) and is not news.
 * Only the sentence of the change is taken, never one that says why.
 * @type {Record<string, { say: (body: string) => string | null, by?: string }>}
 */
export const CHANGES = Object.freeze({
  "Postponed": { say: having(/ is postponed/) }, "Called off": { say: having(/ is called off/) }, "Back on": { say: having(/ is back on: /) },
  "Changed": { say: having(/ has changed: /) }, "Your match": { say: having(/ is (on|postponed)/) },
  "Ground ready": { say: () => null }, "In doubt": { say: () => null },
  "Training cancelled": { say: first }, "Training back on": { say: first }, "Training changed": { say: having(/ is now on /) },
  "Bus called off": { say: first, by: BY.trips }, "The bus is on again": { say: first, by: BY.trips }, "Bus time changed": { say: first, by: BY.trips },
});
/** The honours a side is told of, by the title the record wrote. A figure across matches is not one (§3.4). */
export const HONOURS = Object.freeze([/^(Fifty|Hundred|Five-for|Hat-trick) for \S/, /^Player of the Match · (?!.*the scorecard was corrected$)/, /^(School|Friendly) record /]);
/** A parent's own sealed notice of her child's milestone: hers alone, so his block's on her Home, never Today's. */
const SEALED = /sealed by the scorer/;
const allowed = (/** @type {any} */ n) => FEED_KINDS.includes(n?.type) && !n.tiered && !!n.title;

/** @param {any[]} notices @param {any[]} matches @param {Ctx} c @param {number} days @returns {Item[]} */
export function changedItems(notices, matches, c, days) {
  const byId = new Map((matches ?? []).map((m) => [m.id, m]));
  const told = new Set();
  const out = [];
  for (const n of notices ?? []) {
    if (!allowed(n) || n.type !== "fixture" || n.retracts || !inPast(c, n.time, days)) continue;
    const cut = n.title.indexOf(" · "), head = cut < 0 ? n.title : n.title.slice(0, cut), rest = cut < 0 ? "" : n.title.slice(cut + 3);
    const how = Object.hasOwn(CHANGES, head) ? CHANGES[head] : null;
    const m = n.subjectKind === "match" ? byId.get(n.subjectId) : null;
    // Over and done: its result is the news of it.
    if (!how || !rest || (m && m.status === "complete")) continue;
    if (n.subjectKind === "match") told.add(n.subjectId);
    out.push(item({ key: `C:${n.id}`, lane: "C", from: { read: "notifications", id: n.id }, match: n.subjectKind === "match" ? n.subjectId : null, kicker: kick(c, [n.school]), word: head,
      text: how.say(String(n.body ?? "")) || rest, age: ageWords(n.time, c.now), at: ms(n.time), fresh: !n.read, mine: mineOf(c, [[n.school, n.team]]), by: how.by ?? BY.fixtures,
      when: inPast(c, n.time, WEEK_DAYS) ? "week" : "old",
      door: n.subjectKind === "match" ? door(c, { to: "matches", match: n.subjectId, notice: n.id }) : n.subjectKind === "training" ? door(c, { to: "training", session: n.subjectId, notice: n.id }) : null }));
  }
  // A fixture called off or postponed that he was sent no notice of (a spectator's): the fixture itself says it.
  for (const m of matches ?? []) {
    if ((!m.calledOff && m.status !== "postponed") || told.has(m.id)) continue;
    const d = daysBetween(c.now, m.startsAt ?? m.date);
    if (d == null || Math.abs(d) > days) continue;
    out.push(item({ key: `C:${m.id}`, lane: "C", from: { read: "matches", id: m.id }, match: m.id, kicker: kick(c, [m.schoolId, m.awaySchoolId]), word: m.calledOff ? "Called off" : "Postponed",
      text: `${sidesLine(m)} · ${humanDay(m.startsAt ?? m.date, c.now)}`, mine: mineOf(c, ends(m)), by: BY.fixtures, when: Math.abs(d) <= WEEK_DAYS ? "week" : "old",
      door: door(c, { to: "matches", match: m.id }) }));
  }
  return out;
}

/** Which mark of which match a notice is of, so one mark is said once to a parent who was told of it twice. */
const markOf = (/** @type {any} */ n) => {
  const w = FAMILY_TAKEN.exec(n.body ?? "")?.[1] ?? FAMILY_MARK.exec(n.title ?? "")?.[1] ?? /^'?(Fifty|Hundred|Five-for|Hat-trick) for \S/.exec(n.retracts ? n.body ?? "" : n.title)?.[1];
  return w && n.subjectId ? `${n.subjectId}|${n.subjectPerson}|${w.toLowerCase()}|${!!n.retracts}` : null;
};
/** @param {any[]} notices @param {Ctx} c @param {number} days @returns {Item[]} */
export function honourItems(notices, c, days) {
  const out = [];
  const on = (notices ?? []).filter((n) => allowed(n) && n.type === "recognition" && inPast(c, n.time, days));
  // Hers alone, and only in her child's own block: the server sent it to one guardian, about one child.
  const hers = on.filter((n) => c.child && c.sealed && n.subjectPerson === c.child.id && (n.retracts ? FAMILY_TAKEN.test(n.body ?? "") : SEALED.test(n.body ?? "") && FAMILY_MARK.test(n.title)));
  const told = new Set(hers.map(markOf).filter(Boolean));
  for (const n of on) {
    const own = hers.includes(n);
    if (!own && (isSealed(n) || told.has(markOf(n)))) continue;
    // "'Fifty for …' was withdrawn after the scorecard was corrected.": to the same readers, in the same lane (D18).
    const taken = !!n.retracts, was = taken ? String(n.body ?? "").replace(/^'/, "") : n.title;
    if (!own && !HONOURS.some((re) => re.test(was))) continue;
    const decided = /Decided by ([^.]+)\./.exec(n.body ?? "")?.[1];
    const figure = own && !taken ? String(n.body).split(" · ").filter((w) => !SEALED.test(w)).join(" · ") : "";
    out.push(item({ key: `H:${n.id}`, lane: "H", from: { read: "notifications", id: n.id }, match: n.subjectKind === "match" ? n.subjectId : null, kicker: kick(c, [n.school]), word: taken ? "Withdrawn" : null,
      text: taken ? String(n.body) : n.title, under: figure || null, age: ageWords(n.time, c.now), at: ms(n.time), fresh: !n.read, mine: c.child ? (n.subjectPerson === c.child.id ? 0 : 1) : mineOf(c, [[n.school, n.team]]),
      by: own && !taken ? BY.sealed : !taken && decided ? `SCRBRD · decided by ${decided}` : BY.card, when: inPast(c, n.time, WEEK_DAYS) ? "week" : "quiet",
      door: n.subjectKind === "match" && n.subjectId ? door(c, { to: "matches", match: n.subjectId, notice: n.id }) : null }));
  }
  return out;
}

// ── P · posted ───────────────────────────────────────────────────────

/**
 * Posts as their desks wrote them: no draft, and no coach's plan (its home is
 * its fixture). Read or not is the post's own notice's where he has it, else
 * whether he has opened it on this device (lib/newsFeed.js readStore).
 * @param {any[]} posts @param {any[]} notices @param {Ctx & { opened?: Set<string>, kickers?: boolean }} c @param {number} days @returns {Item[]}
 */
export function postItems(posts, notices, c, days) {
  const note = new Map((notices ?? []).filter((n) => n.type === "notice" && n.subjectKind === "news").map((n) => [n.subjectId, n]));
  return (posts ?? []).filter((p) => !p.draft && p.kind !== "plan" && p.title && inPast(c, p.at, days)).map((p) => {
    const n = note.get(p.id), fresh = !p.mine && !c.opened?.has(p.id) && !(n && n.read), desk = deskOf(p), week = inPast(c, p.at, WEEK_DAYS);
    return item({ key: `P:${p.id}`, lane: "P", from: { read: "news", id: p.id }, kicker: c.kickers || (c.kicker && p.scope !== "team") ? kickerOf(p) || null : kick(c, [p.schoolId]), text: p.title, age: ageWords(p.at, c.now), at: ms(p.at), fresh,
      mine: p.scope === "team" ? mineOf(c, [[p.schoolId, p.teamCode]]) : 1, by: desk.name ? `${desk.desk} · ${desk.name}` : desk.desk,
      when: week ? "week" : fresh ? "quiet" : "old", door: door(c, { to: "news", post: p.id, ...(n ? { notice: n.id } : {}) }) });
  });
}

// ── L · the league, S · the boards ───────────────────────────────────

const ORD = (/** @type {number} */ n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] ?? "th"}`;
/**
 * Where his sides stand, or, for a league's organiser, who leads and the next
 * round. Sides alone: a ranking of players is in no lane.
 * @param {{ ladder: any[], competitions: any[], matches: any[], organiser?: boolean }} o @param {Ctx} c @returns {Item[]}
 */
export function leagueItems({ ladder, competitions, matches, organiser = false }, c) {
  const names = new Map((competitions ?? []).map((x) => [x.id, x.name]));
  if (organiser) {
    return (competitions ?? []).flatMap((x) => {
      const l = leagueOf({ matches, ladder, id: x.id, now: c.now });
      const at = door(c, { to: "competitions", competition: x.id });
      return [
        ...(l.table.length ? [item({ key: `L:${x.id}`, lane: "L", from: { read: "competitions", id: x.id }, kicker: x.name, text: leadWords(l.table), by: BY.table, mine: 0, when: "week", door: at })] : []),
        ...(l.round.length ? [item({ key: `L:${x.id}:round`, lane: "L", from: { read: "competitions", id: x.id }, kicker: x.name, text: `Next round: ${humanDate(l.round[0].date)}`, by: BY.fixtures, mine: 0, when: "week", door: at })] : []),
      ];
    });
  }
  const group = (/** @type {any} */ r) => `${r.competition}|${r.division?.id ?? ""}`;
  return (ladder ?? []).filter((r) => r.rank != null && r.played > 0 && mineOf(c, [[r.school, r.team]]) < 2).map((r) => {
    const all = ladder.filter((x) => group(x) === group(r)), level = all.filter((x) => x.rank === r.rank).length > 1;
    return item({ key: `L:${r.id}`, lane: "L", from: { read: "league", id: r.id }, kicker: kick(c, [r.school]),
      text: `${r.name} are ${level ? "level in " : ""}${ORD(r.rank)} of ${all.length} in ${names.get(r.competition) ?? "the league"}${r.division?.name ? `, ${r.division.name}` : ""}`,
      by: BY.table, mine: mineOf(c, [[r.school, r.team]]), when: "quiet", door: door(c, { to: "competitions", competition: r.competition }) });
  });
}

/** What is sold, and the next board to fall free (lib/firstDoors.js boardsOf). @param {any[]} deals @param {Ctx} c @returns {Item[]} */
export function boardItems(deals, c) {
  const b = boardsOf(deals);
  return [item({ key: "S:boards", lane: "S", from: { read: "sponsorships", id: b.next?.id ?? "boards" }, text: [`${b.sold} of ${b.sold + b.open} boards sold`, b.next ? `${b.next.sponsorName} ends ${humanDate(b.next.endsOn)}` : null].filter(Boolean).join(" · "),
    by: BY.boards, mine: 0, door: door(c, { to: "sponsors" }) })];
}

// ── X · the platform ─────────────────────────────────────────────────

/**
 * What happened on the platform: a school that joined (a request answered
 * yes, with its day) and what somebody switched, each from the read its own
 * panel on the platform's home makes. `log` and `requests` are null where that
 * panel is not his. A row about one account is nobody's news, and one SCRBRD's
 * own set-up wrote is not an act.
 * @param {{ log: any[] | null, requests: any[] | null }} o @param {Ctx} c @param {number} days @param {(r: string) => string} roleLabel @returns {Item[]}
 */
export function platformItems({ log, requests }, c, days, roleLabel) {
  const joined = (requests ?? []).filter((r) => r.state === "added" && r.schoolName && inPast(c, r.decidedAt, days)).map((r) =>
    item({ key: `X:${r.id}`, lane: "X", from: { read: "school_add_requests", id: r.id }, text: `${r.schoolName} joined`, age: ageWords(r.decidedAt, c.now), at: ms(r.decidedAt), fresh: isFresh(c, ms(r.decidedAt)), by: BY.platform,
      when: inPast(c, r.decidedAt, WEEK_DAYS) ? "week" : "old", door: door(c, { to: "platform", part: "schools" }) }));
  const acts = acted(log).filter((r) => inPast(c, r.at, days)).map((r) =>
    item({ key: `X:${r.id}`, lane: "X", from: { read: "control_log", id: r.id }, text: [whatWords(r), r.school ? schoolWords(r) : null, changeWords(r)?.replaceAll(" → ", "\u00a0→\u00a0")].filter(Boolean).join(" · "),
      age: ageWords(r.at, c.now), at: ms(r.at), fresh: !r.by?.mine && isFresh(c, ms(r.at)), by: `${BY.platform} · by ${whoWords(r.by, roleLabel)}`, when: inPast(c, r.at, WEEK_DAYS) ? "week" : "old", door: door(c, { to: "platform", part: "log" }) }));
  return [...joined, ...acts];
}
const acted = (/** @type {any[] | null} */ log) => (log ?? []).filter((r) => !r.person && !r.by?.setup);

/** The platform's quiet sentence, of the reads that are his: nothing joined, nothing switched, and since when. @param {{ log: any[] | null, requests: any[] | null }} o @param {number} now */
export function platformQuiet({ log, requests }, now) {
  const times = [...acted(log).map((r) => ms(r.at)), ...(requests ?? []).filter((r) => r.state === "added").map((r) => ms(r.decidedAt))].filter((t) => t != null).sort((a, b) => Number(b) - Number(a));
  const what = [requests ? "No school joined" : null, log ? `${requests ? "nothing" : "Nothing"} was switched` : null].filter(Boolean).join(" and ");
  return what ? `${what}${times.length ? ` since ${humanDay(times[0], now)}` : " yet"}.` : NOTHING_NEW;
}

// ── O · in the open ──────────────────────────────────────────────────

/** Today's matches as the public home page tells anyone: sides and a result, no child. @param {any[]} fixtures GET /api/public/live @param {Ctx} c @returns {Item[]} */
export function openItems(fixtures, c) {
  const WORD = /** @type {Record<string, string>} */ ({ live: "Playing now", complete: "Result", abandoned: "Called off", postponed: "Postponed", scheduled: "Today" });
  return (fixtures ?? []).filter((f) => f?.id && Object.hasOwn(WORD, f.status)).map((f) => {
    const sides = [f.home?.label, f.away?.label].filter(Boolean).join(" v ");
    return item({ key: `O:${f.id}`, lane: "O", from: { read: "public_live", id: f.id }, match: f.id, word: WORD[f.status],
      text: [sides, f.status === "complete" ? f.result : f.status === "scheduled" ? saClock(f.startsAt) : null].filter(Boolean).join(" · "), by: BY.open, door: null, age: null, at: ms(f.startsAt) });
  }).sort((a, b) => Number(c.now - Number(b.at)) - Number(c.now - Number(a.at)));
}

// ── The pick ─────────────────────────────────────────────────────────

/** A quiet day's lines, in §5.5's order: last time out, next, training, the table, an honour, a post not opened. */
const QUIET = (/** @type {Item} */ i) => (i.lane === "R" ? 0 : i.lane === "U" ? (i.from.read === "matches" ? 1 : 2) : i.lane === "L" ? 3 : i.lane === "H" ? 4 : 5);
const byMine = (/** @type {Item} */ a, /** @type {Item} */ b) => a.mine - b.mine;

/**
 * The few that fit a first screen: the week's, one from each lane and then the
 * rest, and where the week leaves room, a quiet day's lines. Drawn in the
 * screen's order of lanes. An item is there once, and a match is said once.
 * @param {keyof typeof SCREENS} screen  @param {Item[]} items  @param {number} max  @param {{ drawn?: Set<string>, without?: Lane[] }} [o]
 *   drawn: the matches this screen already shows by themselves; without: lanes it already says
 * @returns {Item[]}
 */
export function pickItems(screen, items, max, { drawn = new Set(), without = [] } = {}) {
  const { order, first: lead, lead: many = 3 } = SCREENS[screen];
  const at = (/** @type {Item} */ i) => order.indexOf(i.lane);
  const here = items.filter((i) => order.includes(i.lane) && !without.includes(i.lane));
  // A result or a coming match the screen already shows is not said again; a change to one is.
  const open = here.filter((i) => !(i.match && (i.lane === "R" || i.lane === "U") && drawn.has(i.match)));
  const lanes = order.map((l) => open.filter((i) => i.lane === l && (i.when === "week" || (l === lead && i.when !== "week"))).sort(byMine));
  /** @type {Item[]} */
  const got = [];
  const said = new Set();
  const take = (/** @type {Item | undefined} */ i) => {
    if (!i || got.length >= max || got.includes(i) || (i.match && said.has(i.match))) return;
    got.push(i);
    if (i.match) said.add(i.match);
  };
  if (lead) lanes[order.indexOf(lead)].slice(0, many).forEach(take);
  for (const l of lanes) take(l[0]);
  // The quiet day's first lines come before a lane's second item: where his side stands beats a third notice.
  open.filter((i) => i.when === "quiet").sort((a, b) => QUIET(a) - QUIET(b) || byMine(a, b)).forEach((i, n, all) => {
    if (all.findIndex((x) => QUIET(x) === QUIET(i)) === n) take(i);
  });
  for (const l of lanes) l.forEach(take);
  return got.sort((a, b) => at(a) - at(b) || items.indexOf(a) - items.indexOf(b));
}

/**
 * The full feed's SCRBRD half: everything of sixty days, lane by lane, for the
 * News section, where the posts are their own list beside it.
 * @param {keyof typeof SCREENS} screen @param {Item[]} items @returns {Item[]}
 */
export function wholeFeed(screen, items) {
  const { order } = SCREENS[screen];
  return order.filter((l) => l !== "P").flatMap((l) => items.filter((i) => i.lane === l).sort(byMine));
}

// ── What the reads said ──────────────────────────────────────────────

/** @typedef {{ what: string, state: string }} Said  a lane's read by name, and lib/readState.js's word for it */
/**
 * What the block draws: its rows, and of the reads that did not answer, one
 * sentence. "Nothing new" is said only when every read answered (§5.6).
 * @param {{ items: Item[], reads: Said[], quiet?: string, offline?: boolean }} o
 * @returns {{ state: "loading" | "ready", items: Item[], failed: string | null, quiet: string | null }}
 */
export function feedSays({ items, reads, quiet = NOTHING_NEW, offline = false }) {
  if (reads.some((r) => r.state === "loading")) return { state: "loading", items: [], failed: null, quiet: null };
  const lost = [...new Set(reads.filter((r) => r.state === "failed").map((r) => r.what))];
  if (offline && lost.length && !items.length) return { state: "ready", items: [], failed: NO_SIGNAL, quiet: null };
  const list = lost.length > 1 ? `${lost.slice(0, -1).join(", ")} and ${lost[lost.length - 1]}` : lost[0];
  return { state: "ready", items, failed: lost.length ? `${list[0].toUpperCase()}${list.slice(1)} could not be read just now` : null, quiet: !items.length && !lost.length ? quiet : null };
}

/**
 * When this person last opened the feed on this device: one time, and nothing
 * about a child (§5.4). Storage that throws is storage that is not there.
 * @param {string} viewer @param {Storage | null} [store]
 */
export function seenStore(viewer, store) {
  const key = `scrbrd.feed.seen.v1:${viewer || "anon"}`;
  const s = store !== undefined ? store : (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();
  return {
    load: () => { try { const t = Number(s?.getItem(key)); return Number.isFinite(t) && t > 0 ? t : null; } catch { return null; } },
    mark: (/** @type {number} */ now) => { try { s?.setItem(key, String(now)); } catch { /* "New" once more is the whole cost */ } },
  };
}

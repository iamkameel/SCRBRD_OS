/**
 * THE WEEK AGENDA (redesign slice 24a, DESIGN_DIRECTION_SLICES §9).
 *
 * A month grid at 390 is seven columns of dots. Under 600 wide the calendar
 * opens as an agenda instead: one week at a time, opening on today's, with
 * only the days that have something drawn, each under its day in words.
 *
 * Pure: the days and their items, from the reads the calendar already makes
 * (`matches`, `training`). Nothing is fetched, asked for or filled in here:
 * an agenda shows what its reads return, on South Africa's days (lib/saTime.js),
 * never a UTC day. The view (views/agenda/WeekAgenda.jsx) draws what these return.
 *
 * Weeks run Monday to Sunday, as a school's week does.
 */
import { saDate } from "./saTime.js";
import { humanDay } from "./format.js";
import { sidesLine } from "./matchCentre.js";
import { cardModel } from "./matchCard.js";
import { isTheirs, hasLeft, termsGated } from "./family.js";

/** Under this width (px) the calendar opens as the agenda. The wide tables fold under the same width (24b). */
export const AGENDA_PX = 600;
/** The media query a view listens to: true under AGENDA_PX. */
export const AGENDA_QUERY = `(max-width: ${AGENDA_PX - 0.02}px)`;

const DAY_MS = 24 * 3600e3;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "YYYY-MM-DD" plus n days. @param {string} day @param {number} n */
export function plusDays(day, n) {
  const t = Date.parse(`${day}T12:00:00Z`);
  return new Date(t + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The week holding `day`, moved by `offset` weeks: Monday to Sunday.
 * @param {string} day  "YYYY-MM-DD" @param {number} [offset]
 * @returns {{ start: string, end: string }}
 */
export function weekOf(day, offset = 0) {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const start = plusDays(day, -((dow + 6) % 7) + 7 * offset);
  return { start, end: plusDays(start, 6) };
}

/**
 * A day's heading: "Today · Wed 2 Dec", "Tomorrow · Thu 3 Dec", "Sat 5 Dec";
 * the year added outside this year (slice 17's call 1), as humanDay has it.
 * @param {string} day @param {number} now
 */
export function dayHeading(day, now) {
  const here = saDate(now);
  const words = humanDay(day, now);
  if (day === here) return `Today · ${words}`;
  if (here && day === plusDays(here, 1)) return `Tomorrow · ${words}`;
  return words;
}

/** The SA day of a fixture or a session: its start's day, or its date. @param {any} x */
export const dayOfItem = (x) => saDate(x?.startsAt ?? null) ?? saDate(x?.date ?? null);

/**
 * One fixture's agenda line: the match card's short line (redesign slice 1):
 * both sides, then its status sentence, which for a fixture to come is its
 * time and ground ("Starts at 14:30 · Hilton Oval"). Live, a result, called
 * off or postponed say so in the card's own words.
 * @param {any} m @param {number} now
 */
export function matchLine(m, now) {
  const card = cardModel({ match: m, now });
  const upcoming = card.state.kind === "upcoming";
  return {
    kind: /** @type {const} */ ("match"),
    id: m.id,
    sides: sidesLine(m),
    // A fixture to come leads with its time; the rest with where it stands ("Live", "Result", "Postponed").
    state: upcoming ? (m.time ?? null) : card.state.words,
    stateKind: card.state.kind,
    sentence: card.sentence.text,
    time: m.time ?? null,
    match: m,
  };
}

/**
 * One training session's line: its time and place, and its title.
 * A cancelled session says so; it is not taken off the day.
 * @param {any} s
 */
export function trainingLine(s) {
  return {
    kind: /** @type {const} */ ("training"),
    id: s.id,
    title: s.title || "Training",
    time: s.time ?? null,
    place: s.venue ?? null,
    cancelled: !!s.cancelled,
    words: [s.time, s.venue].filter(Boolean).join(" · "),
  };
}

const byTime = (a, b) => String(a.time ?? "99:99").localeCompare(String(b.time ?? "99:99"))
  || (a.kind === b.kind ? 0 : a.kind === "match" ? -1 : 1);

/**
 * Every item of the reads, as agenda lines with their SA day, soonest first.
 * @param {{ matches?: any[], training?: any[], now: number }} p
 */
export function agendaItems({ matches = [], training = [], now }) {
  const items = [
    ...(matches ?? []).map((m) => ({ day: dayOfItem(m), ...matchLine(m, now) })),
    ...(training ?? []).map((s) => ({ day: dayOfItem(s), ...trainingLine(s) })),
  ].filter((x) => !!x.day);
  return items.sort((a, b) => a.day.localeCompare(b.day) || byTime(a, b));
}

/**
 * One week of the agenda: only the days with something, each under its
 * heading, in day order and by time within the day; and, for an empty week,
 * the next thing after it, with its day ("Nothing this week" then that).
 * `fromToday`: this week opens on today, so its days before today are left
 * for "Earlier" to bring (it opens on today, §9 24a).
 * @param {{ matches?: any[], training?: any[], now: number, offset?: number, fromToday?: boolean }} p
 * `empty`, for a week with nothing left to draw: "Nothing this week", or
 * "Nothing more this week" where its earlier days, cut for "Earlier", had something.
 * @returns {{ start: string, end: string, from: string, cut: boolean, empty: string | null,
 *   days: { day: string, heading: string, isToday: boolean, items: any[] }[],
 *   next: { day: string, heading: string, item: any } | null }}
 */
export function agendaWeek({ matches = [], training = [], now, offset = 0, fromToday = false }) {
  const here = saDate(now) ?? new Date(now).toISOString().slice(0, 10);
  const { start, end } = weekOf(here, offset);
  const all = agendaItems({ matches, training, now });
  const from = fromToday && offset === 0 && here > start ? here : start;
  const inWeek = all.filter((x) => x.day >= from && x.day <= end);
  /** @type {Map<string, any[]>} */
  const by = new Map();
  for (const x of inWeek) { if (!by.has(x.day)) by.set(x.day, []); by.get(x.day).push(x); }
  const days = [...by.entries()].map(([day, items]) => ({ day, heading: dayHeading(day, now), isToday: day === here, items }));
  const after = inWeek.length ? null : all.find((x) => x.day > end) ?? null;
  // Opened on today with the week's earlier days left for "Earlier": what is left of it may be empty, not the week.
  const cut = from > start && all.some((x) => x.day >= start && x.day < from);
  return { start, end, from, days, cut, empty: inWeek.length ? null : cut ? "Nothing more this week" : "Nothing this week",
    next: after ? { day: after.day, heading: dayHeading(after.day, now), item: after } : null };
}

/**
 * The week's span in words, for the switch between weeks: "7 – 13 Dec".
 * @param {{ start: string, end: string }} w @param {number} now
 */
export function weekWords(w, now) {
  const a = humanDay(w.start, now).split(" ");
  const b = humanDay(w.end, now).split(" ");
  // "Mon 7 Dec" → "7 Dec"; the year rides along where humanDay adds it.
  const sameMonth = a[2] === b[2] && a[3] === b[3];
  return sameMonth ? `${a[1]} – ${b.slice(1).join(" ")}` : `${a.slice(1).join(" ")} – ${b.slice(1).join(" ")}`;
}

/**
 * A parent's agenda: each child under his own heading, never merged (§9 24a).
 * A child who has left, or whose terms are not yet agreed on her link, is not
 * drawn: his fixtures open with his section on Matches, as they do today.
 * A fixture both her boys play in is under each of them.
 * @param {any[]} children  her my_children rows
 * @param {any[]} matches @param {any[]} training
 * @returns {{ child: any, name: string, matches: any[], training: any[] }[]}
 */
export function byChild(children, matches, training) {
  return (children ?? []).filter((c) => !hasLeft(c) && !termsGated(c)).map((c) => ({
    child: c,
    name: c.knownAs || c.name || "Your child",
    matches: (matches ?? []).filter((m) => isTheirs(m, c)),
    training: (training ?? []).filter((s) => s && s.school === c.school && s.team === c.team),
  }));
}

export { WEEKDAY };

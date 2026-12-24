/**
 * Grounds, read as a day (Stitch slice 32): the status word on a ground, what is on it today and next, and where
 * two things collide. Pure: it draws on the reads the screen already holds (grounds, fixtures, closures), so it
 * decides nothing about who may see what and holds no schema of its own. A fixture is tied to its ground by id
 * when the match read carries one (`groundId`, from match.ground_id); a match with no id falls back to the
 * ground's name AND its school, so two schools that each have a "Main Oval" are not mixed.
 *
 * Shown for a fixture: its sides and time. Never a child.
 */
import { saDate, saClock } from "./saTime.js";

/** Two fixtures on one ground, their starts nearer than this, are called a tight turnaround. */
export const TIGHT_MS = 4 * 3600 * 1000;

const SA = "+02:00";
/** The SA day's two ends, in ms. @param {string} day "YYYY-MM-DD" */
const dayBounds = (day) => [Date.parse(`${day}T00:00:00${SA}`), Date.parse(`${day}T24:00:00${SA}`)];
const startMs = (m) => Date.parse(m.startsAt);

/**
 * Is this fixture on this ground? By id when both carry one; else by name and the ground's school.
 * @param {{id?: string, name: string, school_id?: string, schoolId?: string}} ground @param {any} m
 */
export function onGround(ground, m) {
  if (m.groundId && ground.id) return m.groundId === ground.id;
  if (!m.venue || m.venue !== ground.name) return false;
  const gs = ground.school_id ?? ground.schoolId;
  return !gs || !m.schoolId || gs === m.schoolId;
}

/**
 * The fixtures at a ground, by time: still to be played or being played; with `includeComplete`, those finished
 * too (the status word needs them, "next" and the schedule do not). Called-off ones are never on the ground, nor
 * is a postponed one: it keeps its old day until it is given a new one (db/133).
 * @param {{name: string}} ground @param {any[]} matches @param {{ includeComplete?: boolean }} [opts]
 */
export function fixturesAt(ground, matches, { includeComplete = false } = {}) {
  return (matches ?? [])
    .filter((m) => onGround(ground, m) && !m.calledOff && m.status !== "postponed" && (includeComplete || m.status !== "complete") && Number.isFinite(startMs(m)))
    .sort((a, b) => startMs(a) - startMs(b));
}

/**
 * A rough end for a fixture, in ms. The match read carries no expected duration, so this ASSUMES two innings of
 * `overs` at 4 minutes an over plus a 30 minute interval; with no overs (a timed match) it assumes 6 hours.
 * @param {any} m
 */
export function roughEndMs(m) {
  const mins = Number(m.overs) > 0 ? 2 * Number(m.overs) * 4 + 30 : 360;
  return startMs(m) + mins * 60000;
}

/** Closures that touch an SA day. @param {any[]} closures @param {string} day */
export function closuresOn(closures, day) {
  const [a, b] = dayBounds(day);
  return (closures ?? []).filter((c) => Date.parse(c.from) < b && Date.parse(c.to) > a);
}

/** Closures that have not ended by the start of a day, soonest first. @param {any[]} closures @param {string} day */
export function closuresFrom(closures, day) {
  const [a] = dayBounds(day);
  return (closures ?? []).filter((c) => Date.parse(c.to) > a).sort((x, y) => Date.parse(x.from) - Date.parse(y.from));
}

/**
 * The status word of a ground on a day: Closed (a closure touches the day), In use (a fixture is on it),
 * or Free. One word and the tone the screen colours it by.
 * @param {{name: string}} ground @param {{ day: string, matches: any[], closures: any[] }} ctx
 * @returns {{ word: "Closed" | "In use today" | "Free", tone: "rose" | "amber" | "emerald" }}
 */
export function groundStatus(ground, { day, matches, closures }) {
  if (closuresOn(closures, day).length) return { word: "Closed", tone: "rose" };
  if (fixturesAt(ground, matches, { includeComplete: true }).some((m) => saDate(m.startsAt) === day)) return { word: "In use today", tone: "amber" };
  return { word: "Free", tone: "emerald" };
}

/** The first fixture on a ground after a day. @param {{name: string}} ground @param {any[]} matches @param {string} day */
export function nextAfter(ground, matches, day) {
  return fixturesAt(ground, matches).find((m) => saDate(m.startsAt) > day) ?? null;
}

/** The seven days of the strip, today first. @param {string} today "YYYY-MM-DD" @returns {string[]} */
export function weekFrom(today) {
  const noon = Date.parse(`${today}T12:00:00${SA}`);
  return Array.from({ length: 7 }, (_, i) => /** @type {string} */ (saDate(noon + i * 86400000)));
}

/**
 * Every fixture down for a ground on a day, by time, the called-off and postponed ones too: a groundsman is told a
 * match is off, not left to notice it has gone. `isOff` says which.
 * @param {{name: string}} ground @param {any[]} matches @param {string} day
 */
export function downFor(ground, matches, day) {
  return (matches ?? []).filter((m) => onGround(ground, m) && saDate(m.startsAt) === day).sort((a, b) => startMs(a) - startMs(b));
}
/** Is this fixture off its day? @param {any} m */
export const isOff = (m) => m.calledOff === true || m.status === "postponed";

/**
 * What a day of the strip says: how many fixtures are on these grounds, and whether one of the grounds is closed.
 * @param {any[]} grounds @param {any[]} matches @param {(g: any) => any[]} closuresOf @param {string} day
 */
export function dayLoad(grounds, matches, closuresOf, day) {
  const on = new Set();
  for (const g of grounds) for (const m of downFor(g, matches, day)) if (!isOff(m)) on.add(m.id);
  return { fixtures: on.size, closed: grounds.some((g) => closuresOn(closuresOf(g), day).length > 0) };
}

/**
 * "Can't be played on", as a closure: from this instant to the end of the SA day.
 * @param {number} now @returns {{ from: string, to: string }}
 */
export function untilTonight(now) {
  const [, end] = dayBounds(/** @type {string} */ (saDate(now)));
  return { from: new Date(now).toISOString(), to: new Date(end).toISOString() };
}

/** Does a closure stand at this instant? @param {any} c @param {number} now */
export const standsAt = (c, now) => Date.parse(c.from) <= now && Date.parse(c.to) > now;

/** Does a closure reach past one SA day? Opening the ground removes all of it, so a long one is asked about first. @param {any} c */
export const severalDays = (c) => saDate(c.from) !== saDate(Date.parse(c.to) - 1);

/** Minutes as he would say them: "45 min", "1 h 30". @param {number} min */
export function minutesWords(min) {
  if (min === 0) return "straight away";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h${m ? ` ${m}` : ""}` : `${m} min`;
}

/**
 * The ground now, in words, from its standing record; "" when it says nothing.
 * @param {any} c the record @param {string} today @param {(day: string) => string} dayWords
 */
export function groundWords(c, today, dayWords) {
  if (!c) return "";
  const on = (/** @type {string} */ d) => (d === today ? "today" : dayWords(d));
  const out = [];
  if (c.lastRolled) out.push(`Rolled ${on(c.lastRolled)}${c.roller === "heavy" || c.roller === "light" ? `, ${c.roller} roller` : ""}.`);
  else if (c.roller) out.push(c.roller === "none" ? "Not rolled." : `${c.roller === "heavy" ? "Heavy" : "Light"} roller.`);
  if (c.lastMown) out.push(`Mown ${on(c.lastMown)}.`);
  if (c.grassMm != null) out.push(`Grass ${c.grassMm} mm.`);
  if (c.outfield) out.push(`Outfield ${c.outfield}.`);
  if (c.drainageMin != null) out.push(`After rain, playable ${c.drainageMin === 0 ? "straight away" : `in ${minutesWords(c.drainageMin)}`}.`);
  return out.join(" ");
}

/**
 * What collides on a ground on a day, in words: a fixture inside a closure, and two fixtures starting within
 * four hours of each other. (The database already refuses two that overlap; this is the near miss.)
 * @param {{name: string}} ground @param {{ day: string, matches: any[], closures: any[] }} ctx @returns {string[]}
 */
export function clashesOn(ground, { day, matches, closures }) {
  const todays = fixturesAt(ground, matches).filter((m) => saDate(m.startsAt) === day);
  const out = [];
  for (const m of todays) {
    const t = startMs(m);
    const e = roughEndMs(m);
    const c = (closures ?? []).find((x) => Date.parse(x.from) <= t && Date.parse(x.to) > t);
    if (c) { out.push(`The ${saClock(m.startsAt)} fixture falls in a closure: ${c.reason}.`); continue; }
    // Starts before a closure but, by the rough end above, runs into it.
    const r = (closures ?? []).find((x) => Date.parse(x.from) > t && Date.parse(x.from) < e);
    if (r) out.push(`The ${saClock(m.startsAt)} fixture may run into a closure at ${saClock(r.from)}: ${r.reason}.`);
  }
  for (let i = 1; i < todays.length; i++) {
    if (startMs(todays[i]) - startMs(todays[i - 1]) < TIGHT_MS) {
      out.push(`Fixtures at ${saClock(todays[i - 1].startsAt)} and ${saClock(todays[i].startsAt)} are under four hours apart.`);
    }
  }
  return out;
}

/**
 * The latest pitch report for a ground: of the reports on its fixtures, the most recently filed.
 * @param {{name: string}} ground @param {any[]} matches @param {any[]} reports
 */
export function lastPitchReport(ground, matches, reports) {
  const ids = new Set((matches ?? []).filter((m) => onGround(ground, m)).map((m) => m.id));
  const mine = (reports ?? []).filter((r) => ids.has(r.matchId));
  mine.sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt));
  const r = mine[0];
  return r ? { report: r, match: (matches ?? []).find((m) => m.id === r.matchId) } : null;
}

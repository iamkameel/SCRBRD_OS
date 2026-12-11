/**
 * Grounds, read as a day (Stitch slice 32): the status word on a ground, what is on it today and next, and where
 * two things collide. Pure: it draws on the reads the screen already holds (grounds, fixtures, closures), so it
 * decides nothing about who may see what and holds no schema of its own. A fixture is tied to its ground by the
 * ground's name, as the Fields screen does (the client's match shape carries `venue`, not a ground id).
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

/** The fixtures that are still to be played or being played at a ground, by time. @param {{name: string}} ground @param {any[]} matches */
export function fixturesAt(ground, matches) {
  return (matches ?? [])
    .filter((m) => m.venue && m.venue === ground.name && !m.calledOff && m.status !== "complete" && Number.isFinite(startMs(m)))
    .sort((a, b) => startMs(a) - startMs(b));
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
  if (fixturesAt(ground, matches).some((m) => saDate(m.startsAt) === day)) return { word: "In use today", tone: "amber" };
  return { word: "Free", tone: "emerald" };
}

/** The first fixture on a ground after a day. @param {{name: string}} ground @param {any[]} matches @param {string} day */
export function nextAfter(ground, matches, day) {
  return fixturesAt(ground, matches).find((m) => saDate(m.startsAt) > day) ?? null;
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
    const c = (closures ?? []).find((x) => Date.parse(x.from) <= t && Date.parse(x.to) > t);
    if (c) out.push(`The ${saClock(m.startsAt)} fixture falls in a closure: ${c.reason}.`);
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
  const ids = new Set((matches ?? []).filter((m) => m.venue === ground.name).map((m) => m.id));
  const mine = (reports ?? []).filter((r) => ids.has(r.matchId));
  mine.sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt));
  const r = mine[0];
  return r ? { report: r, match: (matches ?? []).find((m) => m.id === r.matchId) } : null;
}

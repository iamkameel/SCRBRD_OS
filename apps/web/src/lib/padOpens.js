/**
 * The pad opens 30 minutes before the match, never earlier (Kameel, 30 Dec 2026; db/253). The database decides, by its
 * own clock, at every way in; this only says so on the screen, so that a button is never drawn that would be refused.
 * Pure: `now` is passed in (lib/serverClock.js clockNow). apps/web/test/pad-opens.test.mjs holds it, and that the
 * 30 minutes here are the database's.
 */
import { saClock, saDate } from "./saTime.js";

export const OPENS_BEFORE_MS = 30 * 60e3;
/** The refusal's own word, everywhere. */
export const PAD_NOT_OPEN = "pad_not_open";
const DAY = 864e5;

/** "Opens at 09:00"; "Opens tomorrow at 09:00"; "Opens on Saturday at 09:00"; "Opens on 14 February at 09:00". @param {number | string} at @param {number} now */
export function opensWords(at, now) {
  const ms = typeof at === "number" ? at : Date.parse(at), day = saDate(ms), time = saClock(ms);
  if (!day || !time) return "Opens 30 minutes before the match";
  if (day <= String(saDate(now))) return `Opens at ${time}`;
  if (day === saDate(now + DAY)) return `Opens tomorrow at ${time}`;
  const on = /** @type {(o: Intl.DateTimeFormatOptions) => string} */ ((o) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-ZA", { ...o, timeZone: "UTC" }));
  return `Opens on ${ms - now < 6 * DAY ? on({ weekday: "long" }) : on({ day: "numeric", month: "long" })} at ${time}`;
}

/**
 * How long a fixture's pad is still shut, or null where it is open: a match under way, one whose toss is made on its
 * own day, one with no start, and everything that is not a school's fixture on the server (a demonstration, a
 * Practice Match, a Pilot Match).
 * @param {any} m  the fixture (lib/live.js asMatch), or the pad's own cfg
 * @param {number} now
 * @returns {{at: number, words: string} | null}
 */
export function padWait(m, now) {
  if (!m?.live || m.status === "live") return null;
  const start = Date.parse(m.startsAt ?? "");
  if (!Number.isFinite(start)) return null;
  const at = start - OPENS_BEFORE_MS;
  if (now >= at || (m.tossWonBy && saDate(start) === saDate(now))) return null;
  return { at, words: opensWords(at, now) };
}

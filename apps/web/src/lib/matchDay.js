/**
 * WHAT KIND OF MATCH THIS IS TODAY (Kameel, 26 Dec 2026): live, upcoming or
 * completed, by South Africa's day (lib/saTime.js). One rule, here, for every
 * list, card and page that sorts or names a match.
 *
 *   live       being scored, and on its day: any of them, for a match of
 *              several days. One that ran past midnight stays live until it is
 *              finished, or six hours have passed with no ball
 *   upcoming   its day is today and it has not started, or its day is to come;
 *              a postponed one, which waits for its new date
 *   completed  finished or called off; or its day has passed, whatever the
 *              record says
 *
 * THE RECORD IS NOT CHANGED BY A DATE. `match.status` stays what the database
 * says, and the figures, the tables, the careers and "official" go on reading
 * it. A match completed only because its day has passed has no result: it
 * counts for nothing, and pastOf() says which of two it is, in words.
 *
 * Pure, and small: the public pages carry it.
 */
import { saDate } from "./saTime.js";

const HOUR = 3600e3, DAY = 24 * HOUR;
/** How long after midnight, or after its last ball, a match nobody closed is still being played. */
export const OVERNIGHT_MS = 6 * HOUR;

/** How many days a format is played over (the spellings of @scrbrd/scoring's DECLARATION_FORMATS). @param {string | null | undefined} format */
export function daysOf(format) {
  const f = String(format ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  return /** @type {Record<string, number>} */ ({ "two-day": 2, "three-day": 3, "multi-day": 3, "four-day": 4, "five-day": 5, test: 5 })[f] ?? 1;
}

/** The midnight (SA) that ends the match's last day, as an instant; null with no day set. @param {any} m */
function endOf(m) {
  const day = saDate(m?.startsAt ?? null) ?? saDate(m?.date ?? null);
  const t = day ? Date.parse(`${day}T00:00:00+02:00`) : NaN;
  return Number.isFinite(t) ? t + daysOf(m?.format) * DAY : null;
}

/** The first day it was set for, "YYYY-MM-DD", or null. @param {any} m */
export const dayOfMatch = (m) => saDate(m?.startsAt ?? null) ?? saDate(m?.date ?? null);

/**
 * @param {any} m  a fixture (lib/live.js asMatch, publicLog.js asPublicMatch, or a demonstration one); its
 *   `lastBallAt`, where the read gave it, is when its last ball reached SCRBRD
 * @param {number | null} [now]
 * @returns {"live" | "upcoming" | "completed"}
 */
export function kindOf(m, now = Date.now()) {
  const status = m?.status;
  if (status === "complete" || status === "abandoned" || m?.calledOff) return "completed";
  if (status === "postponed") return "upcoming";
  const as = status === "live" ? "live" : "upcoming";
  const end = endOf(m);
  if (end == null || now == null || now < end) return as;
  // Its day has passed. Only a match in play carries on, that night and no longer.
  if (as === "live" && now - end < DAY) {
    const ball = Date.parse(m.lastBallAt ?? "");
    if (now - (Number.isFinite(ball) ? ball : end) < OVERNIGHT_MS) return "live";
  }
  return "completed";
}

/**
 * Completed by its day alone: "unfinished" where balls were scored and nobody
 * closed it, "unscored" where none were; null for every other match.
 * @param {any} m  @param {number | null} [now]  @returns {"unfinished" | "unscored" | null}
 */
export function pastOf(m, now = Date.now()) {
  if (m?.status === "complete" || m?.status === "abandoned" || m?.calledOff || kindOf(m, now) !== "completed") return null;
  return m?.status === "live" ? "unfinished" : "unscored";
}

/** The two, in words: the card's state, and its sentence. */
export const PAST_WORDS = Object.freeze({
  unfinished: { state: "Not finished", text: "It was scored, and nobody finished it" },
  unscored: { state: "No score was kept", text: "Nothing was scored on SCRBRD" },
});

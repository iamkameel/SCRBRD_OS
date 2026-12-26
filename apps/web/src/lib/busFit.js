/**
 * The bus when a match moves (Kameel, 26 Dec 2026): a match's start can be changed and its booked bus keeps the old
 * times. Which buses are still booked, whether one plainly does not fit the start, and the words for both. Said on
 * the reschedule form (views/busStillBooked.jsx) and in the match-day queue (lib/queue.js, O8).
 *
 * No guess about travel time. A bus is wrong only when it leaves after the match starts, or is for another day; one
 * that leaves the day before and is still out when the match starts is an away trip overnight, and is right.
 *
 * Pure: no DOM, no database, no clock.
 */
import { saClock, saDate } from "./saTime.js";

/** @typedef {{ school?: string | null, state?: string, departAt?: string | null, returnAt?: string | null, departedAt?: string | null }} Trip */

/**
 * The school's buses for this fixture that have not left and are not called off, with a time to leave, soonest first.
 * @param {Trip[] | null | undefined} trips  @param {string | null | undefined} school
 */
export function stillBooked(trips, school) {
  return (trips ?? []).filter((t) => t.school === school && !["cancelled", "under_way", "arrived"].includes(t.state ?? "") && !t.departedAt && Number.isFinite(Date.parse(t.departAt ?? "")))
    .sort((a, b) => Date.parse(a.departAt ?? "") - Date.parse(b.departAt ?? ""));
}

const day = (/** @type {number} */ ms) => new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Johannesburg" }).replace(",", "");

/**
 * "day" when the bus is for another day than the match, "late" when it leaves after the start, else null.
 * @param {Trip} trip  @param {number} start  ms
 * @returns {"day" | "late" | null}
 */
export function busMisfit(trip, start) {
  const leaves = Date.parse(trip.departAt ?? "");
  if (saDate(leaves) !== saDate(start)) return leaves < start && Date.parse(trip.returnAt ?? "") > start ? null : "day";
  return leaves > start ? "late" : null;
}

/**
 * What is plainly wrong with this fixture's buses, or null. Once one bus is right, another on a later day is the
 * second day's, not a mistake.
 * @param {Trip[] | null | undefined} trips  @param {string | null | undefined} school  @param {number | null} start  ms
 * @returns {{ count: number, fact: string } | null}
 */
export function busesWrong(trips, school, start) {
  if (start == null) return null;
  const booked = stillBooked(trips, school);
  const oneRight = booked.some((t) => !busMisfit(t, start));
  const wrong = booked.filter((t) => busMisfit(t, start) && !(oneRight && String(saDate(t.departAt)) > String(saDate(start))));
  if (!wrong.length) return null;
  const at = Date.parse(wrong[0].departAt ?? "");
  const fact = busMisfit(wrong[0], start) === "day"
    ? `The bus leaves ${day(at)} at ${saClock(at)}; the match starts ${day(start)} at ${saClock(start)}`
    : `The bus leaves at ${saClock(at)}, after the match starts at ${saClock(start)}`;
  return { count: wrong.length, fact: wrong.length > 1 ? `${fact} · ${wrong.length} buses to change` : fact };
}

/**
 * "The bus is still booked to leave at 07:00", with its day where the match is (or will be) on another.
 * @param {Trip[]} booked  stillBooked()'s  @param {number | null} start  the match's start, or the one about to be saved, ms
 */
export function stillBookedWords(booked, start) {
  const at = Date.parse(booked[0].departAt ?? "");
  const when = `at ${saClock(at)}${start != null && saDate(at) === saDate(start) ? "" : ` on ${day(at)}`}`;
  return booked.length === 1 ? `The bus is still booked to leave ${when}` : `${booked.length} buses are still booked, the first to leave ${when}`;
}

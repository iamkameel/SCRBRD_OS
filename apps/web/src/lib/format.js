import { D } from "../design/tokens.js";
import { saClock, saDate } from "./saTime.js";

// ── DATE HELPERS (must be before any data that uses them) ──
const today   = new Date();

// The SA day of a Date (lib/saTime.js), so "today" is Johannesburg's day and
// matches asMatch()'s `date`, not UTC's (a day behind from 00:00 to 02:00).
const dateStr = (d) => saDate(d);

const addDays = (d,n) => { const x=new Date(d); x.setDate(x.getDate()+n); return x; };

const pctDays = (inj, rtw) => {
  const total = (new Date(rtw)-new Date(inj))/(1000*60*60*24);
  const done  = (today-new Date(inj))/(1000*60*60*24);
  return Math.min(100, Math.max(0, Math.round((done/total)*100)));
};

const initials = (name) => name.split(" ").map(w=>w[0]).join("").slice(0,2).toUpperCase();

const severityColor = (s) => s==="severe"?D.rose:s==="moderate"?D.orange:D.amber;

const fitnessColor  = (f) => f==="fit"?D.emerald:f==="injured"?D.rose:f==="rehab"?D.orange:D.amber;

// ── HUMAN DATES (DESIGN_DIRECTION §3, §5) ──
// "2026-09-26" reads as a row in a spreadsheet; a person reads "Sat 26 Sep".
// Built from a fixed table rather than toLocaleDateString(): Intl's "short"
// month for en-ZA and en-GB both come back "Sept" (four letters), and the
// brief's own wording is the three-letter form. Parsed as UTC midnight, the
// same convention asMatch() already keeps for `date` — a fixture's day never
// rolls backward for a reader west of Greenwich.
const WEEKDAY_SHORT = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MONTH_SHORT   = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

/** "2026-09-26" → "Sat 26 Sep". An absent or unparsable date is an em dash, never blank. */
const humanDate = (isoDate) => {
  if (!isoDate) return "—";
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "—";
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
};

/** "2026-09-26", "10:00" → "Sat 26 Sep · 10:00". No time: just the day. */
const humanDateTime = (isoDate, time) => {
  const day = humanDate(isoDate);
  return time ? `${day} · ${time}` : day;
};

// ── DATES IN WORDS FOR THE PILOT SCREENS (redesign slice 16a) ──
// One family with humanDate above, all on South Africa's calendar (lib/saTime.js), never the UTC day of a
// timestamp. The public pages and the pad keep humanDate / humanDateTime as they were.

const yearOf = (day) => day.slice(0, 4);

/** The SA day, "YYYY-MM-DD", of a day or an instant; null if it is neither. */
const dayOf = (v) => (v == null || v === "" ? null : saDate(v));

/**
 * "Sat 5 Dec"; "Sat 5 Dec 2027" when the day is not in this year (SA's). Takes a day or an instant.
 * @param {unknown} v  @param {number} [now]
 */
const humanDay = (v, now = Date.now()) => {
  const day = dayOf(v);
  if (!day) return "—";
  const words = humanDate(day);
  if (words === "—") return words;
  const here = saDate(now);
  return here && yearOf(day) !== yearOf(here) ? `${words} ${yearOf(day)}` : words;
};

/**
 * A day, or a day and a time, for a fixture or an agenda line: "Today 09:30", "Tomorrow 09:30", otherwise
 * "Sat 5 Dec, 09:30". No time: "Today", "Tomorrow" or the day. `time` is a wall clock already on the SA clock.
 * @param {unknown} v  a day or an instant  @param {string | null} [time]  @param {number} [now]
 */
const humanWhen = (v, time = null, now = Date.now()) => {
  const day = dayOf(v);
  if (!day) return "—";
  const clock = time ?? (typeof v === "string" && v.length <= 10 ? null : saClock(v));
  const here = saDate(now);
  const tomorrow = here ? saDate(new Date(`${here}T12:00:00Z`).getTime() + 24 * 3600e3 - 2 * 3600e3) : null;
  const lead = day === here ? "Today" : day === tomorrow ? "Tomorrow" : null;
  if (lead) return clock ? `${lead} ${clock}` : lead;
  const words = humanDay(day, now);
  return clock ? `${words}, ${clock}` : words;
};

/** A date of birth: "4 Mar 2012". @param {unknown} v */
const humanDob = (v) => {
  const day = dayOf(v);
  const w = day ? humanDate(day) : "—";
  if (w === "—" || !day) return "—";
  return `${w.split(" ").slice(1).join(" ")} ${yearOf(day)}`;
};

/**
 * Whole years on the SA day of `now`, from a date of birth the reader was sent
 * (it arrives null for one who may not read it); null without one.
 * @param {unknown} v @param {unknown} [now]
 */
const ageOn = (v, now = Date.now()) => {
  const born = dayOf(v), here = saDate(now);
  if (!born || !here) return null;
  const years = Number(here.slice(0, 4)) - Number(born.slice(0, 4)) - (here.slice(5) < born.slice(5) ? 1 : 0);
  return years >= 0 ? years : null;
};

/**
 * A boy's age group this year as his roster row carries it (db/260): "Under 15"; 20 is "Over 19". It is what
 * another side's coach reads where his date of birth is not sent. Null without one, and nothing is drawn.
 * @param {number | string | null | undefined} n
 */
const ageGroupWords = (n) => {
  const g = n == null || n === "" ? NaN : Number(n);
  return !Number.isInteger(g) || g < 1 ? null : g > 19 ? "Over 19" : `Under ${g}`;
};

/**
 * A derived figure, or an em dash when there isn't one.
 *
 * Career statistics are computed from the ball log, and several of them are
 * genuinely undefined rather than zero: a batter who has never been dismissed
 * has no average, a player who has not bowled has no economy rate. The read
 * layer sends null for those on purpose.
 *
 * Rendering null directly puts an empty gap where a number goes, which reads
 * as a layout bug rather than as "not applicable" — and `value || "—"` is
 * worse, because it turns a legitimate 0 (a duck, a maiden) into a dash. Only
 * null and undefined become the dash.
 */
const stat = (v, suffix = "") => (v === null || v === undefined ? "—" : `${v}${suffix}`);

/**
 * A count a scorebook may not have recorded (SCRBRD-120 D12): the dash when
 * the figure is null, and "at least N" when it is a lower bound because some
 * innings behind it did not record one (`partial`). 0 stays 0.
 */
const atLeast = (v, partial = false) =>
  (v === null || v === undefined ? "—" : partial ? `at least ${v}` : `${v}`);

/**
 * One small line saying a player's figures include innings from a scorebook,
 * and in how many of them the balls were not recorded. Null when none did.
 * @param {{bookInnings?: number, inningsWithoutBalls?: number}} p  an asCareer() row
 */
const bookNote = (p) => {
  const n = Number(p?.bookInnings ?? 0), m = Number(p?.inningsWithoutBalls ?? 0);
  if (!(n > 0)) return null;
  return `Includes ${n} innings from a scorebook${m > 0 ? `; balls not recorded in ${m}` : ""}.`;
};

/**
 * A field the reader is not cleared for.
 *
 * Masked columns arrive as null — the database decided, per row, that this
 * person may not have them — and rendering null puts a blank where a value
 * goes. A blank reads as missing data: the coach thinks nobody has recorded
 * the diagnosis and goes looking for the physio, when in fact it is recorded
 * and simply not theirs to read.
 *
 * So a withheld field says so. This is not a security control — the value is
 * already absent by the time it reaches the browser, and nothing here could
 * put it back — it is honesty about WHY the space is empty.
 */
const withheld = (v, label = "Not shown at your access level") =>
  (v === null || v === undefined ? label : v);

export { addDays, ageGroupWords, ageOn, atLeast, bookNote, dateStr, fitnessColor, humanDate, humanDateTime, humanDay, humanDob, humanWhen, initials, pctDays, severityColor, stat, today, withheld };

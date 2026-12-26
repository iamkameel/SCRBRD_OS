/**
 * The strips of a square and the lanes of the nets, in words (docs/design/GROUND_STAFF.md §2.3; db/234). Pure.
 *
 * WHAT IS SAID OF REST is what the ground staff typed, or how long since the strip was last played on: nothing here
 * says how long a strip needs, or that one is fresh. Overs come from the scoring log, counted by the server when it is
 * asked; nobody types them. No name, and never a child.
 */
import { dayWords } from "./league.js";
import { saDate } from "./saTime.js";

/**
 * @typedef {{ id: string, groundId: string, kind: "strip" | "lane", number: number, surface: string, state: string, stateSince: string | null, restUntil: string | null, relaidOn: string | null,
 *   saidBy: string | null, saidAt: string, lastOn: string | null, lastBalls: number | null, yearBalls: number, yearMatches: number, nextMatch: string | null, nextAt: string | null, nextSide: string | null, unsent?: boolean }} Strip
 * @typedef {{ id: string, matchId: string, stripId: string | null, saidBy: string, saidAt: string, current: boolean, unsent?: boolean }} Choice
 */

const o = (/** @type {string} */ value, /** @type {string} */ word, /** @type {string} */ picture) => ({ value, word, picture });
export const SURFACES = Object.freeze([o("turf", "Turf", "sprout"), o("artificial", "Artificial", "even"), o("matting", "Matting", "strip"), o("concrete", "Concrete", "square"), o("other", "Other", "circle-help")]);
export const STATES = Object.freeze([o("in_use", "In use", "check"), o("preparing", "Being prepared", "heavy"), o("resting", "Resting", "clock"), o("repair", "Under repair", "hammer"), o("winter", "Winter rest", "umbrella")]);
/** The states a "not before" date belongs to. */
export const LEFT_ALONE = Object.freeze(["resting", "repair", "winter"]);

const DAY = 86400000;
const noon = (/** @type {string} */ day) => Date.parse(`${day}T12:00:00Z`);
/** @param {string} from @param {string} to */
export const daysBetween = (from, to) => Math.round((noon(to) - noon(from)) / DAY);
/** @param {string} day @param {number} n */
export const dayAfter = (day, n) => new Date(noon(day) + n * DAY).toISOString().slice(0, 10);

/** "1 over", "19.3 overs", "4 balls": legal balls, as a scorebook says them. @param {number} balls */
export function oversWords(balls) {
  if (balls < 6) return `${balls} ${balls === 1 ? "ball" : "balls"}`;
  const left = balls % 6;
  return `${Math.floor(balls / 6)}${left ? `.${left}` : ""} ${balls === 6 ? "over" : "overs"}`;
}

const NAMED = /** @type {Record<string, string>} */ ({ strip: "Strip", lane: "Lane" });
/** "Strip 3", "Lane 2". @param {{ kind: string, number: number }} s */
export const stripName = (s) => `${NAMED[s.kind]} ${s.number}`;
const surfaceWord = (/** @type {string} */ v) => SURFACES.find((x) => x.value === v)?.word ?? "Other";
const isSoon = (/** @type {string} */ day, /** @type {string} */ today) => Math.abs(daysBetween(today, day)) < 7;
/** "Sat" within the week, "Sat 3 Jan" beyond it. @param {string} day @param {string} today */
const shortDay = (day, today) => (day === today ? "today" : isSoon(day, today) ? dayWords(day).slice(0, 3) : dayWords(day));

/** Is it left alone on a day: resting, under repair or in its winter rest, and he gave no date or one after that day? @param {Strip} s @param {string} day */
export const isLeftAlone = (s, day) => LEFT_ALONE.includes(s.state) && (!s.restUntil || s.restUntil > day);

/** What its state is, in his words and with his date. @param {Strip} s @param {string} today */
export function stateWords(s, today) {
  const until = s.restUntil ? dayWords(s.restUntil) : null;
  if (s.state === "resting") return !until ? "Resting" : /** @type {string} */ (s.restUntil) > today ? `Resting until ${until}` : `Rested until ${until}`;
  if (s.state === "repair" || s.state === "winter") return `${s.state === "repair" ? "Under repair" : "Winter rest"}${until ? `, not before ${until}` : ""}`;
  if (s.state === "retired") return `Retired${s.stateSince ? ` ${dayWords(s.stateSince)}` : ""}`;
  return s.state === "preparing" ? "Being prepared" : "";
}

/** One line for one strip. @param {Strip} s @param {string} today */
export function stripLine(s, today) {
  const state = stateWords(s, today), out = [];
  const next = s.nextAt ? `${shortDay(/** @type {string} */ (saDate(s.nextAt)), today)}${s.nextSide ? `, ${s.nextSide}` : ""}` : "";
  if (s.surface !== "turf" || s.kind === "lane") out.push(surfaceWord(s.surface));
  if (state) out.push(next && s.state === "preparing" ? `${state} for ${next}` : state);
  if (next && s.state !== "preparing") out.push(`Down for ${next}`);
  if (!state && !next && s.kind === "lane") out.push("In use");
  if (s.kind === "strip") {
    // How long since is said of a turf strip alone: the others have no rest to count (§2.3).
    const ago = s.lastOn ? daysBetween(s.lastOn, today) : 0;
    out.push(!s.lastOn ? "Not played on in the last year" : ago <= 0 ? `Played on today: ${oversWords(s.lastBalls ?? 0)}`
      : `Last played on ${dayWords(s.lastOn)}${s.surface === "turf" ? `, ${ago === 1 ? "yesterday" : `${ago} days ago`}` : ""}: ${oversWords(s.lastBalls ?? 0)}`);
    if (s.yearMatches > 1) out.push(`This year: ${oversWords(s.yearBalls)} in ${s.yearMatches} matches`);
  }
  if (s.relaidOn) out.push(`Relaid ${monthWords(s.relaidOn)}`);
  return `${out.join(". ")}.`;
}

/** "Sep 2026". @param {string} day */
export const monthWords = (day) => new Date(noon(day)).toLocaleDateString("en-ZA", { month: "short", year: "numeric", timeZone: "UTC" });
/** The first of the month `n` months before today's. @param {string} today @param {number} n */
export function monthBack(today, n) {
  const d = new Date(noon(`${today.slice(0, 7)}-01`));
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
}
/** @param {string} day @param {string} today */
export const monthsSince = (day, today) => (Number(today.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(day.slice(5, 7));

/** The one or two words on its picture, and which of four colours it is. @param {Strip} s @param {string} today @returns {{ word: string, tone: "green" | "amber" | "blue" | "grey" }} */
export function stripFace(s, today) {
  if (s.state === "retired") return { word: "Retired", tone: "grey" };
  if (s.state === "repair") return { word: "Repair", tone: "grey" };
  if (s.state === "winter") return { word: "Winter rest", tone: "grey" };
  if (s.state === "resting") return { word: "Resting", tone: "amber" };
  if (s.lastOn === today) return { word: "In use today", tone: "green" };
  if (s.nextAt) return { word: `For ${shortDay(/** @type {string} */ (saDate(s.nextAt)), today)}`, tone: "blue" };
  return s.state === "preparing" ? { word: "Being prepared", tone: "blue" } : { word: "In use", tone: "green" };
}

/** A strip he has said to leave alone, chosen for a match on `day`: told, and never refused (§0, question 11). @param {Strip} s @param {string} day @returns {string} "" when there is nothing to say */
export const warnWords = (s, day) => (isLeftAlone(s, day) ? `${stripName(s)} is ${stateWords({ ...s, stateSince: null }, day).replace(/^./, (c) => c.toLowerCase())}. You can still use it.` : "");

/** The next number nobody has. @param {Strip[]} strips @param {string} kind */
export function nextNumber(strips, kind) {
  const taken = new Set(strips.filter((s) => s.kind === kind && s.state !== "retired").map((s) => s.number));
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

const order = (/** @type {Strip} */ a, /** @type {Strip} */ b) => Number(a.state === "retired") - Number(b.state === "retired") || a.number - b.number;

/**
 * The strips and the choices as this phone knows them: the server's, with what is kept here (or has just gone) laid over
 * them in the order it was said. A refused one changes nothing; the screen says it was refused.
 * @param {{ strips: Strip[], choices: Choice[] }} read @param {Record<string, any>} gone @param {Record<string, any>} kept @param {string} me @param {any[]} matches
 * @returns {{ strips: Strip[], choices: Choice[] }}
 */
export function laidStrips(read, gone, kept, me, matches) {
  const strips = new Map(read.strips.map((s) => [s.id, { ...s }]));
  let choices = read.choices.map((c) => ({ ...c }));
  const said = [...Object.entries(gone).filter(([id]) => !kept[id]).map(([id, e]) => ({ id, e, unsent: false })), ...Object.entries(kept).filter(([, e]) => !e.refused).map(([id, e]) => ({ id, e, unsent: true }))]
    .sort((a, b) => a.e.v - b.e.v);
  for (const { id, e, unsent } of said) {
    const at = new Date(e.at).toISOString(), day = /** @type {string} */ (saDate(e.at));
    if (e.strip) {
      const { stripId, ...put } = e.strip;
      const old = strips.get(stripId) ?? /** @type {any} */ ({ id: stripId, groundId: e.groundId, kind: "strip", surface: "turf", state: "in_use", stateSince: day, restUntil: null, relaidOn: null,
        lastOn: null, lastBalls: null, yearBalls: 0, yearMatches: 0, nextMatch: null, nextAt: null, nextSide: null });
      const moved = put.state && put.state !== old.state;
      strips.set(stripId, { ...old, ...(moved ? { stateSince: day, restUntil: null } : {}), ...put, saidBy: me, saidAt: at, unsent });
    } else if (e.matchId && !choices.some((c) => c.id === id)) {
      const m = matches.find((x) => x.id === e.matchId), to = e.stripId ? strips.get(e.stripId) : null;
      for (const s of strips.values()) if (s.nextMatch === e.matchId) Object.assign(s, { nextMatch: null, nextAt: null, nextSide: null });
      if (to && m?.status === "upcoming" && (!to.nextAt || Date.parse(m.startsAt) < Date.parse(to.nextAt))) Object.assign(to, { nextMatch: m.id, nextAt: m.startsAt, nextSide: m.homeTeam });
      choices = [{ id, matchId: e.matchId, stripId: e.stripId ?? null, saidBy: me, saidAt: at, current: true, unsent }, ...choices.map((c) => (c.matchId === e.matchId ? { ...c, current: false } : c))];
    }
  }
  return { strips: [...strips.values()].sort(order), choices };
}

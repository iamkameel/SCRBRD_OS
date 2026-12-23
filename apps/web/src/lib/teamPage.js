/**
 * A side's page and the list of a school's sides (Stitch slice 30, EXPERIENCE_PASS §3.5): what each says, worked out
 * from rows the reader's own reads returned. Pure: no network, no clock of its own, no child. The views are
 * views/TeamPage.jsx and views/sidesList.jsx.
 *
 * Every figure here carries what it was worked out from, and a rate under the floor (COMPARE_FLOOR legal balls) is
 * not drawn: the count is, with the words the rest of the app uses.
 */
import { childRate } from "./compare.js";
import { saDate } from "./saTime.js";

const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`;
const thousands = (/** @type {number} */ n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => {
  const x = String(a ?? "").trim().toLowerCase();
  return x !== "" && x === String(b ?? "").trim().toLowerCase();
};

// ── The side's fixtures, at either end ──

/** Which end of a fixture the side is at, or null. @param {any} m @param {string} school @param {string} code @returns {"home" | "away" | null} */
export function endOfSide(m, school, code) {
  if (m?.schoolId === school && m.homeTeam === code) return "home";
  return m?.awaySchoolId === school && m.awayTeamCode === code ? "away" : null;
}

/** The side's matches being played, the first to start first. @param {any[]} matches @param {string} school @param {string} code */
export const liveOfSide = (matches, school, code) => (matches ?? [])
  .filter((m) => m?.status === "live" && endOfSide(m, school, code))
  .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));

/** The side's next fixture still to be played, or null. @param {any[]} matches @param {string} school @param {string} code @param {number} now */
export const nextOfSide = (matches, school, code, now) => (matches ?? [])
  .filter((m) => m?.status === "upcoming" && m.startsAt && Date.parse(m.startsAt) > now && endOfSide(m, school, code))
  .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)))[0] ?? null;

// ── Won and lost ──

/**
 * A season's record, from its points (lib/sideSeason.js seasonPoints()): "Won 4, lost 2, tied 1", and the matches it
 * counts. An abandoned match is said and not counted. No percentage. Null words with nothing to count.
 * @param {{result: string | null}[]} points
 * @returns {{played: number, words: string | null, basis: string | null}}
 */
export function sideRecord(points) {
  const n = (/** @type {string} */ r) => (points ?? []).filter((p) => p.result === r).length;
  const off = n("abandoned");
  const played = (points ?? []).filter((p) => p.result).length - off;
  const aside = off ? `; ${off} abandoned, not counted` : "";
  if (!played) return { played: 0, words: null, basis: off ? `${plural(off, "match", "matches")} abandoned, not counted` : null };
  const won = n("won"), lost = n("lost"), tied = n("tied"), drawn = n("draw"), none = n("no_result");
  const other = played - won - lost - tied - drawn - none;
  const words = [`Won ${won}`, `lost ${lost}`, tied && `tied ${tied}`, drawn && `drawn ${drawn}`, none && `no result ${none}`, other > 0 && `other ${other}`]
    .filter(Boolean).join(", ");
  return { played, words, basis: `From ${plural(played, "completed limited-overs match", "completed limited-overs matches")} this account can read${aside}` };
}

/**
 * The side against one opponent, over every season on record: the season read's rows whose opponent is the fixture's
 * own label for the other side. Both ends are in that read, so a match the other school hosted counts too.
 * @param {any[]} rows  asSideSeason() rows  @param {any} match  the next fixture  @param {"home" | "away"} end  the side's
 * @returns {{met: number, words: string, basis: string}}
 */
export function meetings(rows, match, end) {
  const them = end === "home" ? match?.awayLabel ?? match?.awayTeam : match?.homeLabel ?? match?.homeTeam;
  const met = (rows ?? []).filter((r) => same(r?.opponent, them) && r.result && r.result !== "abandoned");
  const basis = "Completed limited-overs matches between the two that this account can read";
  if (!met.length) return { met: 0, words: "They have not met before on SCRBRD, as far as this account can read.", basis };
  const since = met.map((r) => String(saDate(r.startsAt) ?? "").slice(0, 4)).sort()[0];
  const rec = sideRecord(met).words ?? "";
  return { met: met.length, words: `Met ${met.length === 1 ? `once, in ${since}` : `${met.length} times since ${since}`}: ${rec.charAt(0).toLowerCase()}${rec.slice(1)}.`, basis };
}

// ── The table ──

const ORD = new Intl.PluralRules("en", { type: "ordinal" });
const SUFFIX = /** @type {Record<string, string>} */ ({ one: "st", two: "nd", few: "rd", other: "th" });
/** "1st", "2nd", "11th". @param {number} n */
export const ordinal = (n) => `${n}${SUFFIX[ORD.select(n)]}`;

/**
 * The side's place in each competition it is entered in, from the `league` read's rows (the server's rank) and the
 * `competitions` read's names. A side that has played nothing in it has no place yet. One entry per entry.
 * @param {any[]} ladder  asLadderRow() rows  @param {any[]} competitions  @param {string} school  @param {string} code
 * @returns {{id: string, name: string, place: string | null, line: string, basis: string}[]}
 */
export function tablePlaces(ladder, competitions, school, code) {
  const named = new Map((competitions ?? []).map((c) => [c.id, c]));
  return (ladder ?? []).filter((r) => r?.school === school && r.team === code).map((r) => {
    const field = ladder.filter((x) => x.competition === r.competition && (x.division?.id ?? null) === (r.division?.id ?? null));
    const joint = r.rank != null && field.filter((x) => x.rank === r.rank).length > 1;
    const played = Number(r.played ?? 0);
    const c = named.get(r.competition);
    const did = [`won ${r.wins ?? 0}`, `lost ${r.losses ?? 0}`, r.ties && `tied ${r.ties}`, r.draws && `drawn ${r.draws}`, r.noResult && `no result ${r.noResult}`]
      .filter(Boolean).join(", ");
    return {
      id: r.id,
      name: [c?.name ?? "A competition", r.division?.name, c?.season].filter(Boolean).join(" · "),
      place: played > 0 && r.rank != null ? `${joint ? "Joint " : ""}${ordinal(r.rank)} of ${field.length}` : null,
      line: played > 0 ? `Played ${played}: ${did}${r.points != null ? `. ${plural(r.points, "point", "points")}` : ""}` : r.basis === "entered" ? "The schools have entered no result in its table yet, so no place." : "No result counts in its table yet, so no place.",
      basis: r.basis === "entered" ? "As the schools entered it" : "Worked out from each match's result",
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// ── Phases ──

export const PHASES = Object.freeze([["powerplay", "Powerplay"], ["middle", "Middle overs"], ["death", "Death overs"]]);

/**
 * One match's phases for the side and against it. The `phases` read is one match's and numbers the innings it holds
 * 1 and 2 by order, so an innings is matched by its order among the match's own, and only where the read holds every
 * innings; then its balls must be the innings' own balls (`side_season`). One from a paper scorebook has no balls to
 * split, and is null rather than a part shown as the whole.
 * @param {any} row  the match's asSideSeason() row  @param {any[]} read  its asPhases() rows
 * @returns {{for: any, against: any}}
 */
export function matchPhases(row, read) {
  const order = [row?.forInnings, row?.againstInnings].filter((n) => n != null).sort((a, b) => a - b);
  const pick = (/** @type {number | null} */ innings, /** @type {number | null} */ balls) => {
    if (innings == null || balls == null || (read ?? []).length !== order.length) return null;
    const ph = read.find((r) => r.innings === order.indexOf(innings) + 1)?.phases ?? null;
    const sum = PHASES.reduce((t, [k]) => t + (ph?.[k]?.played ? Number(ph[k].balls) || 0 : 0), 0);
    return ph && sum > 0 && sum === balls ? ph : null;
  };
  return { for: pick(row?.forInnings, row?.forBalls), against: pick(row?.againstInnings, row?.againstBalls) };
}

/**
 * The phases of several matches added up, each match by its own powerplay, middle and death overs. The rate is over
 * the legal balls, and only from the floor; the runs, the wickets and the balls are always given.
 * @param {{for: any, against: any}[]} matches  matchPhases() answers
 * @returns {{matches: number, balls: number, for: any[], against: any[]}}
 */
export function phaseSplits(matches) {
  const add = (/** @type {"for" | "against"} */ end) => PHASES.map(([key, label]) => {
    const had = matches.map((m) => m[end]?.[key]).filter((ph) => ph?.played);
    const total = (/** @type {string} */ f) => had.reduce((t, ph) => t + (Number(ph[f]) || 0), 0);
    const balls = total("balls"), runs = total("runs"), wickets = total("wickets");
    const rate = childRate(balls ? ((6 * runs) / balls).toFixed(2) : null, balls);
    return { key, label, runs, wickets, balls, innings: had.length, rate: rate.held ? null : rate.text, count: rate.held ? rate.text : rate.count };
  }).filter((p) => p.balls > 0);
  const used = matches.filter((m) => m.for || m.against);
  const sides = { for: add("for"), against: add("against") };
  return { matches: used.length, balls: [...sides.for, ...sides.against].reduce((t, p) => t + p.balls, 0), ...sides };
}

/**
 * What the phases rest on: "From 4 of the last 5 completed matches, 912 balls. 1 left out: …".
 * @param {{matches: number, balls: number}} splits  @param {number} asked  matches asked for  @param {number} failed  reads that did not answer
 */
export function phaseBasis(splits, asked, failed = 0) {
  const out = asked - failed - splits.matches;
  const of = asked === 1 ? "the 1 completed match" : splits.matches === asked ? `the last ${asked} completed matches` : `${splits.matches} of the last ${asked} completed matches`;
  return `From ${of} this season, ${thousands(splits.balls)} legal balls, each match by its own overs.${
    out > 0 ? ` ${out} left out: not every ball was recorded ball by ball.` : ""}`;
}

// ── A school's sides ──

/**
 * The sides in the list's order: the reader's own first, then the rest. On a phone the rest wait behind one button.
 * @param {string[]} sides  @param {string[]} held  the sides he holds
 * @returns {{first: string[], rest: string[]}}
 */
export function sidesFirst(sides, held) {
  const mine = held.filter((t) => sides.includes(t));
  return { first: mine, rest: sides.filter((t) => !mine.includes(t)) };
}

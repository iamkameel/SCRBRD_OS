/**
 * MY PROFILE'S FIGURES, worked out from the rows the page has already read (views/me/career.jsx): what stands on the
 * board, each innings with its way out, each time he bowled, and his best five with the ball. Pure, so
 * apps/web/test/career-page.test.mjs proves it under plain node. It reads nothing and decides nobody's reach: a row
 * that did not come is not here, and a figure the scorebook left out stays null and is said, never drawn as nought.
 */
import { appearancesOf } from "./journey.js";

/** How a boy was out, in the words of a scorecard. @type {Record<string, string>} */
const WAY = { bowled: "bowled", caught: "caught", lbw: "lbw", run_out: "run out", stumped: "stumped", hit_wicket: "hit wicket",
  hit_ball_twice: "hit the ball twice", obstructing: "obstructing the field", obstructing_field: "obstructing the field", timed_out: "timed out",
  handled_ball: "handled the ball", retired_out: "retired out" };
/** @param {string | null | undefined} how */
export const wayOut = (how) => (how ? WAY[how] ?? how.replace(/_/g, " ") : null);

/** "Not out", the way he was out where it is known, else "Out". @param {{ out: boolean, howOut?: string | null }} r */
export const howOutWords = (r) => (r.out ? wayOut(r.howOut) ?? "out" : "not out");

const newest = (/** @type {any} */ a, /** @type {any} */ b) =>
  String(b.startsAt ?? "").localeCompare(String(a.startsAt ?? "")) || String(b.matchId).localeCompare(String(a.matchId)) || b.innings - a.innings;
const at = (/** @type {any} */ r) => `${r.matchId}:${r.innings}`;

/** Every innings he batted, newest first, each with how he was out in it. @param {any[]} lines @param {any[]} figures */
export function battingLines(lines, figures) {
  const how = new Map((figures ?? []).filter((f) => f.howOut).map((f) => [at(f), f.howOut]));
  return (lines ?? []).map((r) => ({ ...r, howOut: how.get(at(r)) ?? null })).sort(newest);
}

/** Every innings he bowled in, newest first. @param {any[]} figures */
export const bowlingLines = (figures) => (figures ?? []).filter((f) => f.bowled).sort(newest);

/** Better with the ball: more wickets, then fewer runs, then the later day. @param {any} a @param {any} b */
const better = (a, b) => (b.wickets ?? 0) - (a.wickets ?? 0) || (a.conceded ?? 1e9) - (b.conceded ?? 1e9) || newest(a, b);
/** His best with the ball, up to five, and only those with a wicket in them. @param {any[]} bowled */
export const bestWithBall = (bowled) => [...(bowled ?? [])].filter((f) => f.wickets > 0).sort(better).slice(0, 5);

/** "3/21", or the wickets alone where the book did not say the runs. @param {any} f */
export const figureOf = (f) => (f.conceded == null ? `${f.wickets ?? 0} ${f.wickets === 1 ? "wicket" : "wickets"}` : `${f.wickets ?? 0}/${f.conceded}`);

/**
 * What stands on the board beside his career row: each null until the read behind it has answered.
 * @param {{ career: any, seasons: any[] | null, bat: any[] | null, bowl: any[] | null }} p
 */
export function boardOf({ career, seasons, bat, bowl }) {
  const top = bat?.length ? [...bat].sort((a, b) => b.runs - a.runs || Number(a.out) - Number(b.out))[0] : null;
  const best = bowl?.length ? [...bowl].sort(better)[0] : null;
  return {
    // The server's count: a match he was on the sheet for and neither batted nor bowled in is a match he played.
    matches: career?.matches ?? null,
    innings: bat ? bat.length : null,
    bowled: bowl ? bowl.length : null,
    runs: career ? career.runs : null,
    wickets: career ? career.wkts : null,
    highest: top ? `${top.runs}${top.out ? "" : "*"}` : null,
    best: best ? figureOf(best) : null,
    fifties: bat ? bat.filter((r) => r.runs >= 50 && r.runs < 100).length : null,
    hundreds: bat ? bat.filter((r) => r.runs >= 100).length : null,
    catches: seasons ? seasons.reduce((n, s) => n + (s.catches ?? 0), 0) : null,
  };
}

/** The day of his first match that these rows know of; null with none. @param {(any[] | null | undefined)[]} lists @param {string | null} [cap] */
export function firstDay(lists, cap = null) {
  const days = lists.flatMap((l) => (l ?? []).map((r) => r.startsAt)).filter(Boolean).map((d) => new Date(d).getTime());
  if (cap) days.push(new Date(cap).getTime());
  const first = Math.min(...days);
  return Number.isFinite(first) ? new Date(first) : null;
}

/** "Matches since March 2024". @param {Date | null} d */
export const sinceWords = (d) => (d ? `Matches since ${d.toLocaleDateString("en-ZA", { month: "long", year: "numeric", timeZone: "Africa/Johannesburg" })}` : null);

/** His cap for one side, from the recognition read: its number, his games in it and the day of the first; null with none. @param {any[]} rows @param {string | null | undefined} side */
export function capOf(rows, side) {
  const c = (rows ?? []).find((r) => r.family === "cap" && r.sideCode === side);
  return c ? { capNo: c.value, appearances: appearancesOf(c.label), firstOn: c.on ?? null } : null;
}

/** Nothing on his record yet: he has batted in nothing, bowled in nothing and no season holds a row of his. */
export const isNew = (/** @type {{ career: any, seasons: any[], bat: any[], bowl: any[] }} */ { career, seasons, bat, bowl }) =>
  !bat.length && !bowl.length && !seasons.length && !(career && (career.runs || career.wkts || career.innings || career.ballsBowled));

const byDay = (/** @type {any} */ a, /** @type {any} */ b) => String(a.on ?? "").localeCompare(String(b.on ?? ""));
/**
 * His firsts and landmarks, newest first: the first of each thing, his highest score and best bowling, and each big
 * total of runs and wickets. Not every fifty: those are in his innings. `sealed` is the recognition read's word for a
 * match the scorer has confirmed; null where the row comes from his own lines and the read says nothing of it.
 * @param {{ miles: any[], bat: any[], bowl: any[], sealed: (m: any) => boolean }} p
 */
export function landmarks({ miles, bat, bowl, sealed }) {
  const out = /** @type {any[]} */ ([]), old = [...(miles ?? [])].sort(byDay);
  const first = (/** @type {string} */ kind, /** @type {(m: any) => string} */ words) => { const m = old.find((x) => x.kind === kind); if (m) out.push({ key: `first-${kind}`, words: words(m), matchId: m.matchId, opponent: m.opponent, on: m.on, sealed: sealed(m) }); };
  first("fifty", (m) => `First fifty (${m.value})`);
  first("hundred", (m) => `First hundred (${m.value})`);
  first("five_for", (m) => `First five-for (${m.value} wickets)`);
  first("hat_trick", () => "First hat-trick");
  for (const m of old) if (["career_runs", "career_wickets", "caps"].includes(m.kind)) out.push({ key: `${m.kind}-${m.value}`, words: m.kind === "career_runs" ? `${m.value} runs` : m.kind === "career_wickets" ? `${m.value} wickets` : `${m.value} caps`, matchId: m.matchId, opponent: m.opponent, on: m.on, sealed: sealed(m) });
  const line = (/** @type {string} */ key, /** @type {string} */ words, /** @type {any} */ r) => out.push({ key, words, matchId: r.matchId, opponent: null, on: String(r.startsAt ?? "").slice(0, 10) || null, sealed: null });
  const wicket = [...(bowl ?? [])].reverse().find((f) => f.wickets > 0);
  if (wicket) line("first-wicket", "First wicket", wicket);
  const top = [...(bat ?? [])].sort((a, b) => b.runs - a.runs || Number(a.out) - Number(b.out))[0], best = bestWithBall(bowl ?? [])[0];
  if (top?.runs > 0) line("highest", `Highest score, ${top.runs}${top.out ? "" : "*"}`, top);
  if (best) line("best", `Best bowling, ${figureOf(best)}`, best);
  return out.sort((a, b) => byDay(b, a));
}

/**
 * One line of his record, in plain words: how it is known, by whom, when and at which school. The read's own word
 * (derived, verified, asserted, seeded) is never shown. `day` words a date.
 * @param {{ on?: string | null, source?: string | null, recordedBy?: string | null, confidence?: string | null }} l @param {(d: string) => string} day
 */
export function recordWords(l, day) {
  const by = l.recordedBy === "the ball log" ? "the scorer's book" : l.recordedBy, on = l.on ? ` on ${day(l.on)}` : "";
  const how = l.confidence === "derived" ? `Worked out from ${by ?? "the match record"}${l.on ? `, first${on}` : ""}`
    : l.confidence === "verified" ? `Confirmed by ${by ?? "the school"}${on}`
    : l.confidence === "asserted" ? `As told by ${by ?? "the school"}${on}, not confirmed yet`
    : `Entered by the school${on}, not confirmed yet`;
  return [how, l.source].filter(Boolean).join(" · ");
}

/**
 * CAREER IN FULL: every figure the career read gives, in one place, batting then bowling then fielding. `rate` words a
 * rate as the board does (lib/figureWords.js rateOrCount: two places, a reason where there is none). Under 30 balls the
 * count a rate rests on is here already, and stands alone; the economy gives way to his overs. A count some innings did not record says "at least"; one no innings recorded says so.
 */
const some = (/** @type {[string, string][]} */ rows) => rows.filter(([, v]) => v !== "0");
const least = (/** @type {number | null} */ n, /** @type {boolean} */ some) => (n == null ? "not recorded" : some ? `at least ${n}` : String(n));
/** @param {any} c  the career row  @param {any[]} seasons  @param {(kind: string, row: any) => { label: string, text: string, count?: boolean }} rate
 *  @param {boolean} [bowls]  whether he has bowled a ball, a wide with it (lib/careerStory.js doneOf) */
export function careerInFull(c, seasons, rate, bowls = c?.ballsBowled > 0 || c?.wkts > 0) {
  if (!c) return [];
  const r = (/** @type {string} */ k) => { const w = rate(k, c); return w.count && k !== "econ" ? [] : [[w.label, w.text]]; };
  const add = (/** @type {string} */ k) => (seasons ?? []).reduce((n, s) => n + (s[k] ?? 0), 0);
  const kept = add("inningsKept");
  return [
    { title: "Batting", rows: [["Innings", String(c.innings)], ["Runs", String(c.runs)], ["Balls faced", least(c.ballsFaced, c.inningsWithoutBalls > 0)], ["Times out", String(c.dismissals)], ...r("avg"), ...r("sr"),
      ["Fours", least(c.fours, c.inningsWithoutBoundaries > 0)], ["Sixes", least(c.sixes, c.inningsWithoutBoundaries > 0)]] },
    ...(bowls ? [{ title: "Bowling", rows: [["Wickets", String(c.wkts)], ["Balls bowled", String(c.ballsBowled)], ["Runs conceded", String(c.runsConceded)], ...r("bowlAvg"), ...r("econ"),
      ...some([["Wides", least(c.wides, c.bowlingWithoutExtras > 0)], ["No-balls", least(c.noBalls, c.bowlingWithoutExtras > 0)]])] }] : []),
    // Nought in the field says nothing of him: the log names a catcher only where somebody recorded one.
    { title: "In the field", rows: some([["Catches", String(add("catches"))], ["Run outs", String(add("runOuts"))],
      ["Innings kept wicket", String(kept)], ["Catches keeping wicket", String(add("keepingCatches"))], ["Stumpings", String(add("stumpings"))]]) },
  ].filter((g) => g.rows.length);
}
/** Every field of the career read this page leaves off the full list, and why (apps/web/test/career-page.test.mjs holds the two to the read). */
export const NOT_IN_FULL = Object.freeze({
  id: "who he is", matches: "on the board, with what counts as one", name: "on the band", team: "on the band", school: "on the band", live: "not a figure",
  form: "every innings is listed, newest first", bookInnings: "said under the board, with what the figures rest on",
  inningsWithoutBalls: "said as \"at least\"", runsWithoutBalls: "taken off before the strike rate, as before", inningsWithoutBoundaries: "said as \"at least\"", bowlingWithoutExtras: "said as \"at least\"",
});

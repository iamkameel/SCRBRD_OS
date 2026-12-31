/**
 * A CAREER AS A STORY, worked out from the innings the page has already read (views/me/story.jsx): what each match added,
 * where his landmarks fell, and his best day. Pure, so apps/web/test/career-story.test.mjs proves it under plain node.
 * It reads nothing, compares him with nobody and calls no innings good or bad.
 */
import { bestWithBall, figureOf } from "./careerPage.js";

const oldest = (/** @type {any} */ a, /** @type {any} */ b) =>
  String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")) || String(a.matchId).localeCompare(String(b.matchId)) || a.innings - b.innings;
const seasonOf = (/** @type {any} */ r) => String(r.season ?? String(r.startsAt ?? "").slice(0, 4));

/** The totals worth a flag, by what is counted. */
const TOTALS = { bat: [500, 1000, 2000, 3000, 5000], bowl: [25, 50, 100, 150, 200] };

/**
 * Each innings oldest first: what it was worth (`v`), and what it all came to by then (`total`).
 * @param {any[]} rows  battingLines() or bowlingLines()
 * @param {"bat" | "bowl"} kind
 */
export function runningTotal(rows, kind) {
  let total = 0;
  return [...(rows ?? [])].sort(oldest).map((r, i) => {
    const v = (kind === "bat" ? r.runs : r.wickets) ?? 0;
    total += v;
    return { key: `${r.matchId}:${r.innings}`, i, v, total, season: seasonOf(r), row: r };
  });
}

/** Where each season starts and ends along the line, oldest first. @param {{ i: number, season: string }[]} line */
export function seasonsAlong(line) {
  const out = /** @type {{ season: string, from: number, to: number }[]} */ ([]);
  for (const p of line) {
    const last = out[out.length - 1];
    if (last?.season === p.season) last.to = p.i; else out.push({ season: p.season, from: p.i, to: p.i });
  }
  return out;
}

/**
 * His landmarks, each on the innings it came in: the first fifty and the first hundred, or the first wicket and the first
 * five in an innings; then each big total.
 * @param {ReturnType<typeof runningTotal>} line @param {"bat" | "bowl"} kind
 */
export function flagsOf(line, kind) {
  const out = /** @type {{ i: number, words: string }[]} */ ([]);
  const put = (/** @type {any} */ p, /** @type {string} */ words) => { if (p) out.push({ i: p.i, words }); };
  if (kind === "bat") {
    const hundred = line.find((p) => p.v >= 100);
    put(line.find((p) => p.v >= 50 && p.v < 100), "First 50");
    put(hundred, "First 100");
  } else {
    put(line.find((p) => p.v >= 1), "First wicket");
    put(line.find((p) => p.v >= 5), "First five");
  }
  for (const t of TOTALS[kind]) put(line.find((p) => p.total >= t), `${t}`);
  return out.sort((a, b) => a.i - b.i);
}

/** The one innings he will tell people about; null until he has scored a run or taken a wicket. @param {any[]} rows @param {"bat" | "bowl"} kind */
export function bestDay(rows, kind) {
  if (kind === "bowl") {
    const r = bestWithBall(rows)[0];
    return r ? { row: r, figure: figureOf(r) } : null;
  }
  const r = [...(rows ?? [])].sort((a, b) => b.runs - a.runs || Number(a.out) - Number(b.out) || oldest(b, a))[0];
  return r && r.runs > 0 ? { row: r, figure: String(r.runs) } : null;
}

/**
 * The shots of one innings that scored, and its fours and sixes. The count is given only where the placed shots come to
 * every run he made: with one missing, a count of boundaries would be a guess.
 * @param {any[]} shots  player_shot_points, one boy's @param {any} row
 */
export function shotsOf(shots, row) {
  const his = (shots ?? []).filter((s) => s.matchId === row?.matchId && s.innings === row?.innings && Number(s.value) > 0 && s.type === "run" && (s.theta != null || s.seg != null));
  const all = his.reduce((n, s) => n + Number(s.value), 0) === row?.runs;
  return { shots: his, fours: all ? his.filter((s) => Number(s.value) === 4).length : null, sixes: all ? his.filter((s) => Number(s.value) === 6).length : null };
}

/** What he is there for: a keeper and a batter are asked to bowl on a day; for anybody else the ball is his own craft too. */
export const bowlsByTrade = (/** @type {string | null | undefined} */ role) => !/^(bat|keep)/i.test(role ?? "");
/**
 * Which part of the game his page opens on, and his board leads with: a bowler's the ball, everyone else's the bat; a
 * keeper's over does not change his. Until he has batted it is what he has done instead, and never a nought: his wickets,
 * a dismissal behind the stumps, a catch, then the balls he bowled or the innings he kept; a keeper's gloves first.
 * @param {string | null | undefined} role @param {any[]} bat @param {any[]} bowl
 * @param {{ field?: any, keep?: any }} [hands]  handsOf(), once every figure is read
 * @returns {"bat" | "bowl" | "field" | "keep"}
 */
export function leadsWith(role, bat, bowl, { field = null, keep = null } = {}) {
  const w = (bowl ?? []).some((r) => r.wickets > 0);
  if ((bat ?? []).length) return /bowl/i.test(role ?? "") && w ? "bowl" : "bat";
  const gloves = !!keep && keep.a + keep.b > 0;
  if (gloves && /keep/i.test(role ?? "")) return "keep";
  return w ? "bowl" : gloves ? "keep" : field ? "field" : keep ? "keep" : (bowl ?? []).some((r) => r.balls > 0) ? "bowl" : "bat";
}
/** What his drawing shows him doing: what he is there for, and until he has batted the gloves or the ball his board leads with. @param {string | null | undefined} role @param {"bat" | "bowl" | "field" | "keep"} leads @param {boolean} batted */
export const drawnAs = (role, leads, batted) => (!batted && (leads === "keep" || leads === "bowl") ? leads : role);
/**
 * The one figure a board leads with, and its noun.
 * @param {"bat" | "bowl" | "field" | "keep"} leads @param {any} career @param {any} hands  handsOf() for `leads`
 * @returns {{ n: number, noun: string, of: "runs" | "wickets" | "balls" | "hands" }}
 */
export function leadFigure(leads, career, hands) {
  const said = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => ({ n, noun: n === 1 ? one : many });
  if (leads === "bat") return { ...said(career?.runs ?? 0, "run", "runs"), of: "runs" };
  if (leads === "bowl") return career && !career.wkts && !career.innings ? { ...said(career.ballsBowled, "ball bowled", "balls bowled"), of: "balls" } : { ...said(career?.wkts ?? 0, "wicket", "wickets"), of: "wickets" };
  const { a = 0, b = 0, kept = 0 } = hands ?? {}, keep = leads === "keep";
  const say = !(a + b) ? said(kept, "innings kept", "innings kept") : !b ? said(a, keep ? "catch behind" : "catch", keep ? "caught behind" : "catches") : !a ? said(b, keep ? "stumping" : "run out", keep ? "stumpings" : "run outs")
    : said(a + b, "", keep ? "caught behind and stumped" : "catches and run outs");
  return { ...say, of: "hands" };
}

/**
 * What he did in the field or behind the stumps, season by season, oldest first, from career_by_season's own counts
 * (db/150, db/68): `a` his catches, `b` his run outs or his stumpings. A catch he took keeping is one of his catches in
 * the field's count too, as it is in the season's tables. A season with neither is not in it; null with none at all,
 * and an innings behind the stumps that brought him neither is still an innings he kept.
 * @param {any[]} seasons @param {"field" | "keep"} kind
 */
export function handsOf(seasons, kind) {
  const n = (/** @type {unknown} */ v) => Number(v ?? 0);
  const rows = (seasons ?? []).map((s) => (kind === "keep" ? { season: String(s.season), a: n(s.keepingCatches), b: n(s.stumpings), kept: n(s.inningsKept) } : { season: String(s.season), a: n(s.catches), b: n(s.runOuts), kept: 0 }))
    .sort((x, y) => x.season.localeCompare(y.season));
  const sum = (/** @type {"a" | "b" | "kept"} */ k) => rows.reduce((t, r) => t + r[k], 0);
  const all = { a: sum("a"), b: sum("b"), kept: sum("kept") };
  return all.a + all.b + all.kept > 0 ? { ...all, rows: rows.filter((r) => r.a + r.b > 0) } : null;
}

/**
 * His best match in the field or behind the stumps: the most he had a hand in, the later one where two are level. Null
 * until a match has two: one catch is said already, in his figures.
 * @param {any[]} matches  fielding_by_match, one boy's @param {"field" | "keep"} kind
 */
export function bestHands(matches, kind) {
  const of = (/** @type {any} */ m) => (kind === "keep" ? { a: m.keepingCatches, b: m.stumpings } : { a: m.catches, b: m.runOuts });
  const top = (matches ?? []).map((m) => ({ row: m, ...of(m) })).sort((x, y) => y.a + y.b - x.a - x.b || String(y.row.startsAt ?? "").localeCompare(String(x.row.startsAt ?? "")))[0];
  return top && top.a + top.b > 1 ? top : null;
}

/**
 * What he has done with the ball and with the gloves, asked once and told to every part of the page, so that the tab, the
 * board's row, the season's lines, Career in full and the schools' switch come together, and go together if the ball
 * that brought them is undone (Kameel, 30 Dec 2026: "only when that happens, then those stats become relevant").
 * @param {{ bowl: any[] | null, seasons: any[], career: any }} p  `bowl`: null for a reader who is given no innings of his
 */
export function doneOf({ bowl, seasons, career }) {
  return { bowls: bowl ? bowl.length > 0 : Number(career?.ballsBowled ?? 0) > 0 || Number(career?.wkts ?? 0) > 0,
    keeps: (seasons ?? []).some((s) => s.inningsKept > 0 || s.keepingCatches > 0 || s.stumpings > 0) };
}

/**
 * The parts of the game his page can be turned to: his own craft first, then the field, which is everybody's, then what
 * he was asked to do on a day, once he has done it. A keeper's gloves are his from the start.
 * @param {{ role: string | null | undefined, bowls: boolean, keeps: boolean }} p
 * @returns {("bat" | "bowl" | "field" | "keep")[]}
 */
export function partsOf({ role, bowls, keeps }) {
  const keeper = /keep/i.test(role ?? ""), trade = bowlsByTrade(role);
  return /** @type {any} */ (["bat", keeper && "keep", trade && bowls && "bowl", "field", !trade && bowls && "bowl", !keeper && keeps && "keep"].filter(Boolean));
}

/**
 * Where each flag flies: to the left of its pole, over what is behind it, or to the right where the left edge is too
 * near; clear of the line under it and of every flag before it.
 * @param {{ x: number, w: number }[]} flags  in order along the line, `w` the flag's width
 * @param {{ x: number, y: number }[]} line  the points of the line, `y` downwards
 * @param {{ height?: number, lift?: number, gap?: number }} [o]
 * @returns {{ left: number, top: number, right: boolean }[]}  each flag's left edge and its top
 */
export function placeFlags(flags, line, { height = 20, lift = 10, gap = 5 } = {}) {
  const put = /** @type {{ left: number, end: number, top: number }[]} */ ([]);
  return flags.map((f) => {
    const right = f.x - f.w < 0, left = right ? f.x : f.x - f.w, end = left + f.w;
    // The highest the line comes behind it, half a step either side.
    let top = Math.min(...line.filter((p) => p.x >= left - 8 && p.x <= end + 8).map((p) => p.y)) - lift - height;
    for (let hit = true; hit;) {
      const on = put.find((p) => p.left < end + gap && left < p.end + gap && Math.abs(p.top - top) < height + gap);
      if (on) top = on.top - height - gap; else hit = false;
    }
    put.push({ left, end, top });
    return { left, top, right };
  });
}

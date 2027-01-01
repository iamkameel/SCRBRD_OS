/**
 * WHERE HE HITS IT, AND HOW HE MEETS IT: the arithmetic (docs/design/PLAYING_AREAS.md).
 * Pure functions over balls a screen has already been sent. They read nothing and hold nothing back: what a reader may
 * not have was not sent (db/262). apps/web/test/playing-areas.test.mjs proves them.
 *
 * A DOT IS NOT A 0. A ball he hit for no run is one thing; one he left or missed, or that came off his pads, is another
 * and is never in a count of what he hit. A ball he hit with no place recorded is counted and said, never drawn.
 *
 * WHAT COUNTS AS HIT (hitOf):
 *   - runs off the bat from a fair ball
 *   - no run, and the record says the bat met it: a clean hit or an edge; the 0 key where how was not asked
 *     (hitForNone()); or a place, with nothing that says the bat missed it, as balls were scored before how he met it
 *     was asked
 *   - a ball he was out to only where the record says he hit it: how he met it, runs off the bat, or a catch
 * Never a wide, a no-ball, a bye or a leg bye. Runs off a no-ball are his and are not here, so a screen that sets these
 * runs beside his own says so.
 */
import { NO_STROKE, SECTORS, batterSector, hitForNone, runsOffBat } from "@scrbrd/scoring";
import { AREAS, ballArea, isPlaced } from "../scorer/wagonAnalysis.mjs";

const MET = new Set(["middle", "outside_edge", "inside_edge", "top_edge"]);
/** Before 27 Dec 2026 the pad put an edge in the shot's place: it still says the bat met it. */
const EDGED = new Set(["inside_edge", "outside_edge", "top_edge", "leading_edge", "hit_glove"]);

/** Fewer balls than this are said one by one, with no picture: they are no pattern. */
export const FEW = 6;

/**
 * Did he hit it, and did it score? `told` false: rows that carry neither how the bat met it nor how he was out (his
 * wheel across innings), so a ball he was out to is never claimed.
 * @param {any} b @param {{ told?: boolean }} [o]
 * @returns {"scored" | "none" | null}
 */
export function hitOf(b, { told = true } = {}) {
  const type = b?.type ?? "run";
  if (type === "W") {
    if (!told) return null;
    const ran = runsOffBat(b) > 0;
    const hit = b.dismissal === "caught" || (b.contact != null ? MET.has(b.contact) : ran || EDGED.has(b.shot));
    return hit ? (ran ? "scored" : "none") : null;
  }
  if (type !== "run") return null;
  if (Number(b.value) > 0) return "scored";
  if (b.contact != null) return MET.has(b.contact) ? "none" : null;
  if (NO_STROKE.has(b.shot)) return null;
  return isPlaced(b) || hitForNone(b) || EDGED.has(b.shot) ? "none" : null;
}

/**
 * The ten areas round the field, clockwise from behind the batter, each an arc of it for a right-hander: the eight the
 * wagon wheel names, and the two straight ones, so that every placed ball is in one of them.
 * @type {readonly { key: string, label: string, from: number, to: number }[]}
 */
export const TEN_AREAS = Object.freeze((() => {
  const areaOf = (/** @type {number} */ seg) => ballArea({ seg }, "R").area ?? SECTORS[seg].key;
  const words = { straight_behind: "Behind", straight: "Straight" };
  const out = /** @type {{ key: string, label: string, from: number, to: number }[]} */ ([]);
  for (const s of SECTORS) {
    const key = areaOf(s.seg), last = out[out.length - 1];
    if (last?.key === key) last.to += 30;
    else out.push({ key, label: AREAS.find((a) => a.key === key)?.label ?? words[/** @type {"straight"} */ (key)], from: s.angle - 15, to: s.angle + 15 });
  }
  return out.map((a) => Object.freeze(a));
})());
/** Every sector's place in TEN_AREAS. */
const AT = SECTORS.map((s) => TEN_AREAS.findIndex((a) => s.angle > a.from && s.angle < a.to));

const blank = () => TEN_AREAS.map((a) => ({ ...a, balls: 0, scored: 0, none: 0, runs: /** @type {number | null} */ (0) }));

/**
 * The balls he (or a side) hit, by area. What the areas hold and what had no place come to `hit`, always.
 * @param {any[]} balls @param {{ handOf?: (b: any) => string, told?: boolean }} [o]  `handOf`: the hand of whoever played it
 */
export function areasOf(balls, { handOf = () => "R", told = true } = {}) {
  const areas = blank(), unplaced = { scored: 0, none: 0, runs: 0 };
  let hit = 0, scored = 0, none = 0, runs = 0, outs = 0, noBallRuns = 0;
  for (const b of balls ?? []) {
    const how = hitOf(b, { told });
    if (!how) {
      if ((b.type ?? "run") === "W" && isPlaced(b)) outs += 1;
      if (b.type === "Nb") noBallRuns += runsOffBat(b);
      continue;
    }
    const n = how === "scored" ? runsOffBat(b) : 0;
    hit += 1; runs += n;
    if (how === "scored") scored += 1; else none += 1;
    const sector = isPlaced(b) ? ballArea(b, handOf(b) === "L" ? "L" : "R").sector : null;
    if (sector == null) { unplaced[how] += 1; unplaced.runs += n; continue; }
    const a = areas[AT[sector]];
    a.balls += 1; a[how] += 1; a.runs = Number(a.runs) + n;
  }
  return { areas, hit, scored, none, runs, unplaced, placed: hit - unplaced.scored - unplaced.none, outs, noBallRuns };
}

/**
 * The server's own chart of a side once a match is over: scoring shots by sector, no runs and no dots. Its sectors are
 * the field's as it was tapped, so an area has a name only where everybody who batted stands the same way round: a
 * left-hander's cover lies where a right-hander's mid-wicket does. Null where both hands batted.
 * @param {{ sector: number, shots: number }[]} sectors @param {string[]} hands  of everybody who batted
 */
export function areasFromSectors(sectors, hands) {
  const one = [...new Set(hands.map((h) => (h === "L" ? "L" : "R")))];
  if (one.length !== 1) return null;
  const areas = blank().map((a) => ({ ...a, runs: null }));
  let hit = 0;
  for (const s of sectors ?? []) {
    const own = batterSector(s.sector, one[0]);
    if (own == null) continue;
    const a = areas[AT[own]];
    a.balls += s.shots; a.scored += s.shots; hit += s.shots;
  }
  return { areas, hit, scored: hit, none: 0, runs: null, unplaced: { scored: 0, none: 0, runs: 0 }, placed: hit, outs: 0, noBallRuns: 0, hand: one[0] };
}

const count = (/** @type {number} */ n, /** @type {string} */ one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (/** @type {string[]} */ w) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}`);

/** What one area holds, in words. @param {any} a @param {boolean} every  every ball hit, or the scoring shots alone */
export function areaWords(a, every) {
  const n = every ? a.balls : a.scored;
  return [count(n, every ? "ball" : "shot"), a.runs == null ? null : count(a.runs, "run"), every ? `${a.none} for no run` : null].filter(Boolean).join(", ");
}

/** The areas nothing went to, in one line; null where there are none, or nothing at all. @param {any[]} areas @param {boolean} every */
export function emptyWords(areas, every) {
  const none = areas.filter((a) => (every ? a.balls : a.scored) === 0);
  return none.length && none.length < areas.length ? `None ${list(none.map((a) => (a.key === "straight_behind" ? "behind the wicket" : a.key === "straight" ? "straight" : `to ${a.label.toLowerCase()}`)))}.` : null;
}

/** The balls he hit that had no place, said once; null where every one had. @param {ReturnType<typeof areasOf>} t @param {boolean} every */
export function unplacedWords(t, every) {
  const n = every ? t.unplaced.scored + t.unplaced.none : t.unplaced.scored;
  if (!n) return null;
  return `${count(n, every ? "ball" : "scoring shot")} had no place recorded${t.unplaced.runs ? `, for ${count(t.unplaced.runs, "run")}` : ""}, so ${n === 1 ? "it is" : "they are"} not drawn.`;
}

/**
 * Why these runs are not his career's, in a sentence; null where his career is not known here.
 * @param {number} here  the runs on the chart @param {number | null | undefined} career @param {boolean} self
 */
export function runsWords(here, career, self) {
  if (career == null) return null;
  const his = self ? "your" : "his", he = self ? "you have" : "he has";
  if (here === career) return `Every run ${he} made is here.`;
  if (here > career) return `${self ? "Your" : "His"} figures say ${count(career, "run")}: they were read at a different moment.`;
  return `These are ${here} of ${his} ${count(career, "run")}. The rest came off balls with no place recorded, off no-balls or a ball ${self ? "you were" : "he was"} out to, or in a match not scored ball by ball.`;
}

// ── How he meets each shot ─────────────────────────────────────────

/** The strokes, in words. A ball left is not one, and nor is what the pad once wrote in a stroke's place (an edge, a miss). */
const STROKES = /** @type {Record<string, string>} */ (Object.freeze({
  drive: "Drive", cut: "Cut", pull: "Pull", flick: "Flick", hook: "Hook", glance: "Glance", fwd_def: "Forward defence", back_def: "Back defence", sweep: "Sweep",
  reverse_sweep: "Reverse sweep", switch_hit: "Switch hit", ramp: "Ramp", paddle: "Paddle", lap: "Lap", loft: "Lofted drive", slog: "Slog",
}));
/** @type {Record<string, "middled" | "edged" | "missed" | "body">} */
const HOW = { middle: "middled", outside_edge: "edged", inside_edge: "edged", top_edge: "edged", beat: "missed", body: "body" };

/**
 * For each shot he played, how the bat met it, in counts out of how many: only where a scorer recorded both. Every other
 * ball he faced is `unsaid`, and never a miss. A wide is not faced, and a ball left is neither. The most played first.
 * @param {any[]} balls  one batter's, from a match's log
 */
export function meetsOf(balls) {
  const by = new Map(); let unsaid = 0;
  for (const b of balls ?? []) {
    if (b.type === "Wd" || b.shot === "leave") continue;
    const word = STROKES[b.shot], how = HOW[b.contact];
    if (!word || !how) { unsaid += 1; continue; }
    const r = by.get(b.shot) ?? { shot: b.shot, label: word, n: 0, middled: 0, edged: 0, missed: 0, body: 0 };
    r.n += 1; r[how] += 1;
    by.set(b.shot, r);
  }
  const rows = [...by.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  return { rows, said: rows.reduce((n, r) => n + r.n, 0), unsaid };
}

/** One shot, in words: "3 of 5 middled, 1 edged, 1 missed". @param {{ n: number, middled: number, edged: number, missed: number, body: number }} r */
export const meetWords = (r) => [`${r.middled} of ${r.n} middled`, r.edged ? `${r.edged} edged` : null, r.missed ? `${r.missed} missed` : null, r.body ? `${r.body} off the pads or body` : null].filter(Boolean).join(", ");

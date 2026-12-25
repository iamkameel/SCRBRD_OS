/**
 * Random matches with one ball keyed wrong, for the correction of an older
 * ball. Each match is written twice from one list of what was bowled: as the
 * scorer keyed it, and as he would have keyed it had he got that ball right,
 * with the pad's own events for the umpire's over and for who was at which end.
 * The second is the answer: a correction of the first must fold to it. Pure:
 * read by correction.test.mjs and, over the database, tools/smoke-older-ball.mjs.
 */
import * as S from "../src/index.mjs";

/** @param {number} seed */
export const dice = (seed) => { let s = seed >>> 0 || 1; return (/** @type {number} */ n) => { s = (s * 1664525 + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n); }; };

const BALLS = [["run", 0], ["run", 0], ["run", 1], ["run", 2], ["run", 4], ["run", 3], ["Wd", 0], ["Wd", 1], ["Nb", 0], ["Nb", 1], ["B", 1], ["LB", 2]];
/** @param {(n: number) => number} d */
const any = (d) => { const [type, value] = BALLS[d(BALLS.length)]; return { type, value }; };
const legal = (/** @type {any} */ b) => b.type !== "Wd" && b.type !== "Nb";

/** What was bowled: each innings' overs, each over's balls. The umpire counts by the book as it was keyed.
 *  @param {(n: number) => number} d @param {number} overs */
function bowled(d, overs) {
  return [0, 1].map(() => Array.from({ length: overs }, () => {
    /** @type {any[]} */ const over = [];
    while (over.filter(legal).length < 6) over.push(d(14) === 0 ? { type: "W", value: 0, dismissal: "bowled" } : any(d));
    return over;
  }));
}

/**
 * One innings' events. `creases` is who the scorer had at each end for each ball, by its place.
 * @param {{i: number, overs: any[][], swap: any, target: number | null, squads: any[][], creases: Map<string, any> | null, n: number, t0: number, prefix: string, names: string[]}} o
 */
function innings({ i, overs, swap, target, squads, creases, n, t0, prefix, names }) {
  const bat = squads[i], bowl = squads[1 - i];
  /** @type {any[]} */ const log = [];
  let extra = 0;
  const add = (/** @type {any} */ ev, /** @type {string | null} */ id = null) => log.push({ ...ev, innings: i, id: id ?? `${prefix}:${i}:x${extra++}`, clientTs: t0 + (n + log.length) * 1000 });
  add(S.inningsStart({ battingTeam: names[i], bowlingTeam: names[1 - i], squad: bat, bowlingSquad: bowl, overs: overs.length, target, side: "named" }), `${prefix}:${i}:start`);
  add(S.batters({ striker: bat[0].id, nonStriker: bat[1].id }));
  let come = 2;
  /** @type {Map<string, any>} */ const seen = new Map();
  const inn = () => /** @type {any} */ (S.deriveInnings(log, {}));
  outer: for (let o = 0; o < overs.length; o++) {
    add(S.bowler({ bowler: bowl[o % 5].id }));
    const marks = overs[o];
    for (let b = 0; b < marks.length; b++) {
      const key = `${i}:${o}:${b}`;
      const ball = swap?.key === key ? swap.right : marks[b];
      let now = inn();
      if (ball == null) continue;
      if (Math.floor(now.balls / 6) > o && !now.overReopened) { add(S.overCall({ call: "one_more" })); now = inn(); }
      const had = creases?.get(key);
      if (had && (now.striker !== had.striker || now.nonStriker !== had.nonStriker)) { add(S.batters(had)); now = inn(); }
      seen.set(key, { striker: now.striker, nonStriker: now.nonStriker });
      add({ kind: "ball", striker: now.striker, nonStriker: now.nonStriker, bowler: now.bowler, ...ball, ...(now.overReopened && legal(ball) ? { notInOver: "umpires_count" } : {}) }, `${prefix}:${key}`);
      now = inn();
      const lastBall = o === overs.length - 1 && !marks.slice(b + 1).some((_, k) => !(swap?.key === `${i}:${o}:${b + 1 + k}` && swap.right == null));
      if (now.complete && (lastBall || now.endReason !== "overs_complete")) break outer;
      // Nobody comes in when no ball is left to be bowled.
      if (lastBall) break;
      if (now.striker == null || now.nonStriker == null) add(S.batters({ [now.striker == null ? "striker" : "nonStriker"]: bat[come++].id }));
    }
    const now = inn();
    if (Math.floor(now.balls / 6) <= o || now.overReopened) add(S.overCall({ call: "over" }));
    if (inn().complete) break;
  }
  add(S.sealInnings(inn()), `${prefix}:${i}:seal`);
  return { log, seen, inn: inn() };
}

/**
 * @param {number} seed
 * @param {{squads: any[][], prefix?: string, t0?: number, names?: string[], overs?: number, never?: boolean}} o
 *   never: the ball was never bowled, rather than another ball
 */
export function randomCorrection(seed, { squads, prefix = `c${seed}`, t0 = Date.parse("2026-12-25T08:00:00Z"), names = ["A", "B"], overs = 3, never = false }) {
  const d = dice(seed);
  const overList = bowled(d, overs);
  const base = { squads, t0, prefix, names };
  const write = (/** @type {any} */ swap, /** @type {any} */ from) => {
    const a = innings({ ...base, i: 0, overs: overList[0], swap, target: null, creases: from?.[0] ?? null, n: 0 });
    const b = innings({ ...base, i: 1, overs: overList[1], swap, target: a.inn.runs + 1, creases: from?.[1] ?? null, n: 500 });
    return { log: [...a.log, ...b.log], seen: [a.seen, b.seen] };
  };
  const keyed = write(null, null);
  const balls = keyed.log.filter((/** @type {any} */ e) => e.kind === "ball" && e.type !== "W");
  const wrong = balls[d(balls.length)];
  const key = wrong.id.slice(prefix.length + 1);
  const right = never ? null : any(d);
  // The same two boys at the same ends for every later ball: as it was bowled.
  const after = (/** @type {number} */ i) => new Map([...keyed.seen[i]].filter(([k]) => i === Number(key[0]) && order(k) > order(key)));
  const truth = write({ key, right }, [after(0), after(1)]);
  return { log: keyed.log, truth: truth.log, target: wrong.id, key, was: wrong, right, seen: keyed.seen };
}
const order = (/** @type {string} */ k) => { const [, o, b] = k.split(":").map(Number); return o * 100 + b; };

/** What a scorecard says of a match, for comparing two folds. @param {any} m */
export const card = (m) => ({
  result: m.result?.text ?? null,
  innings: m.innings.map((/** @type {any} */ i) => ({
    runs: i.runs, wickets: i.wickets, balls: i.balls, extras: i.extras, target: i.target, complete: i.complete, sealed: i.sealed, end: i.endReason,
    bat: i.batsmen.map((/** @type {any} */ b) => [b.id, b.runs, b.balls, b.fours, b.sixes, b.status, b.dismissal ?? null]),
    bowl: i.bowlers.map((/** @type {any} */ b) => [b.id, b.runs, b.balls, b.wickets, b.wides, b.noBalls, b.maidens]),
    fow: i.fow, overs: i.overLog.map((/** @type {any} */ o) => o.balls.map((/** @type {any} */ b) => `${b.id} ${b.type}${b.value} ${b.strikerId}`)),
  })),
});

/**
 * SCRBRD — the sessions of an innings, in a match with no overs to divide it.
 *
 * A limited-overs innings has its opening, middle and last overs (phases.mjs).
 * A declaration or timed match has lunch, tea and the close, and nobody writes
 * those down: the pad records rain and drinks, and neither is a session. So
 * they are found from the time on each ball.
 *
 * THE RULE
 * ────────
 * The time is `clientTs`: what the phone read when the ball was put in, kept
 * through a late send and a correction. When it was SENT is another column,
 * and is never read here. A new session starts at a ball that
 *
 *   is on another South African day from the ball before it, or
 *   comes INTERVAL_MS or more after it, not counting any of that time the log
 *   says play was stopped. Rain is not an interval.
 *
 * WHEN THERE IS NO ANSWER
 * ───────────────────────
 * null, and the innings is shown whole. A session is never guessed from times
 * that cannot be when the balls were bowled:
 *
 *   a ball with no time;
 *   a clock that went back by more than two phones may differ (SKEW_MS);
 *   balls put in faster than anyone bowls them (PACE_MS a ball): five overs
 *   running, or the first two after a break. That is an innings typed in
 *   later, or a break that was the scorer's and not the players'.
 *
 * THE SESSIONS ADD UP TO THE INNINGS, as the phases do and by the same
 * arithmetic: derivePhases() is asked for each, so penalty runs are in none
 * (phases.mjs says why). A wicket that fell with no ball has an over and no
 * time; it is in the session where that over began.
 */
import { matchDay } from "./edition.mjs";
import { derivePhases } from "./phases.mjs";

/** @import { Innings } from "./replay.mjs" */

const MINUTE = 60 * 1000;
/** The shortest gap that is an interval: a school's tea. Drinks, a wicket and a lost ball are shorter. */
export const INTERVAL_MS = 15 * MINUTE;
const SKEW_MS = 2 * MINUTE;
const PACE_MS = 10 * 1000;

/**
 * One session of one innings. `newDay`: it began on another day from the session before.
 * @typedef {{runs: number, wickets: number, balls: number, runRate: number | null, newDay: boolean}} Session
 */

/**
 * @param {Partial<Innings> | null | undefined} inn  what deriveInnings() returns
 * @returns {Session[] | null}  null where the times were not recorded; [] before a ball
 */
export function deriveSessions(inn) {
  if (inn?.summarised) return null;
  const log = inn?.ballLog ?? [];
  if (!log.length) return [];
  const at = log.map((b) => Number(b.clientTs));
  if (at.some((t) => !Number.isFinite(t) || t <= 0)) return null;

  /** Were the `n` balls from `i` put in faster than they can be bowled? Under an over says nothing. @param {number} i @param {number} n */
  const typed = (i, n) => {
    const last = Math.min(i + n, at.length) - 1;
    return last - i >= 5 && at[last] - at[i] < (last - i) * PACE_MS;
  };
  const stops = inn?.interruptions ?? [];
  /** How much of from..to the log says play was stopped. One never resumed lasted until the next ball. @param {number} from @param {number} to */
  const stopped = (from, to) => stops.reduce((ms, s) => (s.at == null ? ms
    : ms + Math.max(0, Math.min(to, s.resumedAt ?? to) - Math.max(from, s.at))), 0);

  const starts = [{ i: 0, newDay: false }];
  let latest = at[0];
  for (let i = 0; i < at.length; i++) {
    if (at[i] < latest - SKEW_MS) return null;
    if ((i === 0 || i + 30 <= at.length) && typed(i, 30)) return null;
    const newDay = matchDay(at[i]) !== matchDay(latest);
    if (newDay || at[i] - latest - stopped(latest, at[i]) >= INTERVAL_MS) {
      if (typed(i, 12)) return null;
      starts.push({ i, newDay });
    }
    latest = Math.max(latest, at[i]);
  }

  const offBall = (inn?.nonBallWickets ?? []).map((w) => {
    const ball = log.findIndex((b) => b.over >= w.over);
    return { ...w, ball: ball < 0 ? log.length - 1 : ball };
  });
  return starts.map(({ i, newDay }, k) => {
    const end = starts[k + 1]?.i ?? log.length;
    // All of it as one over, and an innings of one over is one phase: its sums are the session's.
    const whole = derivePhases({
      overs: 1,
      ballLog: log.slice(i, end).map((b) => ({ ...b, over: 0 })),
      nonBallWickets: offBall.filter((w) => w.ball >= i && w.ball < end).map((w) => ({ ...w, over: 0 })),
    });
    const { runs, wickets, balls, runRate } = /** @type {NonNullable<typeof whole>} */ (whole).powerplay;
    return { runs, wickets, balls, runRate, newDay };
  });
}

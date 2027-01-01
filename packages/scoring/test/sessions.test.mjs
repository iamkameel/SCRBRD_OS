/**
 * The sessions of a declared innings, from the time on each ball (sessions.mjs).
 *
 *   node packages/scoring/test/sessions.test.mjs
 */
import { deriveInnings, deriveSessions, INTERVAL_MS } from "../src/index.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d)}` : ""); } };
const group = (/** @type {string} */ t) => console.log(`\n${t}`);

const MIN = 60e3, TEN = Date.parse("2026-10-03T10:00:00+02:00");   // a Saturday, ten o'clock
const side = (/** @type {string} */ k) => Array.from({ length: 11 }, (_, i) => ({ id: `${k}${i}`, name: `${k.toUpperCase()} ${i}` }));

/** An innings of `n` balls: 40 seconds a ball, one run each, a wicket every 30th; `tweak(i, t)` moves a ball's time. */
function innings(/** @type {number} */ n, { at = /** @type {(i: number, t: number) => any} */ ((_i, t) => t), ball = /** @type {(i: number) => any} */ (() => ({})), before = /** @type {(i: number, t: number) => any[]} */ (() => []) } = {}) {
  /** @type {any[]} */ const ev = [
    { kind: "innings_start", innings: 0, battingTeam: "A", bowlingTeam: "B", squad: side("a"), bowlingSquad: side("b"), overs: 90 },
    { kind: "batters", innings: 0, striker: "a0", nonStriker: "a1" }, { kind: "bowler", innings: 0, bowler: "b0" }];
  let next = 2, over = 0, legal = 0;
  for (let i = 0; i < n; i++) {
    const t = at(i, TEN + i * 40e3);
    ev.push(...before(i, t).map((e) => ({ innings: 0, ...e })));
    const out = i % 30 === 29 && next < 11;
    const b = { kind: "ball", innings: 0, clientTs: t, ...(out ? { type: "W", dismissal: "bowled", value: 0 } : { type: "run", value: 1 }), ...ball(i) };
    ev.push(b);
    if (b.type === "W") ev.push({ kind: "batters", innings: 0, striker: `a${next++}` });
    if (b.type !== "Wd" && b.type !== "Nb" && ++legal % 6 === 0) ev.push({ kind: "bowler", innings: 0, bowler: `b${++over % 2}` });
  }
  return deriveInnings(ev);
}
/** Ball `k` on comes `ms` later than it would have. */
const gapAt = (/** @type {[number, number][]} */ ...gaps) => (/** @type {number} */ i, /** @type {number} */ t) => t + gaps.reduce((s, [k, ms]) => s + (i >= k ? ms : 0), 0);
const sum = (/** @type {any[] | null} */ ss, /** @type {string} */ k) => (ss ?? []).reduce((n, s) => n + s[k], 0);
const adds = (/** @type {any} */ inn, /** @type {any[] | null} */ ss) => ss != null && sum(ss, "runs") === inn.runs - inn.extras.penalty && sum(ss, "balls") === inn.balls && sum(ss, "wickets") === inn.wickets;

group("A. A day with lunch and tea is three sessions, and they add up");
{
  const inn = innings(240, { at: gapAt([90, 40 * MIN], [180, 20 * MIN]), ball: (i) => (i === 95 ? { type: "Wd", value: 1 } : i === 200 ? { type: "Nb", value: 4 } : {}) });
  const ss = deriveSessions(inn);
  ok("three", ss?.length === 3, ss);
  ok("runs, balls and wickets are the innings'", adds(inn, ss), [ss, inn.runs, inn.balls, inn.wickets]);
  ok("the first is 90 balls, 3 wickets and 87 runs at 5.80", ss?.[0].balls === 90 && ss[0].wickets === 3 && ss[0].runs === 87 && ss[0].runRate === 5.8, ss?.[0]);
  ok("none is a new day", ss?.every((s) => !s.newDay));
}

group("B. What is an interval");
{
  const n = (/** @type {number} */ ms) => deriveSessions(innings(120, { at: gapAt([60, ms - 40e3]) }))?.length;
  ok("a gap of exactly the shortest interval is", n(INTERVAL_MS) === 2);
  ok("a second under it is not", n(INTERVAL_MS - 1000) === 1);
  ok("drinks, or a long search for a ball, is not", n(8 * MIN) === 1);
  const overnight = deriveSessions(innings(120, { at: gapAt([60, 7 * 24 * 60 * MIN]) }));
  ok("the next Saturday is a new session, and says so", overnight?.length === 2 && overnight[1].newDay === true && overnight[0].newDay === false, overnight);
  // 23:59 and 00:01 in South Africa: two days there, one in UTC.
  const midnight = Date.parse("2026-10-04T00:00:00+02:00");
  ok("the day is South Africa's", deriveSessions(innings(20, { at: (i) => midnight + (i - 10) * 40e3 }))?.length === 2);
}

group("C. A rain break is not a session");
{
  const rain = (/** @type {boolean} */ resumed, /** @type {number} */ upTo = 60 * MIN) => innings(120, { at: gapAt([60, 60 * MIN]),
    before: (i, t) => (i !== 60 ? [] : [{ kind: "play_stopped", reason: "rain", clientTs: t - 60 * MIN }, ...(resumed ? [{ kind: "play_resumed", clientTs: t - 60 * MIN + upTo }] : [])]) });
  ok("an hour's rain, stopped and resumed: one session", deriveSessions(rain(true))?.length === 1);
  ok("...and where nobody said play resumed", deriveSessions(rain(false))?.length === 1);
  ok("twenty minutes' rain, then forty of lunch: two", deriveSessions(rain(true, 20 * MIN))?.length === 2);
}

group("D. Times that cannot be when the balls were bowled: no answer, never a guess");
{
  ok("a ball with no time", deriveSessions(innings(60, { at: (i, t) => (i === 30 ? undefined : t) })) === null);
  ok("...or a time of nought", deriveSessions(innings(60, { at: (i, t) => (i === 30 ? 0 : t) })) === null);
  ok("a clock that goes back an hour", deriveSessions(innings(120, { at: gapAt([60, -60 * MIN]) })) === null);
  ok("...or forward an hour, and back", deriveSessions(innings(120, { at: gapAt([40, 60 * MIN], [80, -60 * MIN]) })) === null);
  ok("two phones a few seconds apart are one clock", deriveSessions(innings(120, { at: gapAt([60, -50e3]) }))?.length === 1);
  ok("a whole innings typed in that evening", deriveSessions(innings(240, { at: (i) => TEN + i * 4e3 })) === null);
  ok("...all at one moment", deriveSessions(innings(240, { at: () => TEN })) === null);
  ok("...two overs of it", deriveSessions(innings(12, { at: (i) => TEN + i * 4e3 })) === null);
  ok("the morning typed in at lunch, then scored live", deriveSessions(innings(240, { at: (i, t) => (i < 90 ? TEN + 90 * 40e3 + i * 4e3 : t + 40 * MIN) })) === null);
  // The scorer was away for twenty minutes and then caught up: the break was his, not theirs.
  ok("a gap, and then four overs at once", deriveSessions(innings(120, { at: (i, t) => (i < 60 ? t : i < 84 ? TEN + 84 * 40e3 + 6 * MIN + (i - 60) * 4e3 : t + 10 * MIN) })) === null);
  ok("one over caught up in the middle of a session harms nothing", deriveSessions(innings(120, { at: (i, t) => (i >= 60 && i < 66 ? TEN + 66 * 40e3 - (66 - i) * 2e3 : t) }))?.length === 1);
  ok("an innings from a scorebook", deriveSessions({ summarised: /** @type {any} */ ({}), ballLog: [] }) === null);
}

group("E. Small innings, wickets with no ball, penalty runs");
{
  ok("no ball yet: nothing", deriveSessions(innings(0))?.length === 0 && deriveSessions(null)?.length === 0);
  const three = deriveSessions(innings(3));
  ok("three balls are one session", three?.length === 1 && three[0].balls === 3 && three[0].runs === 3, three);
  const inn = innings(240, { at: gapAt([90, 40 * MIN]), before: (i) => (i === 48 ? [{ kind: "retire", type: "W", batter: "a0", reason: "retired_out", dismissal: "retired_out" }, { kind: "batters", striker: "a10" }]
    : i === 120 ? [{ kind: "penalty", runs: 5, toBattingTeam: true, reason: "other" }] : []) });
  const ss = deriveSessions(inn);
  ok("a boy retired out is in the session he went in", inn.nonBallWickets.length === 1 && ss?.[0].wickets === 4, ss);
  ok("penalty runs are in none, and the rest adds up", inn.extras.penalty === 5 && adds(inn, ss), [ss, inn.runs, inn.wickets]);
}

console.log(`\n${"─".repeat(52)}\nSESSIONS SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

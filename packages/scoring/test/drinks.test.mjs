/**
 * The drinks break in the log (SECOND_SCORER; Kameel, 2 Dec 2026, 23:25: "If
 * differences are waived and unsettled, scoring shall continue but should be
 * flagged with umpires at the next drinks break, dismissal or length stoppage
 * in play to be resolved"; the marker itself, 11 Dec 2026):
 *
 *   A. the event: `drinks` carries only its innings, time and (when given)
 *      `at`; the wire round trip keeps it
 *   B. replay: a log with drinks folds to exactly what the same log without
 *      it folds to, at every place it can be taken, every rain log included;
 *      folded twice, the same; MatchFold's running view agrees with replay
 *   C. the Laws: in an innings in play, mid-over too; not before the innings
 *      starts, not once it is over or sealed, not while play is stopped; play
 *      goes on after it with nothing to close
 *   D. undo: drinks is the latest event undo takes back, and its void is lawful
 *   E. what follows drinks: a short-run award after drinks is still matched
 *      to its ball; an over's summary waits past drinks for the award; no
 *      drinks in a super over
 */
import {
  deriveMatch, MatchFold, lawsRefusal, REFUSAL, inningsStart, batters, bowler, ball, playStopped, playResumed, sealInnings,
  drinks, toRow, fromRow, KIND, BALL_TYPE, voidEvent, lastUndoableIndex, shortRunning, deriveCommentary, COMMENTARY_KIND,
} from "../src/index.mjs";
import { RAIN_LOGS, RAIN_STARTS_AT, RAIN_SIDES, RAIN_NAMES } from "./rain-logs.mjs";

let pass = 0, fail = 0;
/** @type {(n: string, c: unknown, detail?: unknown) => void} */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${typeof d === "string" ? d : JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const T = Date.parse("2026-12-16T08:00:00Z");

group("A. The event");
{
  const d = drinks({ innings: 1, clientTs: T });
  ok("drinks with nothing but its innings carries its kind, innings and time, and no `at`",
     JSON.stringify(d) === JSON.stringify({ kind: "drinks", innings: 1, clientTs: T }), d);
  ok("...and `at` when given", drinks({ clientTs: T, at: T + 9 }).at === T + 9);
  ok("built with nothing at all, it is innings 0", drinks().innings === 0 && drinks().kind === KIND.DRINKS);
  const w = fromRow({ ...toRow(drinks({ innings: 1, clientTs: T, at: T + 9, id: "dev:m:1:1" })), seq: 4, idempotency_key: "dev:m:1:1" });
  ok("the wire keeps it: kind drinks, its innings, its time, no ball columns", w.kind === "drinks" && w.innings === 1
     && /** @type {any} */ (w).at === T + 9 && w.clientTs === T && !("type" in w) && !("value" in w) && w.id === "dev:m:1:1", w);
  const row = toRow(drinks({ clientTs: T }));
  ok("as a row it has no ball type, value or player", row.kind === "drinks" && row.ball_type === null && row.value === null
     && row.striker_id === null && row.bowler_id === null, row);
}

/** The figures a fold gives, everything but where each event sits in the log. @param {any} m */
const figures = (m) => JSON.stringify({ innings: m.innings, result: m.result ?? null, status: m.status ?? null });

group("B. Replay: drinks changes nothing, wherever it is taken");
{
  let logs = 0, places = 0, same = 0;
  for (const x of RAIN_LOGS) {
    const opts = { startsAt: RAIN_STARTS_AT, conditions: x.play ?? undefined, status: x.status, sides: RAIN_SIDES, names: RAIN_NAMES };
    const want = figures(deriveMatch(x.log, opts));
    logs++;
    // After every event that is not the first: drinks at each place in turn.
    for (let k = 1; k <= x.log.length; k++) {
      const at = x.log[k - 1];
      const log = [...x.log.slice(0, k), { ...drinks({ innings: at.innings ?? 0, clientTs: (at.clientTs ?? T) + 1 }), id: `drinks:${k}` }, ...x.log.slice(k)];
      places++;
      if (figures(deriveMatch(log, opts)) === want) same++;
      else if (places - same === 1) console.log("    first difference:", x.name, "after event", k);
    }
  }
  ok(`every rain log (${logs}), drinks after each of its events (${places} places): the same innings and result`, logs > 0 && same === places, { same, places });

  // A plain innings, drinks at the end of over 2 and in the middle of over 4.
  const sq = [{ id: "a1", name: "A One" }, { id: "a2", name: "A Two" }, { id: "a3", name: "A Three" }];
  /** @type {any[]} */
  const plain = [inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville", overs: 5, squad: sq, clientTs: T }),
                 batters({ striker: "a1", nonStriker: "a2", clientTs: T })];
  /** @type {any[]} */
  const marked = [...plain];
  for (let b = 0; b < 24; b++) {
    const evs = [];
    if (b % 6 === 0) evs.push(bowler({ bowler: (b / 6) % 2 ? "k2" : "k1", clientTs: T + b }));
    evs.push(ball({ type: BALL_TYPE.RUN, value: b % 4, clientTs: T + b }));
    plain.push(...evs); marked.push(...evs);
    if (b === 11 || b === 20) marked.push(drinks({ clientTs: T + b }));
  }
  const ids = (/** @type {any[]} */ l) => l.map((e, k) => ({ ...e, id: `p:${k}` }));
  const a = deriveMatch(ids(plain), { startsAt: RAIN_STARTS_AT }), b = deriveMatch(ids(marked), { startsAt: RAIN_STARTS_AT });
  const inn = (/** @type {any} */ m) => { const i = m.innings[0]; return [i.runs, i.wickets, i.balls, i.overs, i.bowler, i.striker, i.nonStriker, i.stopped, i.interruptions.length]; };
  ok("drinks at 2.0 and 3.3: runs, wickets, balls, overs, who bowls and who bats all as without", JSON.stringify(inn(a)) === JSON.stringify(inn(b)), [inn(a), inn(b)]);
  ok("...the over log has the same overs and balls (drinks is not a delivery)",
     JSON.stringify(a.innings[0].overLog.map((/** @type {any} */ o) => [o.over, o.balls.length])) === JSON.stringify(b.innings[0].overLog.map((/** @type {any} */ o) => [o.over, o.balls.length])));
  ok("...drinks opens no stop", b.innings[0].stopped === null && b.innings[0].interruptions.length === 0);
  ok("folded twice, the same bytes", figures(deriveMatch(ids(marked), { startsAt: RAIN_STARTS_AT })) === figures(b));
  const running = new MatchFold([], { startsAt: RAIN_STARTS_AT });
  for (const e of ids(marked)) running.push(e);
  ok("MatchFold, event by event, agrees with replay", figures(running.view()) === figures(b));
}

group("C. The Laws");
{
  const sq = [{ id: "a1", name: "A One" }, { id: "a2", name: "A Two" }, { id: "a3", name: "A Three" }];
  /** @type {any[]} */
  const log = [inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville", overs: 2, squad: sq, clientTs: T })].map((e, k) => ({ ...e, id: `c:${k}` }));
  const view = () => new MatchFold(log, { startsAt: RAIN_STARTS_AT }).view();
  const push = (/** @type {any} */ e) => log.push({ ...e, id: `c:${log.length}` });
  const asked = (/** @type {any} */ e) => lawsRefusal(view(), e);
  ok("STOP_OUTSIDE_INNINGS: drinks in an innings not started", asked(drinks({ innings: 1 })) === REFUSAL.STOP_OUTSIDE_INNINGS);
  ok("...in the innings that has started, before a ball: accepted", asked(drinks({})) === null);
  push(batters({ striker: "a1", nonStriker: "a2", clientTs: T }));
  push(bowler({ bowler: "k1", clientTs: T }));
  for (let b = 0; b < 3; b++) push(ball({ type: BALL_TYPE.RUN, value: 1, clientTs: T + b }));
  ok("mid-over (0.3), as when a wicket falls near the time: accepted", asked(drinks({})) === null);
  push(drinks({ clientTs: T + 4 }));
  ok("play goes on after it: a ball is accepted, with nothing to close", asked(ball({ type: BALL_TYPE.RUN, value: 1 })) === null);
  ok("...and a second drinks is not refused", asked(drinks({})) === null);
  push(playStopped({ clientTs: T + 5 }));
  ok("PLAY_STOPPED: drinks while play is stopped", asked(drinks({})) === REFUSAL.PLAY_STOPPED);
  push(playResumed({ clientTs: T + 6 }));
  ok("...accepted again once play resumes", asked(drinks({})) === null);
  for (let b = 3; b < 12; b++) {
    if (b === 6) push(bowler({ bowler: "k2", clientTs: T + b }));
    push(ball({ type: BALL_TYPE.RUN, value: 1, clientTs: T + 10 + b }));
  }
  ok("STOP_OUTSIDE_INNINGS: the innings is over (two overs bowled)", view().innings[0].complete && asked(drinks({})) === REFUSAL.STOP_OUTSIDE_INNINGS);
  push(sealInnings(view().innings[0], "overs"));
  ok("...and once it is sealed", asked(drinks({})) === REFUSAL.STOP_OUTSIDE_INNINGS);
}

group("D. Undo");
{
  /** @type {any[]} */
  const log = [inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville", overs: 2, clientTs: T }),
               batters({ striker: "a1", nonStriker: "a2", clientTs: T }), bowler({ bowler: "k1", clientTs: T }),
               ball({ type: BALL_TYPE.RUN, value: 4, clientTs: T }), drinks({ clientTs: T + 1 })].map((e, k) => ({ ...e, id: `u:${k}` }));
  ok("drinks is the latest event, the one undo takes back", lastUndoableIndex(log) === 4);
  const v = voidEvent({ target: "u:4", clientTs: T + 2 });
  ok("...and its void is lawful", lawsRefusal(new MatchFold(log, { startsAt: RAIN_STARTS_AT }).view(), v) === null);
  const after = [...log, { ...v, id: "u:5" }];
  ok("then undo reaches the four before it", lastUndoableIndex(after) === 3);
}

group("E. What follows drinks");
{
  // Over 1, its last ball the short-run delivery; drinks; then the award.
  /** @param {boolean} withDrinks */
  const over = (withDrinks) => {
    const [dot, award] = shortRunning({ type: BALL_TYPE.RUN, value: 2, clientTs: T + 6 });
    /** @type {any[]} */
    const l = [inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville", overs: 2, clientTs: T }),
               batters({ striker: "a1", nonStriker: "a2", clientTs: T }), bowler({ bowler: "k1", clientTs: T })];
    for (let b = 0; b < 5; b++) l.push(ball({ type: BALL_TYPE.RUN, value: 1, clientTs: T + b }));
    l.push(dot);
    if (withDrinks) l.push(drinks({ clientTs: T + 7 }));
    return { log: l.map((e, k) => ({ ...e, id: `e:${k}` })), award };
  };
  const { log, award } = over(true);
  ok("a short-run award after drinks is matched to its ball, not refused short_run_unmatched",
     lawsRefusal(new MatchFold(log, { startsAt: RAIN_STARTS_AT }).view(), award) === null);
  const told = (/** @type {boolean} */ w) => { const o = over(w);
    return deriveCommentary([...o.log, { ...o.award, id: "e:award" }]).map((x) => [x.kind, x.over, x.ball, x.text]); };
  const plain = told(false), marked = told(true);
  ok("drinks at the end of the over: the award is told inside it, as without drinks", JSON.stringify(plain) === JSON.stringify(marked), [plain, marked]);
  const kinds = marked.map((x) => x[0]);
  ok("...the award before the over's summary", kinds.indexOf(COMMENTARY_KIND.SHORT_RUNNING) >= 0
     && kinds.indexOf(COMMENTARY_KIND.SHORT_RUNNING) < kinds.indexOf(COMMENTARY_KIND.OVER_END), kinds);

  /** @type {any[]} */
  const so = [{ ...inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville", overs: 1, superOver: 1, clientTs: T }), id: "s:0" }];
  ok("STOP_OUTSIDE_INNINGS: drinks in a super over", lawsRefusal(new MatchFold(so, { startsAt: RAIN_STARTS_AT }).view(), drinks({})) === REFUSAL.STOP_OUTSIDE_INNINGS);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

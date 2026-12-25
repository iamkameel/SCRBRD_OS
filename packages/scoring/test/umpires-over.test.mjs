/**
 * The umpire's over (Law 17.5; docs/SCORING_RULES.md, *The umpire's over*).
 * If the umpire miscounts, the over as he counted it stands: five balls or
 * seven, it is one over, the bowler's and the innings'. The batter keeps the
 * balls he faced.
 */
import * as S from "../src/index.mjs";
import { Pad, umpiresMatch } from "./umpire-pad.mjs";

let pass = 0, fail = 0;
/** @type {(n: string, c: unknown, detail?: unknown) => void} */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const bow = (/** @type {any} */ i, /** @type {string} */ id) => i.bowlers.find((/** @type {any} */ b) => b.id === id);
const bat = (/** @type {any} */ i, /** @type {string} */ id) => i.batsmen.find((/** @type {any} */ b) => b.id === id);

group("A. Five balls and the umpire calls over");
{
  const p = new Pad().runs(0, 0, 0, 0, 0);
  p.over();
  const i = p.inn;
  ok("it is one over to the innings and to the bowler", i.balls === 6 && S.fmtOvers(i.balls) === "1.0" && bow(i, "B1").balls === 6);
  ok("the batter faced five, and so did the partnership", bat(i, "A1").balls === 5 && i.curPartner.balls === 5);
  ok("the ends changed and nobody is on", i.striker === "A2" && i.nonStriker === "A1" && i.bowler === null);
  ok("it is a maiden", bow(i, "B1").maidens === 1);
  ok("B1 may not bowl the next, B2 may, with no reason to give",
     p.ask(S.bowler({ bowler: "B1" })) === "consecutive_overs" && p.ask(S.bowler({ bowler: "B2" })) === null);
  p.runs(0, 0, 0, 0, 0, 0);
  ok("and B2's over is his own, all six", bow(p.inn, "B2").balls === 6 && p.inn.balls === 12 && p.inn.overLog.length === 2);
}

group("B. A seventh ball");
{
  const p = new Pad().runs(0, 0, 0, 0, 0, 0);
  ok("the seventh is refused until the umpire's word is in the book", p.ask(S.ball({ value: 4 })) === "next_bowler");
  p.oneMore();
  ok("the over is open again: the same bowler, the ends as they were, and mid-over",
     p.inn.bowler === "B1" && p.inn.striker === "A1" && S.isMidOver(p.inn) && S.overOf(p.inn) === 0 && !p.inn.complete);
  ok("a ball not marked as the umpire's is refused, and one marked with no word is too",
     p.ask(S.ball({ value: 4 })) === "umpires_ball" && new Pad().ask(S.ball({ value: 4, notInOver: S.UMPIRES_COUNT })) === "umpires_ball");
  p.ball({ value: 4 });
  const i = p.inn;
  ok("seven balls are one over, the four is A1's off B1", i.balls === 6 && bow(i, "B1").balls === 6 && bow(i, "B1").runs === 4 && bat(i, "A1").runs === 4);
  ok("A1 faced seven, and the partnership counts them", bat(i, "A1").balls === 7 && i.curPartner.balls === 7);
  ok("the over ended on it: ends changed, nobody on, and it is no maiden", i.striker === "A2" && i.bowler === null && bow(i, "B1").maidens === 0);
  ok("all seven are in that over, the last its seventh", i.overLog.length === 1 && i.overLog[0].balls.length === 7 && i.ballLog.at(-1).ballInOver === 6);
  p.oneMore().ball({ value: 0 });
  ok("and an eighth, if he allows it", p.inn.balls === 6 && p.inn.overLog[0].balls.length === 8);
}

group("C. A wicket, a wide, a no-ball and a free hit in it");
{
  const p = new Pad().runs(0, 0, 0, 0, 0, 0);
  p.oneMore().out();
  ok("a wicket off the seventh is a wicket, falls at 0.7, and is B1's", p.inn.wickets === 1 && p.inn.fow[0].overs === "0.7" && bow(p.inn, "B1").wickets === 1);
  ok("the seventh stands at the over's end on a chart", S.ballsOfFow("0.7") === 6);
  const q = new Pad().runs(0, 0, 0, 0, 0, 0);
  q.oneMore().ball({ type: "Nb", value: 0, nbType: "front_foot" });
  ok("a no-ball leaves the over open, and the next is a free hit", q.inn.overReopened && q.inn.freeHit && q.inn.bowler === "B1" && q.inn.balls === 6);
  q.out();
  ok("the free hit saves him, is spent, and ends the over", q.inn.wickets === 0 && !q.inn.freeHit && !q.inn.overReopened && q.inn.bowler === null);
  const r = new Pad().runs(0, 0, 0, 0, 0, 0);
  r.oneMore().ball({ type: "Wd", value: 0 }).over();
  ok("one more, a wide, and he calls over after all: one over, the wide in it", r.inn.balls === 6 && r.inn.overLog.length === 1 && r.inn.overLog[0].balls.length === 7 && r.inn.bowler === null);
}

group("D. Undone like anything else");
{
  const p = new Pad().runs(0, 0, 0, 0, 0);
  const before = JSON.stringify({ ...p.inn, voided: 0 });
  p.over().undo();
  ok("the call taken back is five balls again", JSON.stringify({ ...p.inn, voided: 0 }) === before);
  p.runs(0);
  const six = JSON.stringify({ ...p.inn, voided: 0 });
  p.oneMore().undo();
  ok("the extra ball taken back is the over closed again", JSON.stringify({ ...p.inn, voided: 0 }) === six);
}

group("E. The end of an innings, and a chase");
{
  const p = new Pad({ overs: 2 }).runs(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  p.over();
  ok("the last over called at five balls ends the innings", p.inn.complete && p.inn.endReason === "overs_complete" && p.inn.balls === 12);
  const q = new Pad({ overs: 1 }).runs(0, 0, 0, 0, 0, 0);
  ok("six balls end a one-over innings", q.inn.complete);
  q.oneMore();
  ok("one more in the last over opens it again", !q.inn.complete && S.scoringReadiness(q.inn).ready);
  ok("and it cannot be sealed as the overs done", q.push(S.sealInnings(q.inn, "overs_complete")) === null && q.inn.sealRefused === "not_the_laws_reason");
  q.ball({ value: 6 });
  ok("the seventh ends it", q.inn.complete && q.inn.runs === 6 && q.inn.balls === 6);
  q.seal();
  ok("once confirmed, no more balls are added", q.ask(S.overCall({ call: "one_more" })) === "innings_closed");
}

group("F. When it makes no sense");
{
  const p = new Pad();
  ok("over is not called before a ball, nor one more", p.ask(S.overCall({ call: "over" })) === "no_over_under_way" && p.ask(S.overCall({ call: "one_more" })) === "no_over_just_closed");
  p.runs(0, 0);
  ok("one more is not asked for mid-over", p.ask(S.overCall({ call: "one_more" })) === "no_over_just_closed");
  p.runs(0, 0, 0, 0);
  ok("over is not called on an over that is closed", p.ask(S.overCall({ call: "over" })) === "no_over_under_way");
  p.runs(0);
  ok("nor one more once the next over has begun", p.ask(S.overCall({ call: "one_more" })) === "no_over_just_closed");
  let threw = 0;
  try { S.overCall({ call: "again" }); } catch { threw++; }
  ok("the constructor refuses a call it does not know", threw === 1);
  for (const c of ["no_over_under_way", "no_over_just_closed", "umpires_ball", "side_size", "absent_has_batted", "both_batters_in"]) {
    ok(`${c} has words`, typeof (/** @type {any} */ (S.REFUSAL_TEXT)[c]) === "string");
  }
}

group("G. Everything that divides by six");
{
  const p = umpiresMatch();
  for (const [n, i] of p.m.innings.entries()) {
    const inn = /** @type {any} */ (i);
    ok(`innings ${n + 1}: the bowlers' overs are the innings'`, inn.bowlers.reduce((/** @type {number} */ t, /** @type {any} */ b) => t + b.balls, 0) === inn.balls, inn.balls);
    ok(`innings ${n + 1}: placesOf() over the ball log is the count`, inn.ballLog.reduce((/** @type {number} */ t, /** @type {any} */ b) => t + S.placesOf(b), 0) === inn.balls);
    ok(`innings ${n + 1}: the phases hold them all`, (() => { const f = /** @type {any} */ (S.derivePhases(inn)); return f.powerplay.balls + f.middle.balls + f.death.balls === inn.balls; })());
    ok(`innings ${n + 1}: the batters' balls are those bowled at them`,
       inn.batsmen.reduce((/** @type {number} */ t, /** @type {any} */ b) => t + b.balls, 0) === inn.ballLog.filter((/** @type {any} */ b) => b.type !== "Wd").length);
  }
  const lines = S.deriveCommentary(p.log).filter((/** @type {any} */ l) => l.kind === S.COMMENTARY_KIND.OVER_END && l.innings === 0).map((/** @type {any} */ l) => l.text);
  ok("the commentary says each over once", new Set(lines.map((t) => t.split(/[ :(]/)[3])).size === lines.length, lines);
  ok("a short over and a long one say whose count it was",
     /^End of over 1 \(five balls, as the umpire counted it\): 5 runs/.test(lines[0]) && /^End of over 2 \(seven balls, as the umpire counted it\)/.test(lines[1]), lines.slice(0, 2));
  ok("the five dots are a maiden there too", /^End of over 3 \(five balls, as the umpire counted it\): a maiden/.test(lines[2]), lines[2]);
  ok("folded one at a time, the same", (() => { const f = new S.MatchFold([]); for (const e of p.log) f.push(e); return JSON.stringify(f.view().innings) === JSON.stringify(new S.MatchFold(p.log).view().innings); })());
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

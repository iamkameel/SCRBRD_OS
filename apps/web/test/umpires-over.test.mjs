/**
 * What the pad offers for the umpire's over (Law 17.5) and a side that isn't
 * eleven (Law 13.4), and the ball it writes: umpiresOver.js and delivery.js
 * over a log built as the pad builds it. The Laws and the fold are
 * packages/scoring/test/umpires-over.test.mjs's and batting-side.test.mjs's.
 *
 *   node apps/web/test/umpires-over.test.mjs
 */
import * as S from "@scrbrd/scoring";
import { Pad, squadOf } from "../../../packages/scoring/test/umpire-pad.mjs";
import { undoWords } from "../src/scorer/prompts.js";
import { absentWords, comingIn, noMoreBatters, notBeenIn, sideOf, umpireCalls, undoTogether } from "../src/scorer/umpiresOver.js";
import { closeToTakeBack } from "../src/scorer/takeBack.js";
import { landsTooSoon } from "../src/scorer/tapGuard.js";
import { deliveryEvents, umpiresMark } from "../src/scorer/delivery.js";
import { batterChoices } from "../src/scorer/prompts.js";
import { openingEvents } from "../src/scorer/opening.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const at = (p) => ({ innings: p.m.innings, events: [p.log.filter((e) => e.innings === 0), p.log.filter((e) => e.innings === 1)] });
const say = (p) => { const c = umpireCalls(at(p), p.cur); return `${c.over ? "over" : "-"} ${c.oneMore ? "one more" : "-"}`; };

console.log("\nThe umpire's word, offered where it will be taken");
{
  const p = new Pad();
  ok("nothing before a ball", say(p) === "- -", say(p));
  p.runs(0, 0);
  ok("mid-over: he may call it", say(p) === "over -", say(p));
  p.runs(0, 0, 0, 0);
  ok("closed: one more, by the same bowler", say(p) === "- one more" && umpireCalls(at(p), 0).bowlerName === "B1" && umpireCalls(at(p), 0).oneMore.bowler === "B1");
  p.next();
  ok("...still, once the next bowler is named", say(p) === "- one more");
  p.runs(0);
  ok("...not once he has bowled", say(p) === "over -", say(p));
}

console.log("\nThe ball it adds");
{
  const p = new Pad().runs(0, 0, 0, 0, 0, 0).oneMore();
  const made = (type, more = {}) => deliveryEvents({ curIn: 0, before: p.inn, freeHit: false, type, value: 0, ...more })[0];
  ok("a run in it is marked, a wide is not", made("run").notInOver === "umpires_count" && made("Wd").notInOver === undefined);
  ok("...nor any ball of the six", deliveryEvents({ curIn: 0, before: new Pad().inn, freeHit: false, type: "run", value: 0 })[0].notInOver === undefined);
  ok("a wicket takes the mark", umpiresMark(p.inn, "W").notInOver === "umpires_count" && Object.keys(umpiresMark(new Pad().inn, "W")).length === 0);
  ok("a fielder's offence in it keeps its own reason: the ball is bowled again", made("run", { notInOver: "illegal_fielding" }).notInOver === "illegal_fielding");
  ok("the Laws take what the pad makes", p.ask(made("run")) === null);
}

console.log("\nNo more batters");
{
  const p = new Pad({ a: squadOf("A", 4) });
  ok("not with two in", noMoreBatters(at(p), 0) === null);
  p.out();
  const n = noMoreBatters(at(p), 0);
  ok("a named side: whoever has not been in is absent, not out", n?.words === "1 wicket down and nobody left to come in: the innings ends. Absent, not out: A3, A4." && n.ask === false, n);
  p.must(n.event);
  ok("the innings is over, and the card says who was absent", p.inn.complete && absentWords(p.inn) === "Absent: A3, A4" && notBeenIn(p.inn).length === 2);
  const q = new Pad({ a: squadOf("A", 3), side: "listed" });
  q.out().out();
  const l = noMoreBatters(at(q), 0);
  ok("a roster, everyone on it in: the pad asks, and calls nobody absent", l?.ask === true && l.event.absent === undefined && !/bsent/.test(l.words), l);
}

{
  const p = new Pad({ side: "listed" }).out();
  ok("nobody listed: the key is there, and the pad does not ask at every wicket",
     noMoreBatters({ ...at(p), innings: [{ ...p.inn, squad: [] }] }, 0)?.ask === false);
}

console.log("\nHow many are batting");
{
  const p = new Pad();
  ok("ten, one absent", sideOf(at(p), 0, { size: 10, absent: ["A11"] })?.size === 10);
  // The boy at three is not here; five were named.
  const q = new Pad({ a: squadOf("A", 5) });
  q.must(sideOf(at(q), 0, { size: 4, absent: ["A3"] })).out();
  const order = batterChoices({ squad: q.inn.squad, batsmen: q.inn.batsmen, absent: q.inn.absent });
  ok("an absent boy is never the next name: last on the list, and marked", order.map((c) => `${c.id}${c.next ? "*" : ""}${c.absent ? " absent" : ""}`).join() === "A4*,A5,A3 absent", order);
  ok("...nor when nobody else is left", batterChoices({ squad: [{ id: "A3", name: "A3" }], absent: [{ id: "A3" }] })[0].next === false);
  const bat = (id) => S.batters({ striker: id });
  ok("anyone else comes in on his own event", comingIn(at(q), 0, "A4", bat("A4")).length === 1);
  for (const e of comingIn(at(q), 0, "A3", bat("A3"))) q.must(e);
  ok("the absent boy turns up: he is in, and one more in the side", q.inn.striker === "A3" && q.inn.sideSize === 5 && q.inn.absent.length === 0, q.inn.sideSize);
  q.queue[0] = [{ id: "A4" }, { id: "A5" }];
  q.out().out();
  ok("...so three down is not all out, and he has not cost them a wicket", q.inn.wickets === 3 && !q.inn.complete);
  ok("not twelve, and not without one who has batted", sideOf(at(p), 0, { size: 12 }) === null && sideOf(at(p), 0, { size: 10, absent: ["A1"] }) === null);
}

console.log("\nThe set-up's list is the side, and no list is no count");
{
  const cfg = { team1: "H", team2: "K", squad1: ["a", "b", "c"], squad2: [] };
  const [one, two] = openingEvents(cfg);
  ok("three listed are three; none are eleven until somebody says", S.wicketsToEnd(S.deriveInnings(one)) === 2 && two[0].side === "listed" && S.wicketsToEnd(S.deriveInnings(two)) === 10);
}

console.log("\nThe umpire's extra ball, after the innings was closed");
{
  const logs = (p) => at(p).events;
  const p = new Pad({ overs: 1 }).runs(0, 0, 0, 0, 0, 5);
  ok("open: there is no closing to take back", closeToTakeBack(logs(p), 0) === null);
  p.seal();
  ok("closed: one more ball is refused, and the closing can be taken back, from the innings or the break",
     p.ask(S.overCall({ call: "one_more", bowler: "B1" })) === "innings_closed" && closeToTakeBack(logs(p), 0) === 0 && closeToTakeBack(logs(p), 1) === 0);
  ok("...the pad's own note of who bats next, with no id, is no event",
     closeToTakeBack([logs(p)[0], [S.inningsStart({ battingTeam: "B", bowlingTeam: "A" })]], 1) === 0);
  p.undo().oneMore().ball({ value: 1 });
  ok("the extra ball's run is in, and the innings is over again", p.inn.runs === 6 && p.inn.complete && !p.inn.sealed, [p.inn.runs, p.inn.endReason]);
  p.seal().chase();
  ok("the chase's target has it", p.inn.target === 7, p.inn.target);
  ok("once the next innings has an event, the closing stands", closeToTakeBack(logs(p), 1) === null && closeToTakeBack(logs(p), 0) === null);
  p.runs(0, 0, 0, 4, 0, 1);
  p.seal();
  ok("one short: the first side by one run", /A won by 1 run/.test(S.describeResult(p.m.innings)?.text ?? ""), S.describeResult(p.m.innings)?.text);
  ok("...and that closing can be taken back from the result", closeToTakeBack(logs(p), 1) === 1);
  p.undo().oneMore().ball({ value: 2 });
  p.seal();
  ok("...the umpire's extra ball wins it", /B won by 10 wickets/.test(S.describeResult(p.m.innings)?.text ?? ""), S.describeResult(p.m.innings)?.text);
  const q = new Pad({ overs: 2 }).runs(1);
  q.must(S.sealInnings(q.inn, S.INNINGS_END_REASON.ABANDONED));
  ok("an innings the umpires abandoned is not taken back here", closeToTakeBack(logs(q), 0) === null);
}

console.log("\nOne tap, one Undo, and the number he said");
{
  const now = Date.now();
  const bat = (id) => S.batters({ striker: id, clientTs: now });
  const tap = (p, evs) => { for (const e of evs) { p.must(e); Object.assign(p.log.at(-1), { clientTs: now }); } };
  const p = new Pad();
  p.must(sideOf(at(p), 0, { size: 10, absent: ["A3"] })).out();
  tap(p, comingIn(at(p), 0, "New Boy", bat("New Boy")));
  ok("ten said, and a boy typed in is one of the ten", p.inn.sideSize === 10 && p.inn.striker === "New Boy" && p.inn.absent[0]?.id === "A3", p.inn.sideSize);
  const t = undoTogether(p.log);
  ok("...one Undo for both, named for the boy", t.count === 2 && t.shown?.striker === "New Boy", t);
  p.undo().undo();
  ok("...and undone there are ten, with nobody in", p.inn.sideSize === 10 && p.inn.striker == null);
  ok("nothing else is undone in twos", undoTogether(p.log).count === 1);
  tap(p, comingIn(at(p), 0, "A3", bat("A3")));
  ok("the absent boy turns up: his arrival and his batting are one Undo", undoTogether(p.log).count === 2 && undoTogether(p.log).shown?.striker === "A3" && p.inn.sideSize === 11);
  p.undo().undo();
  ok("...and undone he is absent again", p.inn.absent[0]?.id === "A3" && p.inn.sideSize === 10);
  // A ball and the five runs it cost are one tap, so one Undo takes both; five awarded on their own are one event.
  const five = { kind: "penalty", id: "pen", runs: 5, toBattingTeam: false, clientTs: now }, dot = { kind: "ball", id: "dot", type: "run", value: 0, clientTs: now };
  ok("deliberate short running: the ball and its five go back together", undoTogether([dot, five]).count === 2 && undoTogether([dot, five]).shown?.withBall === true);
  ok("...and the key says both", undoWords(undoTogether([dot, five]).shown, p.inn) === "the ball and 5 penalty runs");
  ok("five awarded on their own, later: the runs only", undoTogether([{ ...dot, clientTs: now - 5000 }, five]).count === 1);
  ok("a suspension taken back is named", undoWords({ kind: "bowler_suspended", bowler: null }, p.inn) === "the umpires suspending the bowler", undoWords({ kind: "bowler_suspended", bowler: null }, p.inn));
  const n = new Pad().out();
  ok("no number said: one event, and he is one more", comingIn(at(n), 0, "New Boy", bat("New Boy")).length === 1);
  const f = new Pad();
  f.must(sideOf(at(f), 0, { size: 2 })).must(S.retire({ batter: f.inn.striker, reason: "hurt" }));
  ok("the number he said have all been in: one more, and the number moves", comingIn(at(f), 0, "New Boy", bat("New Boy")).length === 1);
  const w = new Pad({ a: squadOf("A", 12) });
  w.must(sideOf(at(w), 0, { size: 11, absent: ["A3"] })).out();
  tap(w, comingIn(at(w), 0, "A3", bat("A3")));
  ok("a full side: the absent boy bats, and is absent no longer", w.inn.sideSize === 11 && w.inn.absent.length === 0 && w.inn.striker === "A3", [w.inn.sideSize, w.inn.absent]);
  const z = new Pad({ a: squadOf("A", 13) });
  z.must(sideOf(at(z), 0, { size: 11, absent: ["A13"] })).out();
  ok("thirteen named: only the boy he said is not here is called absent", noMoreBatters(at(z), 0)?.event.absent.join() === "A13", noMoreBatters(at(z), 0));
}

console.log("\nA tap that was meant for the keys");
{
  const finger = { pointerType: "touch", detail: 1 };
  ok("a finger 90ms after the sheet opened is not its answer; one at 400ms is", landsTooSoon(1000, 1090, finger) && !landsTooSoon(1000, 1400, finger));
  ok("...nor where the browser does not say what it was", landsTooSoon(1000, 1090, { detail: 1 }));
  ok("a mouse's own click and a keyboard's press are answers", !landsTooSoon(1000, 1090, { pointerType: "mouse", detail: 1 }) && !landsTooSoon(1000, 1090, { pointerType: "", detail: 0 }));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

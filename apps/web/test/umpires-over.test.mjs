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
import { absentWords, comingIn, noMoreBatters, notBeenIn, sideOf, umpireCalls } from "../src/scorer/umpiresOver.js";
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

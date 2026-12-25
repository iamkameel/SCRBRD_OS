/**
 * A side that isn't eleven (Law 13.4; the red-team of 24 Dec 2026, finding 6).
 * An innings ends when nobody is left to come in: an absent boy is absent,
 * never out, and a roster or no list at all ends nothing by itself.
 */
import * as S from "../src/index.mjs";
import { Pad, squadOf, umpiresMatch } from "./umpire-pad.mjs";

let pass = 0, fail = 0;
/** @type {(n: string, c: unknown, detail?: unknown) => void} */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
/** @type {(p: Pad, k: number) => Pad} */
const down = (p, k) => { for (let i = 0; i < k; i++) p.out(); return p; };

group("A. Eleven named, ten came");
{
  const p = down(new Pad(), 9);
  ok("nine down of eleven is not all out", !p.inn.complete);
  p.must(S.battingSide({ size: 10, absent: ["A11"], last: true }));
  ok("no more batters: all out, nine down", p.inn.complete && p.inn.endReason === "all_out" && p.inn.wickets === 9);
  ok("the absent boy is absent, and nobody is out who was not there", p.inn.absent[0]?.name === "A11" && !p.inn.batsmen.some((/** @type {any} */ b) => b.id === "A11"));
  p.undo();
  ok("taken back, the innings goes on", !p.inn.complete && p.inn.absent.length === 0);
  p.must(S.battingSide({ last: true }));
  p.seal();
  ok("and it is confirmed as all out", p.inn.sealed && p.inn.endReason === "all_out");
}
{
  const p = new Pad();
  p.must(S.battingSide({ size: 10, absent: ["A11"] }));
  down(p, 9);
  ok("said at the start, the ninth wicket ends it", p.inn.complete && p.inn.endReason === "all_out");
}

group("B. A list that is no side");
{
  const p = down(new Pad({ a: squadOf("A", 9), side: "listed" }), 8);
  ok("a roster of nine does not call all out at eight", !p.inn.complete);
  p.must(S.batters({ striker: "Smith" }));
  p.ball({ type: "W", dismissal: "bowled" });
  ok("the tenth boy, typed in, bats, and nine down is not all out either", !p.inn.complete && p.inn.wickets === 9);
  p.must(S.batters({ striker: "Jones" }));
  p.ball({ type: "W", dismissal: "bowled" });
  ok("ten down always is", p.inn.complete && p.inn.endReason === "all_out");
}
{
  const p = new Pad({ a: squadOf("A", 10) });
  p.queue[0].splice(0, 0, { id: "Smith", name: "Smith" });
  down(p, 9);
  ok("ten named and one typed in are eleven: nine down is not all out", !p.inn.complete && p.inn.sideSize === 11);
}
{
  const p = down(new Pad({ a: squadOf("A", 10) }), 9);
  ok("ten named, all of them in: nine down is all out", p.inn.complete && p.inn.endReason === "all_out");
  p.must(S.battingSide({ size: 11 }));
  ok("unless there was another batter", !p.inn.complete);
  p.must(S.batters({ striker: "Smith" }));
  ok("who comes in, and there are eleven, not twelve too many", p.ask(S.ball({ value: 1 })) === null && S.wicketsToEnd(p.inn) === 10);
}

group("C. By wickets");
{
  const chase = (/** @type {any} */ o, /** @type {any[]} */ said = []) => {
    const p = new Pad({ overs: 1, ...o }).runs(1, 1, 1, 1, 1, 1).seal().chase();
    for (const s of said) p.must(s);
    p.runs(6, 1);
    return p.m.result?.text ?? "";
  };
  ok("nine named: won by 8 wickets", chase({ b: squadOf("B", 9) }) === "B won by 8 wickets", chase({ b: squadOf("B", 9) }));
  ok("a roster of nine is no count: by 10", chase({ b: squadOf("B", 9), side: "listed" }) === "B won by 10 wickets");
  ok("...unless the scorer says nine", chase({ b: squadOf("B", 9), side: "listed" }, [S.battingSide({ size: 9 })]) === "B won by 8 wickets");
  ok("eleven named and ten there: by 9", chase({}, [S.battingSide({ size: 10, absent: ["B11"] })]) === "B won by 9 wickets");
  const p = new Pad({ overs: 1 }).runs(1, 1, 1, 1, 1, 1).seal().chase().runs(6, 1);
  p.must(S.battingSide({ size: 10 }));
  ok("said at the review, after the winning run, it is by 9", p.m.result?.text === "B won by 9 wickets");
}

group("D. What the Laws refuse");
{
  const p = new Pad().runs(1);
  ok("no more batters with two in", p.ask(S.battingSide({ last: true })) === "both_batters_in");
  p.out();
  p.next();
  ok("fewer than have batted, or more than eleven", p.ask(S.battingSide({ size: 2 })) === "side_size" && p.ask(S.battingSide({ size: 12 })) === "side_size" && p.ask(S.battingSide({ size: 3 })) === null);
  p.must(S.battingSide({ size: 10, absent: ["A11"] })).must(S.battingSide({ size: 11 }));
  ok("marked absent, then here after all: eleven said, and nobody is absent", p.inn.sideSize === 11 && p.inn.absent.length === 0);
  ok("absent, and he has batted", p.ask(S.battingSide({ absent: ["A1"] })) === "absent_has_batted");
  p.must(S.retire({ batter: p.inn.striker, reason: "hurt" }));
  p.must(S.battingSide({ last: true }));
  ok("the last man retiring hurt ends it", p.inn.complete && p.inn.endReason === "all_out" && p.inn.wickets === 1);
}

group("E. A match already on record reads as it did");
{
  for (const nb of [9, 11, 12]) {
    const p = new Pad({ a: squadOf("A", nb), side: null });
    down(p, Math.min(10, nb - 1));
    ok(`a squad of ${nb} with nothing said ends at ${Math.min(10, nb - 1)}`, p.inn.complete && p.inn.endReason === "all_out" && S.wicketsToEnd(p.inn) === Math.min(10, nb - 1));
  }
  const p = new Pad({ a: squadOf("A", 9), side: null });
  p.queue[0].splice(0, 0, { id: "Smith", name: "Smith" });
  down(p, 8);
  ok("and a typed name does not move it", p.inn.complete);
}

group("F. The whole match");
{
  const p = umpiresMatch({ a: squadOf("A", 11), b: squadOf("B", 10) });
  ok("ten boys chase and win off a wide", /^B won by 8 wickets/.test(p.m.result?.text ?? ""), p.m.result?.text);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

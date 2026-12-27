/**
 * One language for the score (docs/design/TV_GRAPHICS.md §9): one innings,
 * drawn by the Board, the pad and the ground's screen, and the same over, the
 * same state of the match, the same striker and the same colour for each ball
 * on all three. A screen that wants to differ changes the rule there first.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/one-over.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deriveInnings, sealInnings } from "@scrbrd/scoring";
import { Board, chipFor } from "../src/ui/board.jsx";
import { boardFromInnings, overOnBoard, walkingOff } from "../src/scorer/boardData.js";
import { standingOf } from "../src/lib/superOver.js";
import { PadBoard } from "../src/scorer/pad.jsx";
import { aboutWhom, boardInsights } from "../src/scorer/signals.js";
import { DisplayView } from "../src/display/DisplayView.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { console.log(`${c ? "✓" : "✗"} ${n}${c || d === undefined ? "" : `\n    ${JSON.stringify(d)}`}`); if (c) pass++; else fail++; };
const group = (t) => console.log(`\n${t}`);

const A = Array.from({ length: 11 }, (_, i) => ({ id: `a${i}`, name: `Alpha ${i}` })), B = Array.from({ length: 11 }, (_, i) => ({ id: `b${i}`, name: `Bravo ${i}` }));
let seq = 0;
const ev = (o, innings = 1) => ({ innings, seq: ++seq, id: `e${String(seq).padStart(15, "0")}`, clientTs: 1_790_000_000_000 + seq * 1000, ...o });
const start = (innings, over = {}) => [
  ev({ kind: "innings_start", battingTeam: innings % 2 ? "Bravo" : "Alpha", bowlingTeam: innings % 2 ? "Alpha" : "Bravo", squad: innings % 2 ? B : A, bowlingSquad: innings % 2 ? A : B, overs: 5, ...over }, innings),
  ev({ kind: "batters", striker: innings % 2 ? "b0" : "a0", nonStriker: innings % 2 ? "b1" : "a1" }, innings), ev({ kind: "bowler", bowler: innings % 2 ? "a0" : "b0" }, innings)];
const ball = (type, value = 0, more = {}, innings = 1) => ev({ kind: "ball", type, value, ...more }, innings);
const bowler = (id, innings = 1) => ev({ kind: "bowler", bowler: id }, innings);
/** The chase of 31, and the balls given. @param {any[]} evs */
const chase = (...evs) => deriveInnings([...start(1, { target: 31 }), ...evs]);
const six = (...values) => values.map((v) => ball("run", v));

/** The three screens' drawing of one innings, and what each says. */
function three(inn, target = 31) {
  const props = boardFromInnings(inn, { target, overs: inn.overs });
  const first = deriveInnings([...start(0), ...Array.from({ length: 30 }, () => ball("run", 1, {}, 0))]);
  const match = { id: "m", homeTeam: "Alpha", awayTeam: "Bravo", homeShort: "Alpha", awayShort: "Bravo", status: "live", overs: 5, format: "T5" };
  const html = {
    board: renderToStaticMarkup(h(Board, props)),
    pad: renderToStaticMarkup(h(PadBoard, { inn, match, target })),
    display: renderToStaticMarkup(h(DisplayView, { match, events: [], fold: {}, innings: [sealInnings(first, "overs") && { ...first, complete: true }, inn], result: null, settled: false,
      commentary: [], ready: true, settings: { theme: "floodlit", dwell: "normal", reduceMotion: true }, status: {} })),
  };
  const read = (s) => {
    const at = s.indexOf("data-over=\""), row = at < 0 ? "" : s.slice(at);
    const chips = [...row.matchAll(/data-chip="([a-z]+)" style="([^"]*)">([^<]*)</g)]
      .slice(0, props.thisOver.length).map((m) => [m[3], m[1], m[2].match(/background:([^;]+)/)?.[1], m[1] === "extra" ? "square" : "round", m[2].includes("999") || !/border-radius:(?:[0-9]|1[0-2])px/.test(m[2]) ? "round" : "square"]);
    return {
      chips, toCome: (s.match(/data-to-come=""/g) ?? []).length,
      last: s.match(/Last over <b[^>]*>(\d+)<\/b> (runs?)/)?.slice(1).join(" ") ?? null,
      state: s.match(/data-testid="(?:board|display)-state"[^>]*>([^<]*)</)?.[1] ?? null,
      striker: s.match(/on strike: <\/span><span[^>]*>([^<]*)</)?.[1] ?? null,
      resting: /data-testid="(?:board|display)-bowler" data-resting="true"|data-resting="true"[^>]*data-testid="(?:board|display)-bowler"/.test(s),
    };
  };
  return { props, html, board: read(html.board), pad: read(html.pad), display: read(html.display) };
}
const same = (label, inn, want) => {
  const t = three(inn);
  const [a, b, c] = [t.board, t.pad, t.display].map((x) => JSON.stringify(x));
  ok(`${label}: the three say the same`, a === b && b === c, { board: t.board, pad: t.pad, display: t.display });
  const got = { over: t.board.chips.map((x) => x[0]).join(" "), toCome: t.board.toCome, last: t.board.last, state: t.board.state };
  ok(`...${JSON.stringify(got)}`, Object.entries(want).every(([k, v]) => got[k] === v), want);
  ok("...a round chip for a run or a wicket, a square one for an extra", t.board.chips.every((x) => x[3] === x[4]), t.board.chips);
  return t;
};

group("One innings, three screens");
const PLACE = { theta: 235, radius: 0.4, placementSource: "point", shot: "drive" };
const mixed = same("a four, a single, a wide, a drive for nought, a dot", chase(ball("run", 4), ball("run", 1), ball("Wd"), ball("run", 0, { ...PLACE, contact: "middle" }), ball("run", 0)),
  { over: "4 1 wd 0 ·", toCome: 2, last: null, state: "Need 25 off 26" });
ok("the striker is lit on all three, and is the one the fold has", mixed.board.striker === "Bravo 1", mixed.board);
ok("the need is said once on each", Object.values(mixed.html).every((s) => (s.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").match(/need \d+/gi) ?? []).length === 1));
ok("each filled ball has the board's own colour for it", mixed.board.chips.filter((x) => x[2] !== "transparent").length === 3 && new Set(mixed.board.chips.filter((x) => x[2] !== "transparent").map((x) => x[2])).size === 3);

group("The over is as many places as the over will have (overOnBoard())");
const over = (inn, o) => overOnBoard(inn, o);
ok("before a ball: six to come", over(chase()).toCome === 6);
ok("a no-ball and a wide make eight places", (() => { const o = over(chase(ball("Nb", 4), ball("Wd"), ball("run", 1))); return o.marks.length + o.toCome === 8; })());
same("the over ends: what it cost, in the same place", chase(...six(1, 0, 2, 0, 4, 0)), { over: "", toCome: 0, last: "7 runs" });
ok("...and the bowler who bowled it stays, dimmed, on all three", (() => { const t = three(chase(...six(1, 0, 2, 0, 4, 0))); return t.board.resting && t.pad.resting && t.display.resting && t.props.bowler.name === "Alpha 0"; })());
same("the next bowler is named: six empty places, his figures at full strength", chase(...six(1, 0, 0, 0, 0, 0), bowler("a1")), { over: "", toCome: 6, last: null });
const six0 = () => six(0, 0, 0, 0, 0, 0), says = (inn) => Object.values(three(inn).html).map((s) => s.match(/-over-last"[^>]*><b[^>]*>([^<]*)</)?.[1] ?? null).join();
ok("a maiden says so, on all three, and not nought runs", says(chase(...six0())) === "Maiden,Maiden,Maiden", says(chase(...six0())));
ok("...a wicket maiden too", over(chase(ball("W", 0, { dismissal: "bowled" }), ev({ kind: "batters", striker: "b2", nonStriker: "b1" }), ...six(0, 0, 0, 0, 0))).last?.maiden === "Wicket maiden");
ok("...but an over of byes says its runs, and so does one the bowler had only some of", (() => { const byes = over(chase(ball("B", 1), ...six(0, 0, 0, 0, 0))).last; return byes?.runs === 1 && !byes.maiden; })()
  && !over(chase(...six(0, 0, 0), bowler("a2"), ...six(0, 0, 0))).last?.maiden);
same("one run is one run", chase(...six(1, 0, 0, 0, 0, 0)), { last: "1 run" });
same("a wide first ball of the next over is that over's", chase(...six(0, 0, 0, 0, 0, 0), bowler("a1"), ball("Wd", 4)), { over: "5wd", toCome: 6 });
ok("the umpire calls it early: it has ended, and says what it cost", (() => { const o = over(chase(...six(1, 1, 2), ev({ kind: "over_call", call: "over" }))); return o.marks.length === 0 && o.last?.runs === 4; })());
{
  const more = chase(...six(0, 0, 0, 0, 0, 3), ev({ kind: "over_call", call: "one_more" }));
  ok("the umpire has one more to come: the over is back, with one place", JSON.stringify(over(more)) === JSON.stringify({ marks: ["·", "·", "·", "·", "·", "3"], toCome: 1, last: null, bowler: null }), over(more));
}
const out = (o = {}) => ball("W", 1, { dismissal: "run_out", dismissed: "b0", ...o });
ok("a run-out with a run made first says both: the total moved", over(chase(out())).marks[0] === "1+W" && chipFor("1+W").kind === "wicket" && chipFor("1+W").say === "1 run, and a wicket");
ok("a penalty award is no ball's: it is not in the over, nor in what it cost", (() => {
  const o = chase(...six(1, 0, 0), ev({ kind: "penalty", runs: 5, side: "batting", to: "batting" }), ...six(0, 0, 0)); return over(o).last?.runs === 1; })());
{
  const won = chase(...six(6, 6, 6, 6, 6), ball("run", 1));
  ok("the target reached: nothing is still to come", over(won, { over: true }).toCome === 0);
  const mid = { ...chase(...six(6, 6)), complete: true };
  ok("an innings that ended mid-over: the balls it had, and no more to come", over(mid).marks.join() === "6,6" && over(mid).toCome === 0);
  ok("...and one that ended with the over: what the last one cost", over({ ...chase(...six(1, 1, 1, 1, 1, 1)), complete: true }).last?.runs === 6);
  ok("an innings known only by its figures has no over", JSON.stringify(over({ balls: 60, overLog: [], runs: 90 })) === JSON.stringify({ marks: [], toCome: 0, last: null, bowler: null }));
}
ok("the board's own words on the last over are the commentary's figure: runs and extras", over(chase(ball("Nb", 4), ball("Wd"), ...six(1, 0, 0, 0, 0), ball("LB", 2))).last?.runs === 9);

group("The wicket: he keeps his place, greyed, until the next batter is named (TV_GRAPHICS §10)");
{
  const bowled = ball("W", 0, { dismissal: "bowled" }), next = (striker, nonStriker) => ev({ kind: "batters", striker, nonStriker });
  /** Each screen's batters, in order: [name, figures, out, on strike]. */
  const boxes = (inn) => { const t = three(inn); return Object.fromEntries(Object.entries(t.html).map(([k, s]) => [k,
    [...s.matchAll(/data-testid="(?:board|display)-batter"([^>]*)>([\s\S]*?)(?=<span[^>]*data-testid="(?:board|display)-(?:batter|bowler|partnership)"|<\/div>)/g)]
      .map((m) => [m[2].match(/(Bravo \d+)/)?.[1], m[2].includes("out: "), m[2].includes("on strike: ")].join())])); };
  const before = chase(ball("run", 4), ball("run", 2)), at = chase(ball("run", 4), ball("run", 2), bowled), after = chase(ball("run", 4), ball("run", 2), bowled, next("b2", "b1"));
  const p0 = boardFromInnings(before, { target: 31, overs: 5 }), p1 = boardFromInnings(at, { target: 31, overs: 5 }), p2 = boardFromInnings(after, { target: 31, overs: 5 });
  ok("the score has moved at once: wickets, the bowler's and the W, from one fold", p1.wickets === 1 && p1.bowler.wickets === 1 && p1.thisOver.join(" ") === "4 2 W" && p1.overs === "0.3" && p1.state === "Need 25 off 27", p1);
  ok("he is in the place he had, with his final figures, marked out", JSON.stringify(p1.batters[0]) === JSON.stringify({ id: "b0", name: "Bravo 0", runs: 6, balls: 3, onStrike: false, out: true }), p1.batters);
  ok("...and the other batter has not moved", p1.batters[1].id === p0.batters[1].id && p1.batters.length === 2 && !p1.batters[1].out);
  const b = boxes(at);
  ok("the three screens draw it the same: he first, said to be out; the other after him", b.board.join("|") === "Bravo 0,true,false|Bravo 1,false,false" && b.board.join() === b.pad.join() && b.pad.join() === b.display.join(), b);
  ok("...greyed on each, the batter still in at full strength", /data-out="true"[^>]*style="[^"]*color:#[0-9a-f]+/i.test(three(at).html.pad) && /data-on-strike="false" data-out="true"/.test(three(at).html.display));
  ok("the next batter is named: his name in the same place, nobody out", p2.batters[0].id === "b2" && p2.batters[1].id === "b1" && !p2.batters.some((x) => x.out) && walkingOff(after) === null);
  // The last ball of the over: the ends change, and nobody on the board does.
  const five = six(0, 0, 0, 0, 0), end = chase(...five, bowled), pe = boardFromInnings(end, { target: 31, overs: 5 });
  ok("out to the over's last ball: he and the other keep their places though the ends changed", pe.batters.map((x) => x.id).join() === "b0,b1" && pe.batters[0].out && pe.batters[1].onStrike, pe.batters);
  const runOut = chase(ball("W", 1, { dismissal: "run_out", dismissed: "b1" }));
  ok("the other batter run out: he is the one greyed, in his own place", boardFromInnings(runOut).batters.map((x) => `${x.id}${x.out ? " out" : ""}`).join() === "b0,b1 out", boardFromInnings(runOut).batters);
  const retiredOut = chase(ball("run", 1), ev({ kind: "retire", batter: "b0", reason: "out", type: "W" }));
  ok("retired out, with no ball: his place too", walkingOff(retiredOut)?.who.id === "b0" && walkingOff(retiredOut)?.slot === 1, walkingOff(retiredOut));
  const hurt = chase(bowled, next("b2", "b1"), ball("run", 1), ev({ kind: "retire", batter: "b2", reason: "hurt" }));
  ok("a retirement empties an end and is never said: nobody is drawn in it", walkingOff(hurt) === null && boardFromInnings(hurt).batters.length === 1, boardFromInnings(hurt).batters);
  ok("an innings that is over has nobody walking off", walkingOff({ ...at, complete: true }) === null && walkingOff(before) === null);
}

group("The smart line: what is about to matter, then the ball just bowled; one home for each fact (TV_GRAPHICS §2, §10)");
{
  const lines = (inn, o = {}) => boardInsights(inn, { overs: 5, ...o }).map((l) => l.text);
  const bowled = ball("W", 0, { dismissal: "bowled" });
  const fours = chase(ball("run", 4), ball("run", 1), ball("run", 6), ball("run", 4));
  ok("a four: the innings' fours and sixes, first", lines(fours, { target: 31 })[0] === "2 fours and 1 six this innings", lines(fours, { target: 31 }));
  ok("...and one of each is said in the singular", lines(chase(ball("run", 4)))[0] === "1 four this innings" && lines(chase(ball("run", 6)))[0] === "1 six this innings");
  ok("the next ball is a single: the answer has gone", !lines(chase(ball("run", 4), ball("run", 1))).some((l) => /this innings/.test(l)));
  const near = deriveInnings([...start(1), ...six(4, 4, 4, 4, 4, 4), bowler("a1"), ball("run", 1), ...six(4, 4, 4, 4), ball("run", 4)]);
  const nl = lines(near);
  ok("a batter within ten of fifty comes first, as soon as it is true, before the answer to the ball", /^Bravo \d needs \d+ for fifty$/.test(nl[0]) && nl.some((l) => /fours this innings/.test(l))
    && nl.findIndex((l) => /needs/.test(l)) < nl.findIndex((l) => /this innings/.test(l)), nl);
  const out = chase(ball("run", 1), ball("run", 1), ball("run", 6), bowled);
  ok("a wicket: \"Six, then out next ball\", then how he was out in the scorecard's words", lines(out).slice(0, 2).join(" | ") === "Six, then out next ball | Bravo 0 b Alpha 0 7 (3)", lines(out));
  ok("...not when another batter hit the six", !lines(chase(ball("run", 6), ball("run", 1), bowled)).includes("Six, then out next ball"));
  const under = lines(out, { beside: boardFromInnings(out, { overs: 5 }) });
  ok("under a Board, which has its last-wicket row: his name and how he went are not said twice", !under.some((l) => /Bravo 0/.test(l)) && under.includes("Last wicket fell at 8/1, 0.4 overs"), under);
  const twelve = chase(...six(1, 1, 1, 1, 1, 1), bowler("a1"), ...six(1, 1, 1, 1, 1, 1));
  ok("...nor the projection, where the board says \"At this rate\"", lines(twelve).some((l) => /^Projected/.test(l)) && !lines(twelve, { beside: { sub: "CRR 6.00 · At this rate: 30" } }).some((l) => /^Projected/.test(l)));
  const fam = (inn, ids) => aboutWhom(boardInsights(inn, { overs: 5 }), new Set(ids));
  ok("a family's screen: the scorecard's words name the bowler, so they are never kept; a line that names nobody is", !fam(out, ["b0"]).some((l) => /Alpha|Bravo 0 b/.test(l)) && fam(out, ["b0"]).includes("Six, then out next ball"), fam(out, ["b0"]));
  ok("a wicket taken back is answered as the innings now stands: no wicket's line", !lines(chase(ball("run", 1), ball("run", 6))).some((l) => /out next ball| b Alpha/.test(l)));
}

group("Nought is not a dot (Kameel, 27 Dec 2026): read from the ball");
const mark = (o) => over(chase(ball("run", 0, o))).marks[0];
ok("hit, in any of its ways, and no run: 0", ["middle", "outside_edge", "inside_edge", "top_edge"].every((contact) => mark({ ...PLACE, contact }) === "0"));
ok("beaten, or off the body: a dot", mark({ shot: "drive", contact: "beat" }) === "·" && mark({ shot: "drive", contact: "body" }) === "·");
ok("a ball already in the book, with its shot and its place and no word of the bat: still a dot", mark(PLACE) === "·");
ok("a ball of which nothing was said: a dot", mark({}) === "·");

group("Behind and ahead, two innings a side (standingOf())");
{
  const inn = (team, runs) => ({ battingTeam: team, teamKey: team, runs, conditions: { "format.innings_per_side": 2 } });
  const m = [inn("A", 120), inn("B", 78), inn("A", 40)];
  ok("the second innings: Behind by 42", standingOf(m, 1) === "Behind by 42", standingOf(m, 1));
  ok("the third: Ahead by 82", standingOf(m, 2) === "Ahead by 82", standingOf(m, 2));
  ok("level, and nothing in the first or in a match of one innings a side", standingOf([inn("A", 90), inn("B", 90)], 1) === "Scores level" && standingOf(m, 0) === null
    && standingOf([{ battingTeam: "A", runs: 5 }, { battingTeam: "B", runs: 1 }], 1) === null);
  const props = boardFromInnings(deriveInnings([...start(1), ...six(1, 2)]), { lead: "Behind by 42" });
  ok("...at full strength on the board, before the rates", props.state === "Behind by 42" && /^Behind by 42 · CRR /.test(props.sub), props.sub);
}

console.log(`\nONE OVER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

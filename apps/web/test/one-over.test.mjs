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
import { boardFromInnings, overOnBoard } from "../src/scorer/boardData.js";
import { standingOf } from "../src/lib/superOver.js";
import { PadBoard } from "../src/scorer/pad.jsx";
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
  const props = boardFromInnings(deriveInnings([...start(1), ...six(1, 2)]), { standing: "Behind by 42" });
  ok("...at full strength on the board, before the rates", props.state === "Behind by 42" && /^Behind by 42 · CRR /.test(props.sub), props.sub);
}

console.log(`\nONE OVER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

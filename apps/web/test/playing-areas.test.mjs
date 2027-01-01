#!/usr/bin/env node
/** Where he hits it and how he meets it (lib/playingAreas.js; docs/design/PLAYING_AREAS.md): a dot is not a 0, and the sums come out. node apps/web/test/playing-areas.test.mjs */
import { KIND, deriveInnings, placementFromTap, replacementFor, voidEvent } from "@scrbrd/scoring";
import { FEW, TEN_AREAS, areaWords, areasFromSectors, areasOf, emptyWords, hitOf, meetWords, meetsOf, runsWords, unplacedWords } from "../src/lib/playingAreas.js";
import { padPlace } from "../src/scorer/delivery.js";
import { scoreInnings } from "../../../tools/fixture-matchcentre.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const at = (angle, batHand = "R", radius = 0.7) => placementFromTap({ angle, radius, batHand });
const run = (value, place = null, more = {}) => ({ type: "run", value, ...(place ?? {}), ...more });
const area = (t, key) => t.areas.find((a) => a.key === key);
/** The sum that must always come out. */
const adds = (t) => t.areas.reduce((n, a) => n + a.balls, 0) + t.unplaced.scored + t.unplaced.none === t.hit && t.scored + t.none === t.hit
  && t.areas.every((a) => a.scored + a.none === a.balls) && (t.runs == null || t.areas.reduce((n, a) => n + a.runs, 0) + t.unplaced.runs === t.runs);

group("The field: ten areas, all the way round, each with a name");
ok("they meet end to end and go once round", TEN_AREAS.length === 10 && TEN_AREAS.every((a, i) => i === 0 || a.from === TEN_AREAS[i - 1].to) && TEN_AREAS[0].from === -15 && TEN_AREAS[9].to === 345, TEN_AREAS);
ok("every one has a name, once", new Set(TEN_AREAS.map((a) => a.label)).size === 10 && TEN_AREAS.every((a) => a.label), TEN_AREAS.map((a) => a.label));

group("What counts as hit: what the pad writes");
{
  // The pad's own hand (scorer/delivery.js padPlace), key by key.
  const pad = (v, shot, met, a) => ({ type: "run", value: v, shot, ...(padPlace(shot, met, a) ?? {}) });
  ok("a clean hit with a place, no run", hitOf(pad(0, "drive", null, { point: at(240), none: true })) === "none");
  ok("an edge, no run", hitOf(pad(0, "cut", "outside_edge", { point: at(330), none: true })) === "none");
  ok("the 0 key and nothing else asked: he hit it, and nobody says where", hitOf(pad(0, null, null, { none: true })) === "none");
  ok("it stopped where he played it: hit", hitOf(pad(0, "fwd_def", null, { nowhere: true, none: true })) === "none");
  ok("the Dot key is not a 0", hitOf(pad(0, null, null, { dot: true })) === null && hitOf(pad(0, "drive", null, { dot: true })) === null);
  ok("missed, left, and off the pads are not hit, with a place or none", hitOf(pad(0, "drive", "beat", { none: true })) === null && hitOf(pad(0, "leave", null, { none: true })) === null
    && hitOf(pad(0, "flick", "body", { point: at(60), none: true })) === null && hitOf(pad(0, "flick", "body", { nowhere: true, none: true })) === null);
  ok("runs off the bat are a scoring shot, placed or not", hitOf(run(1)) === "scored" && hitOf(pad(4, "drive", null, { point: at(240) })) === "scored");
}
ok("byes, leg byes, wides and no-balls are never hit, whatever else they carry", ["B", "LB", "Wd", "Nb"].every((type) => hitOf({ type, value: 2, contact: "middle", ...at(240) }) === null && hitOf({ type, value: 0, ...at(240) }) === null));
ok("out, and the record says he hit it: a catch, or how the bat met it", hitOf({ type: "W", value: 0, dismissal: "caught", ...at(240) }) === "none" && hitOf({ type: "W", value: 0, dismissal: "run_out", contact: "middle" }) === "none"
  && hitOf({ type: "W", value: 0, dismissal: "bowled", contact: "inside_edge" }) === "none");
ok("out, and it does not", ["bowled", "lbw", "stumped", "run_out", "hit_wicket"].every((dismissal) => hitOf({ type: "W", value: 0, dismissal, ...at(240) }) === null) && hitOf({ type: "W", value: 0, dismissal: "bowled", contact: "beat" }) === null);
ok("run out going for the second: the one he made is his; off byes it is not", hitOf({ type: "W", value: 1, dismissal: "run_out" }) === "scored" && hitOf({ type: "W", value: 1, dismissal: "run_out", nbRuns: "byes" }) === null);

group("Scored before the pad asked how the bat met it");
ok("a place and no run is a hit; no place is not, and is not a miss either", hitOf(run(0, at(240), { shot: "drive" })) === "none" && hitOf(run(0, null, { shot: "drive" })) === null && meetsOf([run(0, null, { shot: "drive" })]).rows.length === 0);
ok("a shot that says the bat missed it is not a hit, even with a place", ["missed", "padded", "hit_body", "leave"].every((shot) => hitOf(run(0, at(60), { shot })) === null));
ok("an edge written in the shot's place is a hit", hitOf(run(0, null, { shot: "inside_edge" })) === "none");

group("The sums");
{
  const balls = [run(4, at(240)), run(1, at(240)), run(0, at(240), { contact: "middle" }), run(2, at(90)), run(0, at(180), { contact: "middle" }), run(0, at(0), { contact: "outside_edge" }),
    run(3), run(0, null, { contact: "middle" }), run(0, null, { contact: "beat" }), run(0), { type: "Wd", value: 1 }, { type: "LB", value: 1, ...at(60) }, { type: "Nb", value: 4, ...at(240) }, { type: "W", value: 0, dismissal: "bowled", ...at(200) }];
  const t = areasOf(balls);
  ok("the areas and the unplaced come to the balls he hit", adds(t) && t.hit === 8 && t.placed === 6 && t.scored === 4 && t.none === 4, t);
  ok("cover: three balls, five runs, one for no run", (({ balls: b, runs, none }) => [b, runs, none].join())(area(t, "cover")) === "3,5,1", area(t, "cover"));
  ok("a ball dead straight, and one dead behind, are in an area", area(t, "straight").balls === 1 && area(t, "straight_behind").balls === 1);
  ok("the unplaced are counted apart, with their runs", t.unplaced.scored === 1 && t.unplaced.none === 1 && t.unplaced.runs === 3);
  ok("what is his and not here is known, to be said", t.noBallRuns === 4 && t.runs === 10);
  ok("nothing at all is nothing, and does not break", adds(areasOf([])) && areasOf([]).hit === 0 && areasOf(/** @type {any} */ (null)).hit === 0);
  ok("one ball", areasOf([run(1, at(90))]).hit === 1 && 1 < FEW);
  // Every whole degree lands in one area, for both hands.
  const all = Array.from({ length: 360 }, (_, d) => d);
  ok("every direction there is falls in an area, both hands", ["R", "L"].every((h) => { const x = areasOf(all.map((d) => run(1, at(d, h))), { handOf: () => h }); return adds(x) && x.placed === 360; }));
}

group("Left hand and right");
{
  // Both drive through their own cover: the right-hander's is tapped at 240 on the screen, the left-hander's at 120.
  const both = [{ ...run(4, at(240, "R")), strikerId: "r" }, { ...run(4, at(120, "L")), strikerId: "l" }];
  const handOf = (b) => (b.strikerId === "l" ? "L" : "R");
  ok("a left-hander's cover is counted as cover, and nothing at mid-wicket", area(areasOf(both, { handOf }), "cover").balls === 2 && area(areasOf(both, { handOf }), "mid_wicket").balls === 0);
  const wedge = [{ ...run(4), seg: 8, strikerId: "r" }, { ...run(4), seg: 4, strikerId: "l" }];
  ok("...and from the wedge alone, as balls were first scored", area(areasOf(wedge, { handOf }), "cover").balls === 2);
  ok("a hand nobody has recorded reads as a right-hander's, as everywhere", area(areasOf(wedge, { handOf: () => /** @type {any} */ (null) }), "cover").balls === 1);
}

group("The server's chart of a side, once it is over");
{
  const sectors = [{ sector: 8, shots: 5 }, { sector: 9, shots: 2 }, { sector: 10, shots: 1 }, { sector: 6, shots: 3 }];
  const r = areasFromSectors(sectors, ["R", "R"]);
  ok("all right-handers: the areas by name, and every shot in one", r.hit === 11 && area(r, "cover").balls === 5 && area(r, "point").balls === 3 && area(r, "straight").balls === 3 && adds(r));
  ok("no runs and no dots, so none are said", r.runs === null && r.none === 0 && r.areas.every((a) => a.runs === null && a.none === 0) && areaWords(area(r, "cover"), false) === "5 shots");
  ok("all left-handers: the same taps are the other side", area(areasFromSectors(sectors, ["L"]), "mid_wicket").balls === 5);
  ok("both hands, or nobody: no area is named", areasFromSectors(sectors, ["R", "L"]) === null && areasFromSectors(sectors, []) === null);
}

group("The log as it stands: undone, put right, and a super over");
{
  const start = { battingTeam: "A", bowlingTeam: "B", teamKey: "A", bowlingTeamKey: "B", squad: ["a", "b"].map((id) => ({ id, name: id })), bowlingSquad: ["x", "y"].map((id) => ({ id, name: id })), overs: 5, captureProfile: "full" };
  const log = scoreInnings({ innings: 0, idp: "pa", start, openers: ["a", "b"], order: [], attack: ["x", "y"], tokens: ["4:drive:240:1:middle", "0:cut:300:0.6:middle", "0:drive:240:0.5:beat"] });
  const t = areasOf(deriveInnings(log).ballLog);
  ok("as scored", t.hit === 2 && area(t, "cover").scored === 1 && area(t, "point").none === 1, t);
  const last = log.filter((e) => e.kind === KIND.BALL)[1];
  const undone = areasOf(deriveInnings([...log, { ...voidEvent({ target: last.id }), innings: 0, id: "v1" }]).ballLog);
  ok("taken back, it is in no count", undone.hit === 1 && area(undone, "point").balls === 0);
  const was = log.find((e) => e.kind === KIND.BALL);
  const put = (replacement) => areasOf(deriveInnings([...log, { ...voidEvent({ target: was.id }), innings: 0, id: "v2", replacement }]).ballLog);
  const one = put(replacementFor(was, { type: "run", value: 1 }));
  ok("put right to one run, it is counted once, where it went", one.hit === 2 && one.runs === 1 && area(one, "cover").balls === 1 && area(one, "cover").runs === 1, one);
  const moved = put({ type: "run", value: 1, shot: "pull", contact: "middle", ...at(120) });
  ok("put in another place, its old place is not kept", moved.hit === 2 && area(moved, "cover").balls === 0 && area(moved, "mid_wicket").runs === 1, moved);
  ok("put right to a leg bye, he did not hit it", put(replacementFor(was, { type: "LB", value: 1 })).hit === 1);
  const extra = scoreInnings({ innings: 2, idp: "so", start: { ...start, superOver: 1, overs: 1 }, openers: ["a", "b"], order: [], attack: ["x"], tokens: ["6:drive:180:1:middle"] });
  const match = [0, 2].map((i) => deriveInnings([...log, ...extra].filter((e) => e.innings === i)));
  ok("a super over is an innings of its own: its six is in none of the match's", areasOf(match[0].ballLog).runs === 4 && areasOf(match[1].ballLog).runs === 6 && match[1].superOver != null);
}

group("How he meets each shot");
{
  const b = (shot, contact, type = "run") => ({ type, value: 0, shot, contact });
  const m = meetsOf([b("drive", "middle"), b("drive", "middle"), b("drive", "outside_edge"), b("drive", "beat"), b("cut", "top_edge"), b("flick", "body", "LB"), b("leave", null), { type: "Wd", value: 0 }, b("drive", null), b(null, "middle"), b("missed", null)]);
  ok("out of how many, the most played first", m.rows.map((r) => `${r.shot}:${r.middled}/${r.edged}/${r.missed}/${r.body}/${r.n}`).join(" ") === "drive:2/1/1/0/4 cut:0/1/0/0/1 flick:0/0/0/1/1", m.rows);
  ok("each way adds to the whole", m.rows.every((r) => r.middled + r.edged + r.missed + r.body === r.n) && m.said === 6);
  ok("one with no shot, or not how he met it, is not recorded and never a miss; a ball left and a wide are neither", m.unsaid === 3, m.unsaid);
  ok("in words", meetWords(m.rows[0]) === "2 of 4 middled, 1 edged, 1 missed" && meetWords(m.rows[2]) === "0 of 1 middled, 1 off the pads or body");
  const c = meetsOf([{ shot: "drive", contact: "middle", n: 40 }, { shot: "drive", contact: "beat", n: 9 }, { shot: null, contact: null, n: 12 }, { shot: "cut", contact: "top_edge", n: 3 }]);
  ok("counted across his innings, the same arithmetic", c.rows.map((r) => `${r.shot}:${r.middled}/${r.missed}/${r.n}`).join(" ") === "drive:40/9/49 cut:0/0/3" && c.said === 52 && c.unsaid === 12, c);
  ok("nothing recorded, nothing to draw", meetsOf([run(1), run(0)]).rows.length === 0 && meetsOf([run(1), run(0)]).unsaid === 2);
}

group("The words");
{
  const t = areasOf([run(4, at(240)), run(0, at(240), { contact: "middle" }), run(1), run(0, null, { contact: "middle" })]);
  ok("an area", areaWords(area(t, "cover"), true) === "2 balls, 4 runs, 1 for no run" && areaWords(area(t, "cover"), false) === "1 shot, 4 runs");
  ok("where nothing went, in one line", emptyWords(t.areas, true)?.startsWith("None behind the wicket, to fine leg") === true && /or to third man\.$/.test(emptyWords(t.areas, true) ?? "") && emptyWords(areasOf([]).areas, true) === null);
  ok("what had no place, said once", unplacedWords(t, true) === "2 balls had no place recorded, for 1 run, so they are not drawn." && unplacedWords(t, false) === "1 scoring shot had no place recorded, for 1 run, so it is not drawn." && unplacedWords(areasOf([]), true) === null);
  ok("his runs here and his runs: the same, fewer and why, or nothing to set them beside", runsWords(50, 50, true) === "Every run you have made is here." && /^These are 40 of his 50 runs\. The rest/.test(runsWords(40, 50, false) ?? "") && runsWords(40, null, true) === null && /^Your figures say 30 runs/.test(runsWords(40, 30, true) ?? ""));
  const all = [runsWords(1, 2, true), runsWords(1, 2, false), emptyWords(t.areas, true), unplacedWords(t, true), meetWords({ n: 1, middled: 0, edged: 0, missed: 1, body: 0 })].join(" ");
  ok("no word judges him", !/\b(weak|poor|bad|good|strong|best|worst|struggl)/i.test(all));
}

console.log(`\nPLAYING AREAS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

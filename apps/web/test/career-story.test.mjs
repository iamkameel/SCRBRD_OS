/** My profile's drawings (lib/careerStory.js) and its picture (lib/personPicture.js): what is drawn is what the innings say. */
import { existsSync } from "node:fs";
import { bestDay, bestHands, doneOf, drawnAs, flagsOf, handsOf, leadFigure, leadsWith, partsOf, placeFlags, runningTotal, seasonsAlong, shotsOf } from "../src/lib/careerStory.js";
import { CRICKETERS, goodPicture, keptPicture, pictureByPlay, pictureByScene } from "../src/lib/personPicture.js";

let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, got ?? ""); } };
const scores = [[14, 1], [52, 1], [0, 1], [104, 0], [104, 1], [230, 1], [9, 1]];
const bat = scores.map(([runs, out], i) => ({ matchId: `m${i}`, innings: 1, runs, out: !!out, startsAt: `202${i < 3 ? 4 : 5}-03-0${i + 1}T08:00:00Z`, season: i < 3 ? "2024" : "2025" })).reverse();
const line = runningTotal(bat, "bat");

ok("oldest first, each adding to the last", line.map((p) => p.total).join() === "14,66,66,170,274,504,513", line.map((p) => p.total));
ok("each season once, with where it starts and ends", JSON.stringify(seasonsAlong(line)) === JSON.stringify([{ season: "2024", from: 0, to: 2 }, { season: "2025", from: 3, to: 6 }]));
ok("a flag at the first fifty, the first hundred and each big total, and nowhere else", flagsOf(line, "bat").map((f) => `${f.i} ${f.words}`).join() === "1 First 50,3 First 100,5 500", flagsOf(line, "bat"));
ok("a nought gets no flag and no word", !flagsOf(line, "bat").some((f) => f.i === 2));
ok("his best is his highest", bestDay(bat, "bat")?.figure === "230");
ok("on the same score, not out is the better", bestDay(bat.filter((r) => r.runs === 104), "bat")?.row.out === false);
ok("no run yet, no best day", bestDay([{ ...bat[0], runs: 0 }], "bat") === null && bestDay([], "bowl") === null);
const bowl = [{ matchId: "a", innings: 2, bowled: true, wickets: 5, conceded: 30, startsAt: "2025-01-01" }, { matchId: "b", innings: 2, bowled: true, wickets: 5, conceded: 21, startsAt: "2025-01-02" }];
ok("the ball's best: more wickets, then fewer runs", bestDay(bowl, "bowl")?.figure === "5/21");
ok("the ball's flags", flagsOf(runningTotal(bowl, "bowl"), "bowl").map((f) => f.words).join() === "First wicket,First five");

const flags = [{ x: 10, w: 60 }, { x: 120, w: 60 }, { x: 128, w: 40 }, { x: 300, w: 40 }], pts = Array.from({ length: 41 }, (_, i) => ({ x: i * 8, y: 200 - i * 4 })), at = placeFlags(flags, pts);
ok("a flag too near the left flies to the right", at[0].right === true && at[0].left === 10 && at[1].right === false);
ok("no flag sits on another", at.every((a, i) => at.every((b, j) => i >= j || a.left + flags[i].w <= b.left || b.left + flags[j].w <= a.left || Math.abs(a.top - b.top) >= 20)), at);
ok("no flag sits on the line", at.every((a, i) => pts.filter((p) => p.x >= a.left && p.x <= a.left + flags[i].w).every((p) => p.y >= a.top + 20)), at);

const shot = (value) => ({ matchId: "m3", innings: 1, type: "run", value, theta: 90 }), whole = { matchId: "m3", innings: 1, runs: 11 };
ok("fours and sixes are counted where every run has its shot", shotsOf([shot(4), shot(6), shot(1), shot(0)], whole).fours === 1 && shotsOf([shot(4), shot(6), shot(1)], whole).sixes === 1);
ok("...and not where one is missing", shotsOf([shot(4), shot(6)], whole).fours === null && shotsOf([shot(4), shot(6)], whole).shots.length === 2);
ok("a bowler's page opens with the ball, once he has a wicket; everybody else's with the bat", leadsWith("bowler", bat, bowl) === "bowl" && leadsWith("bowler", bat, []) === "bat" && leadsWith("allrounder", bat, bowl) === "bat" && leadsWith(null, [], bowl) === "bowl");

const seasons = [{ season: "2026", catches: 5, runOuts: 1, keepingCatches: 4, stumpings: 2, inningsKept: 6 }, { season: "2024", catches: 0, runOuts: 0 }, { season: "2025", catches: 2, runOuts: 0, keepingCatches: 0, stumpings: 0, inningsKept: 0 }];
ok("his hands: each season he did something in, oldest first, and what they come to", JSON.stringify(handsOf(seasons, "field")) === JSON.stringify({ a: 7, b: 1, kept: 0, rows: [{ season: "2025", a: 2, b: 0, kept: 0 }, { season: "2026", a: 5, b: 1, kept: 0 }] }), JSON.stringify(handsOf(seasons, "field")));
ok("...and behind the stumps, with the innings he kept", handsOf(seasons, "keep")?.a === 4 && handsOf(seasons, "keep")?.b === 2 && handsOf(seasons, "keep")?.kept === 6);
ok("nothing credited is nothing to draw, never a nought", handsOf([{ season: "2026", catches: 0, runOuts: 0 }], "field") === null && handsOf([], "keep") === null);
const inField = [{ matchId: "a", startsAt: "2025-02-01", catches: 2, runOuts: 0, keepingCatches: 2, stumpings: 1 }, { matchId: "b", startsAt: "2026-02-01", catches: 1, runOuts: 1, keepingCatches: 0, stumpings: 0 }, { matchId: "c", startsAt: "2026-03-01", catches: 1, runOuts: 0, keepingCatches: 1, stumpings: 0 }];
ok("his best match in the field is the most he had a hand in, the later of two level", bestHands(inField, "field")?.row.matchId === "b" && bestHands(inField, "keep")?.row.matchId === "a" && bestHands(inField, "keep")?.b === 1);
ok("...and none until a match has two", bestHands(inField.slice(2), "field") === null && bestHands([], "keep") === null);
const order = (/** @type {any} */ role, bowls = false, keeps = false) => partsOf({ role, bowls, keeps }).join();
ok("the parts he can turn to: batting and fielding for all, a keeper's gloves from the start, bowling for a bowler or an all-rounder once he has", order("batter") === "bat,field" && order("keeper") === "bat,keep,field" && order("keeper", false, true) === "bat,keep,field"
  && order("bowler") === "bat,field" && order("bowler", true) === "bat,bowl,field" && order("allrounder", true) === "bat,bowl,field" && order(null, true) === "bat,bowl,field");
ok("what he was asked to do on a day comes last: a keeper's over, a batter's, anybody's gloves", order("keeper", true, true) === "bat,keep,field,bowl" && order("batter", true) === "bat,field,bowl" && order("batter", false, true) === "bat,field,keep" && order("bowler", true, true) === "bat,bowl,field,keep" && order("batter", true, true) === "bat,field,bowl,keep");
ok("a keeper's page, and a batter's, opens on the bat once he has batted, whatever he takes with the ball", leadsWith("keeper", bat, bowl) === "bat" && leadsWith("batter", bat, bowl) === "bat" && leadsWith("batter", bat, bowl, { keep: { a: 1, b: 1, kept: 1 } }) === "bat");
const one = { a: 0, b: 1, kept: 1 }, none = { a: 0, b: 0, kept: 1 };
ok("until he bats his drawing is a keeper or a bowler, if that is what he has done; then what he is there for", drawnAs("batter", "keep", false) === "keep" && drawnAs(null, "bowl", false) === "bowl" && drawnAs("batter", "field", false) === "batter" && drawnAs("batter", "keep", true) === "batter" && pictureByPlay(drawnAs("batter", "keep", false)).drawing === "keeper");
ok("until he bats it leads with what he has done: his wickets, his stumping, his catch, the innings he kept, the balls he bowled", leadsWith("batter", [], bowl) === "bowl" && leadsWith("batter", [], [], { keep: one }) === "keep" && leadsWith("keeper", [], bowl, { keep: one }) === "keep"
  && leadsWith("batter", [], [], { field: { a: 1, b: 0, kept: 0 }, keep: none }) === "field" && leadsWith("batter", [], [], { keep: none }) === "keep" && leadsWith("batter", [], [{ wickets: 0, balls: 6 }]) === "bowl" && leadsWith("batter", [], []) === "bat");
const lead = (/** @type {any} */ l, c = {}, /** @type {any} */ h = null) => { const f = leadFigure(l, { runs: 0, wkts: 0, innings: 0, ballsBowled: 0, ...c }, h); return `${f.n} ${f.noun}`; };
ok("...in words that are true of it", [lead("keep", {}, one), lead("keep", {}, none), lead("keep", {}, { a: 2, b: 1, kept: 3 }), lead("field", {}, { a: 1, b: 0 }), lead("bowl", { wkts: 1, ballsBowled: 6 }), lead("bowl", { ballsBowled: 8 }), lead("bowl", { innings: 2 }), lead("bat", { runs: 1 })].join() === "1 stumping,1 innings kept,3 caught behind and stumped,1 catch,1 wicket,8 balls bowled,0 wickets,1 run");
const done = (/** @type {any[] | null} */ b, /** @type {any[]} */ s, career = {}) => JSON.stringify(doneOf({ bowl: b, seasons: s, career }));
ok("he has bowled from the first ball, a wide with it, and kept from the innings he is handed the gloves; undone, he has not", done([{ balls: 0 }], []) === '{"bowls":true,"keeps":false}' && done([], [{ inningsKept: 1 }]) === '{"bowls":false,"keeps":true}' && done([], [{ inningsKept: 0 }], { ballsBowled: 0 }) === '{"bowls":false,"keeps":false}');
ok("...and a reader given no innings of his goes by the figures he has", done(null, [], { ballsBowled: 6 }) === '{"bowls":true,"keeps":false}');
ok("an innings kept with nothing caught is still kept", JSON.stringify(handsOf([{ season: "2026", inningsKept: 1 }], "keep")) === '{"a":0,"b":0,"kept":1,"rows":[]}');
ok("every cricketer is cut from a drawing we have, once, and says what it is", CRICKETERS.every((c) => existsSync(new URL(`../src/assets/pictures/${c.from}.webp`, import.meta.url)) && c.words.length > 5) && new Set(CRICKETERS.map((c) => c.id)).size === CRICKETERS.length);
ok("what he starts with can be drawn, whatever he does", ["batter", "bowler", "allrounder", "keeper", null].every((r) => goodPicture(pictureByPlay(r))) && ["coaching", "officials", "scorer", "groundstaff", "pavilion"].every((s) => goodPicture(pictureByScene(s))));
ok("a kept choice this version cannot draw is no choice", goodPicture({ drawing: "nobody", ground: "gold" }) === null && goodPicture({ drawing: "opener", ground: "#ff0000" }) === null && goodPicture("opener") === null && keptPicture(null) === null);

console.log(`\nCAREER STORY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

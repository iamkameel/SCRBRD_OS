// My profile's figures (lib/careerPage.js): worked out from rows already read, a missing figure said and never nought.
import { battingLines, bestWithBall, boardOf, bowlingLines, figureOf, firstDay, isNew, howOutWords, landmarks, sinceWords } from "../src/lib/careerPage.js";
let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, /** @type {any} */ saw = undefined) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, saw ?? ""); } };
const L = (/** @type {string} */ matchId, /** @type {number} */ runs, /** @type {boolean} */ out, /** @type {string} */ day) => ({ matchId, innings: 1, runs, out, startsAt: `${day}T08:00:00Z`, ballsFaced: 10 });
const F = (/** @type {string} */ matchId, /** @type {any} */ o) => ({ matchId, innings: 1, startsAt: "2026-02-01T08:00:00Z", bowled: false, wickets: null, conceded: null, howOut: null, ...o });
const lines = [L("a", 12, true, "2024-03-02"), L("b", 104, true, "2026-01-10"), L("c", 104, false, "2025-02-01"), L("d", 50, true, "2025-02-08")];
const figs = [F("a", { howOut: "run_out" }), F("b", { howOut: "lbw", bowled: true, wickets: 3, conceded: 21, balls: 24 }), F("e", { bowled: true, wickets: 3, conceded: 14, balls: 30 }),
  F("f", { bowled: true, wickets: 0, conceded: 9, balls: 12 }), F("g", { bowled: true, wickets: 4, conceded: null, balls: null })];
const bat = battingLines(lines, figs), bowl = bowlingLines(figs);
ok("newest first", bat.map((r) => r.matchId).join() === "b,d,c,a", bat.map((r) => r.matchId));
ok("how out, in a scorecard's words", howOutWords(bat[0]) === "lbw" && howOutWords(bat[3]) === "run out" && howOutWords(bat[2]) === "not out");
ok("out with no way recorded says out, not a guess", howOutWords(bat[1]) === "out");
ok("only the innings he bowled in", bowl.length === 4 && !bowl.some((f) => f.matchId === "a"));
ok("the best with the ball: wickets, then runs; none without a wicket", bestWithBall(bowl).map((f) => f.matchId).join() === "g,b,e".replace("b,e", "e,b"));
ok("a book with no runs says the wickets alone", figureOf(figs[4]) === "4 wickets" && figureOf(figs[1]) === "3/21");
const board = boardOf({ career: { runs: 270, wkts: 10 }, seasons: [{ catches: 2 }, { catches: 3 }], bat, bowl });
ok("the board", board.matches === 7 && board.innings === 4 && board.highest === "104*" && board.fifties === 1 && board.hundreds === 2 && board.catches === 5, board);
const waiting = boardOf({ career: null, seasons: null, bat: null, bowl: null });
ok("a read not in yet is null, never nought", Object.values(waiting).every((v) => v === null), waiting);
ok("since the first match he has", sinceWords(firstDay([bat, bowl])) === "Matches since March 2024", sinceWords(firstDay([bat, bowl])));
ok("...or his first cap, where that is earlier; and nothing with neither", sinceWords(firstDay([bat], "2023-09-04")) === "Matches since September 2023" && sinceWords(firstDay([[], null])) === null);
ok("a new boy, and a boy who is not", isNew({ career: { runs: 0, wkts: 0, innings: 0 }, seasons: [], bat: [], bowl: [] }) && !isNew({ career: null, seasons: [], bat, bowl: [] }));
const M = (/** @type {string} */ kind, /** @type {number} */ value, /** @type {string} */ on) => ({ kind, value, on, matchId: on, opponent: "Hill" });
const marks = landmarks({ miles: [M("fifty", 51, "2025-02-08"), M("fifty", 67, "2024-02-17"), M("hundred", 104, "2025-02-01"), M("career_runs", 500, "2025-03-01")], bat, bowl, sealed: () => false }).map((m) => m.words);
ok("firsts and landmarks, not every fifty, with his first wicket and his bests", marks.length === 6 && ["First fifty (67)", "First hundred (104)", "500 runs", "First wicket", "Highest score, 104*", "Best bowling, 4 wickets"].every((w) => marks.includes(w)), marks);
console.log(`\nCAREER PAGE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

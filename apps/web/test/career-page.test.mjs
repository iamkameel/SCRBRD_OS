// My profile's figures (lib/careerPage.js): worked out from rows already read, a missing figure said and never nought.
import { asCareer } from "../src/lib/live.js";
import { rateOrCount } from "../src/lib/figureWords.js";
import { battingLines, bestWithBall, boardOf, bowlingLines, capOf, figureOf, firstDay, isNew, careerInFull, howOutWords, landmarks, NOT_IN_FULL, recordWords, sinceWords } from "../src/lib/careerPage.js";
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
const board = boardOf({ career: { runs: 270, wkts: 10, matches: 9 }, seasons: [{ catches: 2 }, { catches: 3 }], bat, bowl });
ok("the board", board.matches === 9 && board.innings === 4 && board.bowled === 4 && board.highest === "104*" && board.fifties === 1 && board.hundreds === 2 && board.catches === 5, board);
ok("his cap for his side, from the honours read, and none for a side he has no cap in", JSON.stringify(capOf([{ family: "cap", sideCode: "U15A", value: 2, label: "U15A cap #2 · 9 appearances", on: "2024-02-01" }, { family: "cap", sideCode: "1XI", value: 414, label: "1XI cap #414 · 41 appearances", on: "2024-01-20" }], "1XI"))
  === JSON.stringify({ capNo: 414, appearances: 41, firstOn: "2024-01-20" }) && capOf([], "1XI") === null);
const waiting = boardOf({ career: null, seasons: null, bat: null, bowl: null });
ok("a read not in yet is null, never nought", Object.values(waiting).every((v) => v === null), waiting);
ok("since the first match he has", sinceWords(firstDay([bat, bowl])) === "Matches since March 2024", sinceWords(firstDay([bat, bowl])));
ok("...or his first cap, where that is earlier; and nothing with neither", sinceWords(firstDay([bat], "2023-09-04")) === "Matches since September 2023" && sinceWords(firstDay([[], null])) === null);
ok("a new boy, and a boy who is not", isNew({ career: { runs: 0, wkts: 0, innings: 0 }, seasons: [], bat: [], bowl: [] }) && !isNew({ career: null, seasons: [], bat, bowl: [] }));
const M = (/** @type {string} */ kind, /** @type {number} */ value, /** @type {string} */ on) => ({ kind, value, on, matchId: on, opponent: "Hill" });
const marks = landmarks({ miles: [M("fifty", 51, "2025-02-08"), M("fifty", 67, "2024-02-17"), M("hundred", 104, "2025-02-01"), M("career_runs", 500, "2025-03-01")], bat, bowl, sealed: () => false }).map((m) => m.words);
ok("firsts and landmarks, not every fifty, with his first wicket and his bests", marks.length === 6 && ["First fifty (67)", "First hundred (104)", "500 runs", "First wicket", "Highest score, 104*", "Best bowling, 4 wickets"].every((w) => marks.includes(w)), marks);
{
  // Every field of the career read is drawn, or named as left out with its reason: a figure cannot fall off this page unseen.
  const row = asCareer({ player_id: "p", runs: 1221, bat_matches: 40, balls_faced: 511, fours: 71, sixes: 73, dismissals: 34, bowl_matches: 14, runs_conceded: 158, balls_bowled: 168, wides: 6, no_balls: 3, wickets: 17,
    catches: 5, run_outs: 2, keeping_catches: 8, stumpings: 4, innings_kept: 9, innings_without_boundaries: 1, form: [1] });
  const SHOWN = { innings: "40", runs: "1221", ballsFaced: "511", fours: "at least 71", sixes: "at least 73", dismissals: "34", avg: "35.91", sr: "238.94", wkts: "17", ballsBowled: "168", runsConceded: "158", econ: "5.64", bowlAvg: "9.29",
    wides: "6", noBalls: "3", catches: "5", runOuts: "2", keepingCatches: "8", stumpings: "4", inningsKept: "9" };
  const said = careerInFull(row, [row], rateOrCount).flatMap((g) => g.rows.map(([, v]) => v));
  const missing = Object.keys(row).filter((k) => !Object.hasOwn(SHOWN, k) && !Object.hasOwn(NOT_IN_FULL, k));
  ok("every career field is drawn, or named as left out with its reason", missing.length === 0 && Object.values(NOT_IN_FULL).every((w) => w.length > 5), missing);
  ok("...and each one drawn has its figure", Object.entries(SHOWN).every(([, v]) => said.includes(v)), [said, Object.values(SHOWN).filter((v) => !said.includes(v))]);
  ok("a rate under the floor leaves its count standing; a figure the book left out says so", (() => { const w = careerInFull(asCareer({ player_id: "p", runs: 9, bat_matches: 1, balls_faced: 5, dismissals: 0, wickets: 0, balls_bowled: 0, runs_conceded: 0 }), [], rateOrCount); const v = w[0].rows.map(([, x]) => x); return w.length === 1 && !v.some((x) => /guide/.test(x)) && v.filter((x) => x === "not recorded").length === 2 && !/NaN|undefined|null/.test(v.join()); })());
  const day = () => "3 Feb 2026";
  ok("who confirmed a line, in plain words, never the read's own word", recordWords({ on: "x", recordedBy: "C Hendricks", source: "Hilton", confidence: "verified" }, day) === "Confirmed by C Hendricks on 3 Feb 2026 · Hilton"
     && ["derived", "asserted", "seeded", "verified"].every((c) => !recordWords({ confidence: c }, day).toLowerCase().includes(c)));
}
console.log(`\nCAREER PAGE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

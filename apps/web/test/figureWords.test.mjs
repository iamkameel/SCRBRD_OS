// Figures in the reader's voice (redesign slice 18; docs/redesign/DESIGN_DIRECTION_SLICES.md §3): lib/figureWords.js.
// As a table: 0, 1, 29 and 30 balls; not out; did not bat; a scorebook innings; each voice. And a line about another
// boy dropped for a family's screen, kept for staff.
import { seasonLine, battingFigure, battingLine, bowlingFigure, bowlingLine, figureStates, forReader, howOutWord, matchLine, oversWords, rateWords } from "../src/lib/figureWords.js";

let bad = 0, good = 0;
const ok = (name, cond, extra) => { if (!cond) { bad++; console.error(`FAIL ${name}`, extra === undefined ? "" : JSON.stringify(extra)); } else { good++; console.log(`ok   ${name}`); } };

// ── The voices, as §3's table has them ──
const runOut = { runs: 17, balls: 12, status: "out", dismissal: "run out (Naidoo)" };
const spell = { wickets: 2, runs: 21, balls: 24 };
for (const [voice, name, bat, bowl] of [
  ["self", null, "You made 17 off 12, run out", "You took 2 for 21 in 4 overs"],
  ["family", null, "He made 17 off 12, run out", "He took 2 for 21 in 4 overs"],
  ["coach", "T Bekker", "T Bekker 17 off 12, run out", "T Bekker 2 for 21 (4)"],
]) {
  ok(`${voice}: the batting line`, battingLine(runOut, voice, name) === bat, battingLine(runOut, voice, name));
  ok(`${voice}: the bowling line`, bowlingLine(spell, voice, name) === bowl, bowlingLine(spell, voice, name));
}

// ── Each case, in each voice ──
const CASES = [
  // [what, innings, self, family, coach]
  ["0 balls (run out without facing)", { runs: 0, balls: 0, status: "out", dismissal: "run out" },
    "You made 0 off 0, run out", "He made 0 off 0, run out", "T Bekker 0 off 0, run out"],
  ["1 ball", { runs: 4, balls: 1, status: "out", dismissal: "c Whitfield b Naidoo" },
    "You made 4 off 1, caught", "He made 4 off 1, caught", "T Bekker 4 off 1, caught"],
  ["29 balls", { runs: 22, balls: 29, status: "out", dismissal: "b Naidoo" },
    "You made 22 off 29, bowled", "He made 22 off 29, bowled", "T Bekker 22 off 29, bowled"],
  ["30 balls", { runs: 31, balls: 30, status: "out", dismissal: "lbw b Naidoo" },
    "You made 31 off 30, lbw", "He made 31 off 30, lbw", "T Bekker 31 off 30, lbw"],
  ["not out (the card's word)", { runs: 63, balls: 58, status: "not_out" },
    "You made 63 off 58, not out", "He made 63 off 58, not out", "T Bekker 63 off 58, not out"],
  ["not out (still in, the fold's word)", { runs: 34, balls: 40, status: "batting" },
    "You made 34 off 40, not out", "He made 34 off 40, not out", "T Bekker 34 off 40, not out"],
  ["retired hurt, as the scorecard recorded it", { runs: 12, balls: 15, status: "retired", dismissal: "retired hurt" },
    "You made 12 off 15, retired hurt", "He made 12 off 15, retired hurt", "T Bekker 12 off 15, retired hurt"],
  ["retired with no reason recorded: 'retired', never a guessed reason", { runs: 12, balls: 15, status: "retired", dismissal: null },
    "You made 12 off 15, retired", "He made 12 off 15, retired", "T Bekker 12 off 15, retired"],
  // db/118 masks the reason for a reader outside his school: the fold writes "retired not out".
  ["retired, the reason masked for the reader: 'retired', never 'retired out'", { runs: 12, balls: 15, status: "retired", dismissal: "retired not out" },
    "You made 12 off 15, retired", "He made 12 off 15, retired", "T Bekker 12 off 15, retired"],
  ["retired out, a dismissal", { runs: 12, balls: 15, status: "out", dismissal: "retired out" },
    "You made 12 off 15, retired out", "He made 12 off 15, retired out", "T Bekker 12 off 15, retired out"],
  ["timed out, a dismissal", { runs: 0, balls: 0, status: "out", dismissal: "timed out" },
    "You made 0 off 0, timed out", "He made 0 off 0, timed out", "T Bekker 0 off 0, timed out"],
  ["did not bat", { status: "dnb" }, "You did not bat", "He did not bat", "T Bekker did not bat"],
  ["a scorebook innings: balls not recorded, never 0", { runs: 40, balls: null, status: "out", dismissal: "c X b Y" },
    "You made 40 (balls not recorded), caught", "He made 40 (balls not recorded), caught", "T Bekker 40 (balls not recorded), caught"],
];
for (const [what, b, self, family, coach] of CASES) {
  const got = [battingLine(b, "self"), battingLine(b, "family"), battingLine(b, "coach", "T Bekker")];
  ok(`batting, ${what}: each voice`, got[0] === self && got[1] === family && got[2] === coach, got);
}
ok("no dismissal line's names survive in any voice",
  !/Naidoo|Whitfield/.test(CASES.flatMap(([, b]) => [battingLine(b, "self"), battingLine(b, "family"), battingLine(b, "coach", "T Bekker")]).join(" ")));

const BOWL = [
  ["1 over", { wickets: 0, runs: 8, balls: 6 }, "You took 0 for 8 in 1 over", "He took 0 for 8 in 1 over", "T Bekker 0 for 8 (1)"],
  ["a part over, as 14.2 is written", { wickets: 1, runs: 30, balls: 26 }, "You took 1 for 30 in 4.2 overs", "He took 1 for 30 in 4.2 overs", "T Bekker 1 for 30 (4.2)"],
  ["a scorebook spell", { wickets: 3, runs: 41, balls: null }, "You took 3 for 41 (balls not recorded)", "He took 3 for 41 (balls not recorded)", "T Bekker 3 for 41 (balls not recorded)"],
];
for (const [what, w, self, family, coach] of BOWL) {
  const got = [bowlingLine(w, "self"), bowlingLine(w, "family"), bowlingLine(w, "coach", "T Bekker")];
  ok(`bowling, ${what}: each voice`, got[0] === self && got[1] === family && got[2] === coach, got);
}
ok("overs are 14.2, never '14.2 ov'", oversWords(86) === "14.2" && oversWords(24) === "4" && !/ov/.test(bowlingFigure(2, 21, 24)), bowlingFigure(2, 21, 24));
ok("the coach's card's figures beside a name", battingFigure(42, 31) === "42 off 31" && battingFigure(40, null) === "40 (balls not recorded)"
  && bowlingFigure(3, 41, 48) === "3 for 41 (8)" && bowlingFigure(3, 41, null) === "3 for 41 (balls not recorded)");
ok("how out stays a method, never a name", howOutWord("c & b Naidoo") === "caught and bowled" && howOutWord("st Whitfield b Naidoo") === "stumped");

// ── The floor and the denominator: 0, 1, 29 and 30 balls ──
const row = (balls, extra = {}) => ({ innings: 3, runs: 31, ballsFaced: balls, dismissals: 2, avg: 15.5, sr: balls ? Math.round((3100 / balls) * 100) / 100 : null,
  wkts: 2, ballsBowled: balls, runsConceded: 21, econ: balls ? Math.round((126 / balls) * 100) / 100 : null, bowlAvg: 10.5, inningsWithoutBalls: 0, ...extra });
for (const [balls, avg, sr, econ] of [
  [0, "Average (0 balls)", "Strike rate (0 balls)", "Economy (0 balls)"],
  [1, "Average (1 ball: a guide, not a figure)", "Strike rate (1 ball: a guide, not a figure)", "Economy (1 ball: a guide, not a figure)"],
  [29, "Average (29 balls: a guide, not a figure)", "Strike rate (29 balls: a guide, not a figure)", "Economy (29 balls: a guide, not a figure)"],
  [30, "Average 15.50 · from 3 innings, 30 balls", "Strike rate 103.33 · from 30 balls", "Economy 4.20 · from 30 balls"],
]) {
  const r = row(balls);
  const got = [rateWords("avg", r).words, rateWords("sr", r).words, rateWords("econ", r).words];
  ok(`${balls} balls: the floor, the count always, the rate only from 30, to two places, with what it rests on`,
    got[0] === avg && got[1] === sr && got[2] === econ, got);
}
ok("under the floor nothing is divided: the figure is held", rateWords("sr", row(29)).held && !rateWords("sr", row(30)).held);
ok("names spelled on a family's screen", rateWords("avg", row(30)).label === "Average" && rateWords("sr", row(30)).label === "Strike rate"
  && rateWords("econ", row(30)).label === "Economy" && rateWords("bowlAvg", row(30)).label === "Bowling average");
ok("a scorebook average: drawn, with what it rests on, and 'balls not recorded' (decided 16 Nov)",
  rateWords("avg", row(null, { innings: 1, runs: 34, dismissals: 1, avg: 34, inningsWithoutBalls: 1 })).words === "Average 34.00 · 1 inns, 1 out · balls not recorded",
  rateWords("avg", row(null, { innings: 1, runs: 34, dismissals: 1, avg: 34, inningsWithoutBalls: 1 })).words);
ok("a scorebook strike rate has no denominator: 'balls not recorded', held", rateWords("sr", row(null)).words === "Strike rate (balls not recorded)" && rateWords("sr", row(null)).held);
{
  const never = rateWords("avg", row(40, { dismissals: 0, avg: null }));
  ok("missing is not zero: never out is '—' with its reason", never.text === "—" && never.why === "not out yet" && never.words === "Average — (not out yet)", never);
  const noWkt = rateWords("bowlAvg", row(40, { wkts: 0, bowlAvg: null }));
  ok("...and a bowling average with no wicket says so", noWkt.words === "Bowling average — (no wicket yet)", noWkt);
}

// ── His line in a match: about him only, corrected once, provisional said ──
{
  const inn1 = { complete: true, batsmen: [{ id: "p-r", name: "R Pillay", runs: 17, balls: 12, status: "out", dismissal: "run out (Bekker)" },
    { id: "p-t", name: "T Bekker", runs: 0, balls: 1, status: "out", dismissal: "b X" }], bowlers: [] };
  const inn2 = { complete: true, batsmen: [], bowlers: [{ id: "p-r", name: "R Pillay", wickets: 2, runs: 21, balls: 24 }] };
  ok("his match, to his parent: batting then bowling, in her voice", matchLine([inn1, inn2], "p-r", { voice: "family" }) === "He made 17 off 12, run out, and took 2 for 21 in 4 overs",
    matchLine([inn1, inn2], "p-r", { voice: "family" }));
  ok("...to him", matchLine([inn1, inn2], "p-r", { voice: "self" }) === "You made 17 off 12, run out, and took 2 for 21 in 4 overs");
  ok("...one sentence, its subject said once: no second 'He' mid-line", (matchLine([inn1, inn2], "p-r", { voice: "family" }) ?? "").split(/\bHe\b/).length === 2);
  const three = matchLine([inn1, { ...inn1 }, inn2], "p-r", { voice: "family" });
  ok("...and three parts read as one list", three === "He made 17 off 12, run out, made 17 off 12, run out, and took 2 for 21 in 4 overs", three);
  ok("...the coach's form names him once", matchLine([inn1, inn2], "p-r", { voice: "coach", name: "R Pillay" }) === "R Pillay 17 off 12, run out, and 2 for 21 (4)");
  ok("...and names nobody else", !/Bekker|Pillay|X/.test(matchLine([inn1, inn2], "p-r", { voice: "family" }) ?? ""));
  ok("a boy who neither batted nor bowled has no line; no boy, no line",
    matchLine([inn1, inn2], "p-z", { voice: "family" }) === null && matchLine([inn1], null, { voice: "family" }) === null);
  const fixedLine = matchLine([inn1, inn2], "p-r", { voice: "family", movedAt: [null, 1000], clock: () => "18:42" });
  ok("corrected is said once, beside the innings line that moved (C14)", fixedLine === "He made 17 off 12, run out, and took 2 for 21 in 4 overs (corrected 18:42)", fixedLine);
  const prov = matchLine([inn1], "p-r", { voice: "self", provisional: true });
  ok("provisional is said beside the figure from a result not yet official (Q2)", prov === "You made 17 off 12, run out · provisional", prov);
  const live = { complete: false, striker: "p-r", batsmen: [{ id: "p-r", runs: 0, balls: 0, status: "batting" }], bowlers: [] };
  ok("in at the crease in a live innings, at 0 off 0: he is in", matchLine([live], "p-r", { voice: "family" }) === "He made 0 off 0, not out");
  ok("...but a finished innings's not-striker who never faced is no line", matchLine([{ ...live, complete: true }], "p-r", { voice: "family" }) === null);
}

// ── A team-mate's failure is not a highlight on a family's screen ──
{
  const lines = [
    { text: "The stand needs 6 for a fifty partnership", about: [] },
    { text: "R Pillay 17 off 12, run out", about: ["p-r"] },
    { text: "T Bekker 0 off 1, bowled", about: ["p-t"] },
    { text: "R Pillay and T Bekker put on 40", about: ["p-r", "p-t"] },
  ];
  const fam = forReader(lines, { staff: false, ids: ["p-r"] }).map((l) => l.text);
  ok("a family's screen keeps lines about nobody or about him, and drops another boy's", fam.join(" | ") === "The stand needs 6 for a fifty partnership | R Pillay 17 off 12, run out", fam);
  ok("...a line naming him AND another boy goes too", !fam.some((t) => /Bekker/.test(t)));
  ok("staff keep every line", forReader(lines, { staff: true }).length === 4);
  ok("a line naming an unknown boy (null) is not his", forReader([{ text: "?", about: [null] }], { staff: false, ids: ["p-r"] }).length === 0);
}

// ── His season, voiced (Kameel, 9 Dec: "Yes, voice it") ──
{
  const s30 = { currentSeason: true, innings: 2, runs: 46, ballsFaced: 40, dismissals: 2, avg: 23, inningsWithoutBalls: 0, wkts: 2, ballsBowled: 30, econ: 4.2 };
  const fam = seasonLine(s30, "family"), me = seasonLine(s30, "self");
  ok("to his parent: 'He has made 46 runs in 2 innings · average 23.00', the count behind it",
    fam.bat === "He has made 46 runs in 2 innings · average 23.00 · from 40 balls" && fam.bowl === "He has taken 2 wickets", fam);
  ok("...the innings said once in the line", (fam.bat ?? "").match(/innings/g)?.length === 1, fam.bat);
  const past = { ...s30, currentSeason: false };
  ok("a finished season in the past tense: 'He made …', 'You made …', 'You took …'",
    seasonLine(past, "family").bat?.startsWith("He made 46 runs in 2 innings") && seasonLine(past, "family").bowl === "He took 2 wickets"
    && seasonLine(past, "self").bat?.startsWith("You made 46 runs") && seasonLine(past, "self").bowl === "You took 2 wickets", seasonLine(past, "self"));
  const one = seasonLine({ currentSeason: true, innings: 1, runs: 1, ballsFaced: 3, dismissals: 1, avg: 1, wkts: 1, ballsBowled: 6, econ: 3 }, "family");
  ok("one run is '1 run', one wicket '1 wicket', one ball '1 ball'", one.bat === "He has made 1 run in 1 innings · average (3 balls: a guide, not a figure)"
    && one.bowl === "He has taken 1 wicket" && seasonLine({ currentSeason: true, innings: 1, runs: 0, ballsFaced: 1, dismissals: 1, avg: 0 }, "self").bat === "You have made 0 runs in 1 innings · average (1 ball: a guide, not a figure)", one);
  ok("to him: 'You have made …', 'You have taken …', and the economy with its balls", me.bat?.startsWith("You have made 46 runs in 2 innings · average 23.00")
    && me.bowl === "You have taken 2 wickets" && me.econ === "economy 4.20 · from 30 balls", me);
  const under = seasonLine({ ...s30, ballsFaced: 8, ballsBowled: 0, wkts: 0 }, "family");
  ok("under thirty balls: the count and the floor's words, no average; no bowling, no bowling part",
    under.bat === "He has made 46 runs in 2 innings · average (8 balls: a guide, not a figure)" && under.bowl === null && under.econ === null, under);
  ok("one wicket is one wicket; no innings, no batting part", seasonLine({ currentSeason: true, innings: 0, ballsBowled: 6, wkts: 1, econ: 3 }, "self").bowl === "You have taken 1 wicket"
    && seasonLine({ innings: 0, ballsBowled: 6, wkts: 1 }, "self").bat === null);
}

// ── The states ──
ok("no innings yet, and a read that failed, in each voice",
  figureStates("family").none === "No innings yet this season" && figureStates("family").failed === "His figures did not load"
  && figureStates("self").failed === "Your figures did not load");

console.log(`${good} passed, ${bad} failed`);
if (bad) process.exit(1);

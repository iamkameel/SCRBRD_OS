/**
 * A side's page and the list of a school's sides (Stitch slice 30): lib/teamPage.js, the words and the sums.
 */
import assert from "node:assert/strict";
import { endOfSide, liveOfSide, matchPhases, meetings, nextOfSide, ordinal, phaseBasis, phaseSplits, sideRecord, sidesFirst, tablePlaces } from "../src/lib/teamPage.js";
import { asSideSeason } from "../src/lib/sideSeasonRow.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const eq = (n, got, want) => { try { assert.deepEqual(got, want); pass++; } catch { fail++; console.log("  ✗", n, "—", JSON.stringify(got)); } };
const group = (t) => console.log("\n" + t);

group("The side's fixtures, at either end");
{
  const m = (o) => ({ id: "m", schoolId: "a", homeTeam: "1XI", awaySchoolId: "b", awayTeamCode: "U15A", status: "upcoming", startsAt: "2026-12-26T08:00:00Z", ...o });
  ok("home, away and neither", endOfSide(m({}), "a", "1XI") === "home" && endOfSide(m({}), "b", "U15A") === "away"
    && endOfSide(m({}), "b", "1XI") === null && endOfSide(null, "a", "1XI") === null);
  const now = Date.parse("2026-12-23T00:00:00Z");
  const list = [m({ id: "late", startsAt: "2027-01-10T08:00:00Z" }), m({ id: "soon" }), m({ id: "gone", startsAt: "2026-12-01T08:00:00Z" }),
    m({ id: "other", homeTeam: "2XI", startsAt: "2026-12-24T08:00:00Z" }), m({ id: "on", status: "live" })];
  ok("the next fixture is the soonest still to come, never one whose day is gone", nextOfSide(list, "a", "1XI", now)?.id === "soon");
  ok("...none is null", nextOfSide([], "a", "1XI", now) === null);
  eq("the matches being played", liveOfSide(list, "b", "U15A", now).map((x) => x.id), ["on"]);
  eq("...and none once its day and that night are gone", liveOfSide(list, "b", "U15A", Date.parse("2026-12-27T12:00:00Z")).map((x) => x.id), []);
}

group("Won and lost");
{
  const r = (...xs) => xs.map((result) => ({ result }));
  eq("each result is counted under its own word", sideRecord(r("won", "won", "lost", "tied", "draw", "no_result")),
    { played: 6, words: "Won 2, lost 1, tied 1, drawn 1, no result 1", basis: "From 6 completed limited-overs matches this account can read" });
  eq("nothing completed: no words, never nought", sideRecord([]), { played: 0, words: null, basis: null });
}

group("The two sides' meetings");
{
  const rows = [{ opponent: "Kearsney College 1XI", result: "won", startsAt: "2024-10-01T08:00:00Z" }, { opponent: "kearsney college 1XI ", result: "lost", startsAt: "2026-10-01T08:00:00Z" },
    { opponent: "Kearsney College 1XI", result: "abandoned", startsAt: "2023-10-01T08:00:00Z" }, { opponent: "Glenwood", result: "won", startsAt: "2022-10-01T08:00:00Z" }];
  const home = { awayLabel: "Kearsney College 1XI", awayTeam: "Kearsney", homeLabel: "Hilton College 1XI" };
  ok("counted from both ends' rows, by the fixture's own label", meetings(rows, home, "home").words === "Met 2 times since 2024: won 1, lost 1.", meetings(rows, home, "home"));
  ok("as the visitors, the opponent is the host", meetings([{ opponent: "Hilton College 1XI", result: "won", startsAt: "2026-10-01T08:00:00Z" }], home, "away").words === "Met once, in 2026: won 1, lost 0.");
  ok("a school not on SCRBRD is met by its typed name", meetings(rows, { awayLabel: null, awayTeam: "Glenwood" }, "home").met === 1);
  const never = meetings(rows, { awayTeam: "Clifton" }, "home");
  ok("none read is said as what this account reads, not as never met", never.met === 0 && never.words === "No completed limited-overs match between the two that you can see.", never);
}

group("The table");
{
  eq("ordinals", [1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  const row = (id, team, rank, o = {}) => ({ id, competition: "c1", school: "a", team, rank, played: 6, wins: 4, losses: 2, points: 16, basis: "computed", division: null, ...o });
  const ladder = [row("e1", "1XI", 1), row("e2", "2XI", 2), row("e3", "3XI", 2), row("e4", "1XI", 1, { competition: "c2", played: 0 }), row("e5", "1XI", 4, { school: "b" }),
    row("e6", "9XI", 1, { division: { id: "d2", name: "Division B" } })];
  const comps = [{ id: "c1", name: "A League", season: "2026" }, { id: "c2", name: "B Cup" }];
  const [a, b] = tablePlaces(ladder, comps, "a", "1XI");
  ok("his place, of the sides in his own division", a.place === "1st of 4" && a.name === "A League · 2026" && a.line === "Played 6: won 4, lost 2. 16 points", a);
  ok("a competition not begun has no place", b.place === null && /No result counts/.test(b.line), b);
  ok("...and a table nobody has typed says that, not that nothing was played", /entered no result/.test(tablePlaces([row("x", "1XI", 1, { basis: "entered", played: 0 })], comps, "a", "1XI")[0].line));
  ok("a shared rank is joint", tablePlaces(ladder, comps, "a", "2XI")[0].place === "Joint 2nd of 4");
  ok("a division is its own table", tablePlaces(ladder, comps, "a", "9XI")[0].place === "1st of 1");
  ok("typed figures are said to be the schools'", tablePlaces([row("x", "1XI", 1, { basis: "entered" })], comps, "a", "1XI")[0].basis === "As the schools entered it");
}

group("Phases: a match's innings by its own order, and only a whole one");
{
  const ph = (pp, mid, death) => Object.fromEntries([["powerplay", pp], ["middle", mid], ["death", death]].map(([k, v]) => [k, v ? { played: true, runs: v[0], wickets: v[1], balls: v[2] } : { played: false }]));
  const first = { innings: 1, phases: ph([40, 1, 36], [60, 2, 60], [30, 3, 24]) }, second = { innings: 2, phases: ph([20, 0, 36], null, null) };
  const row = (o) => ({ forInnings: 1, forBalls: 120, againstInnings: 2, againstBalls: 36, ...o });
  const m = matchPhases(row({}), [first, second]);
  ok("batting first", m.for === first.phases && m.against === second.phases);
  const f = matchPhases(row({ forInnings: 2, forBalls: 36, againstInnings: 1, againstBalls: 120 }), [first, second]);
  ok("fielding first", f.for === second.phases && f.against === first.phases);
  ok("innings numbered from nought match the same way", matchPhases(row({ forInnings: 0, againstInnings: 1 }), [first, second]).for === first.phases);
  eq("one innings of two on the log: which it is cannot be told, so neither", matchPhases(row({}), [first]), { for: null, against: null });
  ok("balls that are not the innings' own: left out", matchPhases(row({ forBalls: 119 }), [first, second]).for === null);
  eq("nothing read", matchPhases(row({}), []), { for: null, against: null });

  const s = phaseSplits([m, m]);
  ok("added up, with the rate over the legal balls", s.matches === 2 && s.balls === 312 && s.for[0].runs === 80 && s.for[0].wickets === 2 && s.for[0].balls === 72 && s.for[0].rate === "6.67" && s.for[0].count === "72 balls", s.for[0]);
  ok("a phase nobody played is not drawn", s.against.length === 1);
  const under = phaseSplits([{ for: ph([20, 0, 29], [30, 0, 30], null), against: null }]).for;
  ok("29 balls: the count and the words, no rate; 30: the rate", under[0].rate === null && under[0].count === "29 balls: a guide, not a figure" && under[1].rate === "6.00", under);
  ok("what it rests on", phaseBasis(s, 2, 0, "2026") === "From the last 2 completed matches in 2026, 312 legal balls, each match by its own overs."
    && phaseBasis(s, 5, 1, "2026") === "From 2 of the last 5 completed matches in 2026, 312 legal balls, each match by its own overs. 2 left out: not every ball was recorded ball by ball.", phaseBasis(s, 5, 1, "2026"));
}

group("The list, and the read's innings");
eq("his own side first, the rest after", sidesFirst(["1XI", "2XI", "U15A"], ["U15A", "U13Z"]), { first: ["U15A"], rest: ["1XI", "2XI"] });
ok("the season row carries which innings was whose", asSideSeason({ for_innings: "2", against_innings: 1 }).forInnings === 2 && asSideSeason({}).forInnings === null);

console.log(`\nteam-page: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

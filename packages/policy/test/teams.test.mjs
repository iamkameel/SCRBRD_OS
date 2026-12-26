/**
 * The team vocabulary, and the sport it is supposed to describe.
 *
 * This exists because the codebase was wrong about the sport. It carried U19A
 * everywhere — in the seed, in nineteen views, in every smoke test — and South
 * African schools do not field a U19 side. Above U16 a schoolboy is in the OPEN
 * category and the team is the 1st XI.
 *
 * A team code is a scope anchor, compared for equality on every authorization
 * decision, so a closed vocabulary is not tidiness — an anchor nobody can
 * enumerate is one nobody can audit.
 */
import {
  parseTeam, isValidTeam, teamLabel, compareTeams, isEligible,
  teamsForLevel, teamCodeCheck, AGE_GROUPS, LEVELS,
  ageAtCutoff, cutoffFor, CUTOFF_MONTH, CUTOFF_DAY,
  seasonYearFor, seasonLabel, SEASON_SPANS_NEW_YEAR, SEASON_START_MONTH,
  ageGroupOf, seasonInHand, sideForGroup,
} from "../src/teams.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

// ── A. Schools stop at U16 ───────────────────────────────
group("A. A school has no U17, U18 or U19");
for (const bad of ["U17A", "U18A", "U19A", "U19"])
  ok(`${bad} is not a school team`, isValidTeam(bad, "school") === false);
for (const good of ["U9A", "U13B", "U16A", "U16"])
  ok(`${good} is a school team`, isValidTeam(good, "school") === true);
ok("U8 is below the youngest band", isValidTeam("U8A", "school") === false);
ok("the school bands are U9 to U16",
   AGE_GROUPS.school[0] === 9 && AGE_GROUPS.school[AGE_GROUPS.school.length - 1] === 16);

// ── B. Over 16 is OPEN, named by rank ────────────────────
group("B. Above the age groups, teams are ranked");
ok("1XI is a school team", isValidTeam("1XI", "school") === true);
ok("...and reads as 1st XI", teamLabel("1XI") === "1st XI");
ok("2XI reads as 2nd XI", teamLabel("2XI") === "2nd XI");
ok("3XI reads as 3rd XI", teamLabel("3XI") === "3rd XI");
ok("4XI reads as 4th XI", teamLabel("4XI") === "4th XI");
ok("11XI reads as 11th XI, not 11st", teamLabel("11XI") === "11th XI");
ok("an open team has a rank and no age", parseTeam("2XI")?.rank === 2 && parseTeam("2XI")?.age === null);
ok("an age team has an age and no rank", parseTeam("U14B")?.age === 14 && parseTeam("U14B")?.rank === null);
ok("...and carries its division", parseTeam("U14B")?.division === "B");
ok("a division is optional", parseTeam("U14")?.division === null);

// ── C. Representative cricket DOES have U19 ──────────────
group("C. Provincial and national select on age");
ok("U19 is a provincial team", isValidTeam("U19A", "provincial") === true);
ok("...and a national one", isValidTeam("U19A", "national") === true);
ok("...and still not a school one", isValidTeam("U19A", "school") === false);
ok("a province fields no 1st XI", isValidTeam("1XI", "provincial") === false);
// The case that has to be representable: a boy in his school's 1st XI who is
// also picked for a provincial U19 side. Both are true in the same season.
ok("both can be valid at once, at their own levels",
   isValidTeam("1XI", "school") && isValidTeam("U19A", "provincial"));
ok("every level is named", LEVELS.length === 4 && LEVELS.includes("club"));

// ── D. Nonsense is refused ───────────────────────────────
group("D. The vocabulary is closed");
for (const junk of ["", "  ", "First XI", "1st XI", "U16Z", "0XI", "21XI", "XI", "U", null, 42, {}])
  ok(`${JSON.stringify(junk)} does not parse`, parseTeam(junk) === null);
ok("the SQL check accepts a real code",
   new RegExp(/** @type {RegExpMatchArray} */ (teamCodeCheck("t").match(/'\^(.*)\$'/))[0].slice(1, -1)).test("U14A"));
ok("...and rejects U19 shaped like a school team is not its job",
   /U\(9\|10\|11\|12\|13\|14\|15\|16\|17\|18\|19\)/.test(teamCodeCheck("t")));

// ── E. Reading order ─────────────────────────────────────
group("E. Sorted the way a team sheet is read");
{
  const order = ["U13A", "1XI", "U16A", "2XI", "U16B", "U9A"].sort(compareTeams);
  ok("open sides come first", order[0] === "1XI" && order[1] === "2XI");
  ok("then age groups, oldest first", order[2] === "U16A" && order[3] === "U16B");
  ok("...down to the youngest", order[order.length - 1] === "U9A");
  ok("an unparseable code sorts last, not first",
     ["U13A", "rubbish", "1XI"].sort(compareTeams)[2] === "rubbish");
}

// ── F. Eligibility is an upper bound ─────────────────────
group("F. U14 means under 14 when the year began");
ok("a boy whose group is U14 plays U14", isEligible(14, "U14A") === true);
ok("a younger boy may play up", isEligible(12, "U14A") === true);
ok("a boy whose group is U15 may not play down", isEligible(15, "U14A") === false);
ok("an open team has no age limit", isEligible(19, "1XI") === true);
// born is masked behind player.age.read. A caller who may not read a date of
// birth must not be handed an eligibility answer computed from one.
ok("an unknown group answers null, not false", isEligible(null, "U14A") === null);
ok("an unparseable team answers null", isEligible(14, "rubbish") === null);

// ── F2. The day it is read, and the group it gives ──────
//
// Once, on 1 January. The school year is the calendar year, cricket in Terms 1
// and 4 of the same one, so his group is the season's year less his birth year
// and no side changes during it. db/99 §220 asks the database the same table.
group("F2. A school's age groups: the season's year less his year of birth");
{
  ok("the day is the first of January", CUTOFF_MONTH === 1 && CUTOFF_DAY === 1 && cutoffFor(2026).toISOString().startsWith("2026-01-01"));
  // AGE_GROUPS_AND_TEAMS §1.2, season 2027: born, group, may he play U13, U14, U15.
  for (const [born, own, u13, u14, u15] of /** @type {[string, number, boolean, boolean, boolean][]} */ ([
    ["2012-01-01", 15, false, false, true], ["2012-01-02", 15, false, false, true], ["2012-02-29", 15, false, false, true],
    ["2012-06-15", 15, false, false, true], ["2012-08-15", 15, false, false, true], ["2012-12-31", 15, false, false, true],
    ["2013-01-01", 14, false, true, true], ["2013-01-02", 14, false, true, true], ["2013-12-31", 14, false, true, true],
    ["2014-01-02", 13, true, true, true]])) {
    const terms = ["2027-02-14", "2027-10-10"].map((d) => ageGroupOf(born, d));
    ok(`born ${born}: U${own} in Term 1 and in Term 4 of 2027`, terms.every((g) => g === own));
    ok(`...U13 ${u13}, U14 ${u14}, U15 ${u15}`, isEligible(own, "U13A") === u13 && isEligible(own, "U14A") === u14 && isEligible(own, "U15A") === u15);
  }
  let bad = 0, n = 0;
  for (let d = Date.UTC(2005, 0, 1); d <= Date.UTC(2020, 11, 31); d += 86400000)
    for (let y = 2027; y <= 2030; y += 1) { n += 1; if (ageGroupOf(new Date(d), `${y}-03-01`) !== y - new Date(d).getUTCFullYear()) bad += 1; }
  ok(`every day of birth 2005 to 2020 in seasons 2027 to 2030 (${n})`, n > 20000 && bad === 0);
  ok("his age on the day is still his age", ageAtCutoff("2012-06-14", "2027-06-01") === 14 && ageAtCutoff("2012-01-01", "2027-06-01") === 15);
  ok("29 February: 14 on 1 January 2027 and 15 on 1 January 2028", ageAtCutoff("2012-02-29", "2027-06-01") === 14 && ageAtCutoff("2012-02-29", "2028-06-01") === 15);
  ok("an unknown date of birth answers null", ageGroupOf(null, "2027-06-01") === null && ageAtCutoff(null, "2027-06-01") === null);
  ok("an unparseable date answers null", ageGroupOf("not-a-date", "2027-06-01") === null && ageGroupOf("2012-03-15", new Date("rubbish")) === null);
}

// ── F2b. Who moves up, and to what ───────────────────────
group("F2b. The season in hand, and the side suggested");
{
  const at = (/** @type {string} */ d) => { const s = seasonInHand(new Date(`${d}T12:00:00+02:00`)); return `${s.season}${s.ahead ? " ahead" : ""}`; };
  ok("until 1 December it is this year's; from 2 December the next", at("2026-12-01") === "2026" && at("2026-12-02") === "2027 ahead" && at("2026-12-31") === "2027 ahead" && at("2027-01-01") === "2027");
  ok("his own group, the same letter", sideForGroup(14, "U13C").join() === "U14C" && sideForGroup(15, "U14").join() === "U15");
  ok("two groups up, where his age says so", sideForGroup(16, "U14A").join() === "U16A");
  ok("above U16, every open side", sideForGroup(17, "U16A").join() === "1XI,2XI,3XI" && sideForGroup(17, "U16A", { openSides: 2 }).length === 2);
  ok("nobody who is not over it, and nobody from an open side", !sideForGroup(14, "U14A").length && !sideForGroup(12, "U14A").length && !sideForGroup(19, "1XI").length && !sideForGroup(null, "U14A").length);
}

// ── F3. A club season is named for two years, and keeps time differently ──
//
// Above school level the season is the southern summer — spring through
// autumn, "the 2025/26 season" — and winter belongs to northern tours and
// county cricket. Such a season straddles 1 January, so the year of the match
// is NOT the year of the season, and taking one for the other is wrong in the
// direction that matters: every player computes a year young from September to
// December, and a fourteen-year-old passes an under-13 check in October.
//
// The same fixture dates therefore give different answers at different levels,
// and that is correct rather than a contradiction. Both are asserted here
// against each other, because a rule that is right at one level and silently
// applied at another is the failure this whole block exists to catch.
group("F3. Above school, the season straddles the new year");
{
  const born = (/** @type {string} */ s) => new Date(s + "T00:00:00Z");
  const on   = (/** @type {string} */ s) => new Date(s + "T00:00:00Z");
  const B = born("2011-03-15");             // turns 15 in March 2026

  ok("school seasons do not straddle", SEASON_SPANS_NEW_YEAR.school === false);
  ok("club, provincial and national seasons do",
     SEASON_SPANS_NEW_YEAR.club && SEASON_SPANS_NEW_YEAR.provincial &&
     SEASON_SPANS_NEW_YEAR.national);
  // The boundary must sit in the off-season or it splits a fixture list.
  ok("the season boundary is in midwinter", SEASON_START_MONTH === 7);

  // October and February are ONE club season and answer to one 1 January.
  ok("a spring fixture belongs to the season that ends next year",
     seasonYearFor(on("2025-10-10"), "club") === 2026);
  ok("...and a summer fixture in the new year to the same season",
     seasonYearFor(on("2026-02-14"), "club") === 2026);
  ok("...which is written the way people say it",
     seasonLabel(on("2025-10-10"), "club") === "2025/26" &&
     seasonLabel(on("2026-02-14"), "club") === "2025/26");
  ok("a club player is the same age all season",
     ageAtCutoff(B, on("2025-10-10"), "club") === 14 &&
     ageAtCutoff(B, on("2026-02-14"), "club") === 14);

  // The SAME two dates at school level are two different school years, and the
  // boy is genuinely a different age in each.
  ok("a school season is named for one year",
     seasonLabel(on("2025-10-10"), "school") === "2025" &&
     seasonLabel(on("2026-02-14"), "school") === "2026");
  ok("...so the same dates split across two school years",
     ageAtCutoff(B, on("2025-10-10"), "school") === 13 &&
     ageAtCutoff(B, on("2026-02-14"), "school") === 14);
  // Which is the point: the two levels disagree, on purpose.
  ok("the levels disagree about October, and must",
     ageAtCutoff(B, on("2025-10-10"), "school") !==
     ageAtCutoff(B, on("2025-10-10"), "club"));

  // The direction of the error, if a school rule were used for a club season.
  ok("the school rule would let a boy who is U15 at his club pass an under-14 check in spring",
     isEligible(ageGroupOf(B, on("2025-10-10"), "school"), "U14A") === true &&
     isEligible(ageGroupOf(B, on("2025-10-10"), "club"),   "U14A") === false);

  // A winter date is off-season, and falls to the season just ended.
  ok("a June date belongs to the season ending that year",
     seasonLabel(on("2026-06-01"), "club") === "2025/26");
  ok("a July date has turned over to the next",
     seasonLabel(on("2026-07-01"), "club") === "2026/27");

  ok("an unparseable date has no season", seasonYearFor(new Date("rubbish"), "club") === null);
  ok("...and no age", ageAtCutoff(B, new Date("rubbish"), "club") === null);
}

// ── F2. The year is South Africa's ───────────────────────
group("F2. At 00:30 on 1 January in South Africa it is the new year, though UTC says the old one");
{
  const night = new Date("2027-01-01T00:30:00+02:00");
  ok("a school season is the new year's", seasonYearFor(night) === 2027);
  ok("...and the last minute of the old year is the old year's", seasonYearFor(new Date("2026-12-31T23:59:00+02:00")) === 2026);
  ok("a bare day keeps its year at both ends", seasonYearFor("2027-01-01") === 2027 && seasonYearFor("2026-12-31") === 2026);
  ok("a boy born on 1 January 2013 is 14 at that cut-off", ageAtCutoff("2013-01-01", night) === 14);
  ok("...and U14 all that year, with his birth year", ageGroupOf("2013-01-01", night) === 14);
}

// ── G. Enumerating a level ───────────────────────────────
group("G. What a level may field");
{
  const school = teamsForLevel("school", { divisions: ["A", "B"], openSides: 2 });
  ok("open sides lead", school[0] === "1XI" && school[1] === "2XI");
  ok("age groups follow, oldest first", school[2] === "U16A");
  ok("no U17 or above appears", school.every((c) => !/^U1[789]/.test(c)));
  ok("every code it lists is valid at that level",
     school.every((c) => isValidTeam(c, "school")));

  const prov = teamsForLevel("provincial", { divisions: ["A"], openSides: 3 });
  ok("a province lists no open sides", prov.every((c) => !/XI$/.test(c)));
  ok("...and does list U19", prov.includes("U19A"));
}

console.log(`\n${"─".repeat(52)}\nTEAMS SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

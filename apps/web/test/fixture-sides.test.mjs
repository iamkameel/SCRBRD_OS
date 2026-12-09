/**
 * The two sides of Arrange a Fixture (Kameel, 8 Dec 2026): School → Age group
 * → Team on both sides, the full list for every school, the away side empty
 * until chosen, the free-text opponent gone from the dialog, and the home
 * school following the list as it loads.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/fixture-sides.test.mjs
 */
import { readFileSync } from "node:fs";
import { teamLabel, isValidTeam } from "@scrbrd/policy/teams";
import {
  OPEN, SCHOOL_SIDES, AGE_GROUP_CHOICES, EMPTY_SIDE, ageGroupOf, teamsIn, pickSide, sideComplete,
  homeSchoolIdFor, awaySchoolChoices,
} from "../src/lib/fixtureSides.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("\nA. The age groups: Open, then U16 down to U9");
ok("Open first, then U16…U9", eq(AGE_GROUP_CHOICES, [OPEN, "U16", "U15", "U14", "U13", "U12", "U11", "U10", "U9"]), AGE_GROUP_CHOICES.join(","));
ok("no U17, U18 or U19 at a school", !AGE_GROUP_CHOICES.some((g) => /U1[789]/.test(g)));

console.log("\nB. The full list, from teams.mjs");
const open = teamsIn(OPEN);
ok("Open starts at the 1st XI, labelled by teamLabel()", open[0]?.value === "1XI" && open[0]?.label === "1st XI");
ok("...then 2nd XI and 3rd XI", open[1]?.label === "2nd XI" && open[2]?.label === "3rd XI");
ok("...onwards as far as teams.mjs admits (20th XI)", open.length === 20 && open.at(-1)?.value === "20XI" && open.at(-1)?.label === "20th XI", String(open.length));
ok("an age group offers A to F", eq(teamsIn("U16").map((o) => o.value), ["U16A", "U16B", "U16C", "U16D", "U16E", "U16F"]));
ok("...labelled U16A…", teamsIn("U16")[0]?.label === "U16A" && teamsIn("U9").at(-1)?.label === "U9F");
ok("every team offered is a valid school team", SCHOOL_SIDES.every((c) => isValidTeam(c, "school")));
ok("every team's label is teamLabel()'s", AGE_GROUP_CHOICES.every((g) => teamsIn(g).every((o) => o.label === teamLabel(o.value))));
ok("the list is 20 open sides and 8 × 6 age-group sides", SCHOOL_SIDES.length === 20 + 48, String(SCHOOL_SIDES.length));
ok("an unknown age group offers nothing", teamsIn("U19").length === 0 && teamsIn("").length === 0);
ok("ageGroupOf reads both halves", ageGroupOf("1XI") === OPEN && ageGroupOf("U14B") === "U14" && ageGroupOf("nonsense") === "");

console.log("\nC. A side, chosen level by level");
let s = pickSide(EMPTY_SIDE, "schoolId", "s1");
ok("a school chosen", s.schoolId === "s1" && !s.ageGroup && !s.teamCode);
s = pickSide(s, "ageGroup", "U14");
s = pickSide(s, "teamCode", "U14B");
ok("then an age group and a team: complete", sideComplete(s), JSON.stringify(s));
ok("another age group clears the team", eq(pickSide(s, "ageGroup", "U15"), { schoolId: "s1", ageGroup: "U15", teamCode: "" }));
ok("the same age group again keeps it", pickSide(s, "ageGroup", "U14").teamCode === "U14B");
ok("another school keeps the age group and team (every school offers the same list)", eq(pickSide(s, "schoolId", "s2"), { schoolId: "s2", ageGroup: "U14", teamCode: "U14B" }));
ok("no school clears the whole side", eq(pickSide(s, "schoolId", ""), EMPTY_SIDE));
ok("a team outside the age group is not taken", pickSide(s, "teamCode", "1XI").teamCode === "");
ok("an empty side is not complete", !sideComplete(EMPTY_SIDE));
ok("a side missing its team is not complete", !sideComplete({ schoolId: "s1", ageGroup: "U14", teamCode: "" }));
ok("a team that does not match its age group is not complete", !sideComplete({ schoolId: "s1", ageGroup: "U14", teamCode: "U15A" }));
ok("an open side completes", sideComplete({ schoolId: "s1", ageGroup: OPEN, teamCode: "2XI" }));
ok("EMPTY_SIDE cannot be changed in place", Object.isFrozen(EMPTY_SIDE));

console.log("\nD. The home school follows the list as it loads (the bug)");
const one = [{ id: "h1", name: "Hilton College" }];
const two = [{ id: "h1", name: "Hilton College" }, { id: "h2", name: "Westville Boys' High" }];
ok("before the list loads, none", homeSchoolIdFor("", []) === "");
ok("once one school has loaded, that one, though nothing was chosen at mount", homeSchoolIdFor("", one) === "h1");
ok("with two, none until one is chosen", homeSchoolIdFor("", two) === "");
ok("a choice in the list stands", homeSchoolIdFor("h2", two) === "h2");
ok("a choice no longer in the list does not", homeSchoolIdFor("gone", two) === "" && homeSchoolIdFor("gone", one) === "h1");

console.log("\nE. The away schools: every school on SCRBRD");
const live = [{ id: "w", name: "Westville Boys' High" }, { id: "h1", name: "Hilton College" }];
ok("the public list, by name", eq(awaySchoolChoices(live, []).map((x) => x.id), ["h1", "w"]));
ok("the person's own schools while it loads", eq(awaySchoolChoices([], one).map((x) => x.id), ["h1"]));
ok("one row per school when both have it", awaySchoolChoices(live, one).length === 2);
ok("nothing at all is an empty list, not a crash", eq(awaySchoolChoices(undefined, undefined), []));

console.log("\nF. The dialog (source): what Kameel decided");
const src = readFileSync(new URL("../src/views/fixtures.jsx", import.meta.url), "utf8");
const modal = src.slice(src.indexOf("function AddFixtureModal"), src.indexOf("function RescheduleFixture"));
ok("the 'Not on SCRBRD' option is gone", !/Not on SCRBRD"\]|"Not on SCRBRD"/.test(modal) && !/awayMode/.test(modal));
ok("no free-text opponent is posted", !/opponent:\s*opponent/.test(modal) && !/placeholder="e\.g\. Michaelhouse/.test(modal));
ok("the away side starts empty", /useState\(EMPTY_SIDE\)[\s\S]{0,80}const \[away, setAway\] = useState\(EMPTY_SIDE\)/.test(modal));
ok("the home school is not fixed at mount from fixtureSchools[0]", !/useState\(fixtureSchools\[0\]/.test(modal) && /homeSchoolIdFor\(/.test(modal));
ok("both sides post a school and a team code", /awaySchoolId: away\.schoolId, awayTeamCode: away\.teamCode/.test(modal));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

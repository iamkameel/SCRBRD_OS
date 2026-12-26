/**
 * The sides a school fields (db/242): what a place that picks one offers, the list by age, and what stands on a side.
 *
 *   node apps/web/test/school-sides.test.mjs
 */
import { readFileSync } from "node:fs";
import { teamsForLevel } from "@scrbrd/policy/teams";
import { GROUPS, boysWords, byAge, coachWords, codesOf, sideChoices, sideRefused, standsWords } from "../src/lib/schoolSides.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 240)}`); } };
const codes = (x) => x.map((c) => c.code), A = "a", B = "b";

console.log("\nWhat a picker offers");
const listed = [{ school: A, code: "U14D" }, { school: A, code: "1XI" }, { school: B, code: "U9F" }];
const got = sideChoices(listed, { school: A, extra: ["U19A", null, undefined] });
ok("the school's own first, in reading order, with the one he is in", codes(got).slice(0, 3).join() === "1XI,U19A,U14D" && got.slice(0, 3).every((c) => c.own), codes(got).slice(0, 5));
ok("then every code offered before: nothing is taken away", teamsForLevel("school").every((c) => codes(got).includes(c)) && new Set(codes(got)).size === got.length);
ok("...said to be new to the list", got.find((c) => c.code === "U15A").label === "U15A (not on your list yet)" && got.find((c) => c.code === "1XI").label === "1st XI");
ok("another school's side is not his", !codes(sideChoices(listed, { school: A, base: [] })).includes("U9F"));
ok("no list, or one that could not be read: exactly the choices as they were", JSON.stringify(codes(sideChoices([]))) === JSON.stringify(teamsForLevel("school")) && sideChoices([]).every((c) => !/list/.test(c.label)));
ok("no school said: every school's he reads", codes(sideChoices(listed, { base: [] })).join() === "1XI,U14D,U9F");

console.log("\nWhat the office adds");
const offer = GROUPS.flatMap(codesOf), sql = readFileSync(new URL("../../../db/242_school_side.sql", import.meta.url), "utf8");
const takes = new RegExp(sql.match(/c !~ '([^']+)'/)[1]);
ok("U9 to U16 with A to F, and 1st XI onward", GROUPS.join() === "Open,U16,U15,U14,U13,U12,U11,U10,U9" && codesOf("U14").join() === "U14A,U14B,U14C,U14D,U14E,U14F" && codesOf("Open")[0] === "1XI");
ok("the database takes each of them, and no U17, U19 or bare U14", offer.every((c) => takes.test(c)) && offer.length === 68 && !["U17A", "U19A", "U14", "21XI", "U8A"].some((c) => takes.test(c)), offer.length);

console.log("\nThe list, and the words");
const side = (code, boys = 0, coaches = []) => ({ code, boys, coaches, nextOn: null, addedAt: null, addedBy: null, retiredAt: null, retiredBy: null });
ok("by age, the open sides first", byAge([side("U14B"), side("U14A"), side("2XI"), side("U16A")]).map((g) => `${g.title}: ${g.sides.map((s) => s.code)}`).join("; ") === "Open sides: 2XI; Under 16: U16A; Under 14: U14A,U14B");
ok("boys and coach", boysWords(0) === "No boys yet" && boysWords(1) === "1 boy" && coachWords([]) === "No coach yet" && coachWords(["V One", "V Two"]) === "Coach: V One, V Two");
const s = standsWords("U14A", { boys: 2, people: [{ name: "V Coach", role: "coach" }], fixtures: [{ id: "1", on: "2027-01-16", opponent: "V Away" }] }, { role: () => "Coach", day: () => "16 Jan" });
ok("each thing that stands on it, and the way there", s.map((l) => l.to).join() === "squad,staff,matches" && s[0].words === "2 boys are in the U14A. Move them first." && s[1].words === "V Coach is its coach. End that role first." && /^It plays V Away on 16 Jan\. Call it off/.test(s[2].words), s);
ok("nothing said of what does not", standsWords("U14A", { boys: 0, people: [], fixtures: [] }, { role: String, day: String }).length === 0);
const route = readFileSync(new URL("../../../services/api/write/school-sides-api.mjs", import.meta.url), "utf8");
for (const c of new Set([...sql.matchAll(/SELECT false, '([a-z_]+)'::text/g)].map((m) => m[1]))) ok(`${c}: a status and a sentence`, new RegExp(`${c}: \\d{3}`).test(route) && /[.:]$/.test(sideRefused({ status: 422, code: c })) && sideRefused({ status: 422, code: c }) !== sideRefused({ status: 422, code: "?" }), c);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

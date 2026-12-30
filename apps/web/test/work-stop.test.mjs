/**
 * The words of a stop (db/251, lib/workStop.js; docs/design/SAFEGUARDING_DSO.md §5).
 *
 *   - Every refusal the server can give the officer says whether he is stopped, and never a raw code.
 *   - What anybody but the officer reads never says why, or that there is a concern.
 *   - What he keeps is said of what the server still lets him hold, and of nothing else.
 *   - "Suspended by the DSO since" is drawn only where the server sent the time.
 *
 *   node apps/web/test/work-stop.test.mjs
 */
import { readFileSync } from "node:fs";
import { NOT_AT_PRESENT, aboveWords, busWords, leftWords, liftRefused, onTheRoadWords, ownerWords, staysWords, stopRefused, stopsWords, toldWords } from "../src/lib/workStop.js";
import { DECIDE_WORDS } from "../src/lib/decideWords.js";
import { transportWords } from "../src/lib/transportBook.js";
import { peopleWithRoles, stopLines } from "../src/lib/people.js";
import { staffFrom } from "../src/lib/staff.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");
const WHY = /concern|safeguard|complain|allegat|police|stopped by/i;

const sql = read("../../../db/251_officer_stops_an_adult.sql");
const bodyOf = (/** @type {string} */ fn) => sql.slice(sql.indexOf(`FUNCTION ${fn}(`), sql.indexOf("LANGUAGE", sql.indexOf(`FUNCTION ${fn}(`)));
const codes = (/** @type {string} */ fn) => [...new Set([...bodyOf(fn).matchAll(/false, '([a-z_]+)'/g)].map((m) => m[1]))];
const stops = codes("safeguarding_suspend"), lifts = codes("safeguarding_suspension_lift");
ok("the server's refusals are read from its own file", stops.length >= 5 && lifts.length >= 2, `${stops} / ${lifts}`);
const FALLBACK = /SCRBRD didn't take it/;
for (const c of stops) if (!["already_stopped", "system"].includes(c)) ok(`stop, ${c}: not stopped, and why`, /^A Person is not stopped\. /.test(stopRefused(c, "A Person")) && !FALLBACK.test(stopRefused(c, "A Person")), stopRefused(c, "A Person"));
for (const c of lifts) if (c !== "already_lifted") ok(`lift, ${c}: still stopped, and why`, /^A Person is still stopped\. /.test(liftRefused(c, "A Person")) && !FALLBACK.test(liftRefused(c, "A Person")), liftRefused(c, "A Person"));
ok("a code nobody wrote words for still says which it is", /is not stopped/.test(stopRefused("new_word", "A")) && !/new_word/.test(stopRefused("new_word", "A")));

const p = { personId: "p", name: "A Person", roles: ["Coach, 1XI"], duties: 0, trips: 0, lifts: 0, liftsOnTheRoad: 0, parent: false, pupil: false };
ok("nothing to come, nothing said of it", stopsWords(p, "S").length === 1);
ok("one of a thing", /^1 school trip still to come needs somebody else/.test(stopsWords({ ...p, trips: 1 }, "S")[1]), stopsWords({ ...p, trips: 1 }, "S")[1]);
ok("several", /^2 match or first aid duties, 1 school trip and 3 lifts still to come need somebody else/.test(stopsWords({ ...p, duties: 2, trips: 1, lifts: 3 }, "S")[1]));
ok("a parent keeps a child's page, and only a parent is told so", /own child/.test(staysWords({ ...p, parent: true }).join()) && !/child/.test(staysWords(p).join()));
ok("children in the car now", onTheRoadWords(p) === null && /in A Person's car now/.test(onTheRoadWords({ ...p, liftsOnTheRoad: 1 }) ?? ""));
ok("...is not one that needs somebody else", stopsWords({ ...p, trips: 1, busOnTheRoad: 1 }, "S").length === 1);
ok("a bus he is driving now", busWords(p) === null && /is driving a school bus now.*told only then/.test(busWords({ ...p, busOnTheRoad: 1 }) ?? ""));
ok("above the school: told where he isn't the one named, or runs the office; not otherwise", aboveWords(p, true, ["W Above"]) === null && /^W Above, .* is told .* not why/.test(aboveWords(p, false, ["W Above"]) ?? "")
  && /may be told/.test(aboveWords({ ...p, roles: ["Principal"] }, true, ["W Above"]) ?? "") && aboveWords(p, false, []) === null);
ok("the owner: whom to phone, by name where there is one", /Phone W Above/.test(ownerWords(p, ["W Above"])) && /Guardian's app/.test(ownerWords(p, [])));
ok("nobody is told why", /^Nobody is told why\./.test(toldWords(p, "S")) && !/suspended/.test(toldWords({ ...p, roles: [] }, "S")));

ok("work refused him: the same words everywhere, and no reason in them", DECIDE_WORDS.not_at_present === NOT_AT_PRESENT && !WHY.test(NOT_AT_PRESENT) && !/suspend/i.test(NOT_AT_PRESENT));
for (const f of ["enrol", "matchOfficials", "OfficialsView", "support", "firstaid/PutOn"]) ok(`${f} says it`, /not_at_present:\s+NOT_AT_PRESENT/.test(read(`../src/views/${f}.jsx`)));
ok("the bus booking says it, and that nothing changed", transportWords({ status: 409, code: "not_at_present" }).text.startsWith(NOT_AT_PRESENT), JSON.stringify(transportWords({ status: 409, code: "not_at_present" })));

const at = (/** @type {string} */ role, /** @type {string} */ s = "S") => ({ id: role, role, schoolName: s });
ok("nothing left, nothing offered", leftWords({ assignments: [] }).length === 0);
ok("his child, and his other school", leftWords({ assignments: [at("guardian"), at("coach", "Other School"), at("scorer", "Other School")] }).join("|") === "Your own child's page, as before.|Your work at Other School, as before.");

const users = [{ id: "p", name: "A Person", role: "coach", status: "active", school: "s" }];
const held = (/** @type {any} */ since) => [{ id: "a", personId: "p", role: "coach", team: "1XI", school: "s", active: true, stoppedSince: since }, { id: "b", personId: "p", role: "scorer", school: "s", active: true, stoppedSince: since }];
const lines = (/** @type {any} */ since) => stopLines(peopleWithRoles(users, held(since), "2027-01-01")[0]);
ok("since when, once for his two roles", lines("2026-12-30T08:00:00Z").length === 1 && /^Suspended by the DSO since 30 Dec 2026$/.test(lines("2026-12-30T08:00:00Z")[0]), lines("2026-12-30T08:00:00Z"));
ok("nothing where the server sent nothing", lines(null).length === 0 && staffFrom(users, held(null), "2027-01-01")[0].stops.length === 0);
ok("the staff list has it too", staffFrom(users, held("2026-12-30T08:00:00Z"), "2027-01-01")[0].stops.length === 1);

const page = read("../src/auth/StoppedWork.jsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
ok("his page never says why", !/concern|complain|allegat|investigat/i.test(page));

console.log(`\nwork-stop: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/**
 * "Show SCRBRD as" (lib/showAs.js; Kameel, 26 Dec 2026): the roles a person holds in words, what each lays out, and
 * that it only ever narrows what is drawn. The session is the real one, from a server that is not there.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/show-as.test.mjs
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

const kept = new Map();
const g = /** @type {any} */ (globalThis);
g.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
let person = /** @type {any} */ (null);
g.fetch = async (url) => ({ ok: true, status: 200, headers: new Map(), json: async () => (/\/api\/session$/.test(String(url)) ? person : {}), text: async () => JSON.stringify(person) });
const { refreshProfile } = await import("../src/lib/session.js");
const { rolesHeld, showAs, shownAs, shownAssignments, shownRoles, whatHeIs } = await import("../src/lib/showAs.js");
const { shownPersonaOf } = await import("../src/lib/features.js");
const { navForRoles } = await import("../src/design/roles.js");
const as = async (id, assignments) => { person = { user: { id, name: "A Person" }, assignments }; await refreshProfile(); };
const A = { school: "s1", schoolName: "Hilton College" }, B = { school: "s2", schoolName: "Westville Boys' High" };

group("What he is here, in words");
{
  const w = (list) => rolesHeld(list).map((r) => r.words).join(" · ");
  ok("a coach of a side, and a parent", w([{ role: "coach", team: "U15A", ...A }, { role: "guardian", liveSubjects: ["p1"], ...A }]) === "Coach, U15A · Parent of 1", w([{ role: "coach", team: "U15A", ...A }, { role: "guardian", liveSubjects: ["p1"], ...A }]));
  ok("one role once, with each of its sides", w([{ role: "coach", team: "U15A", ...A }, { role: "coach", team: "U14B", ...A }]) === "Coach, U15A and U14B");
  ok("the school too, where he is at more than one", w([{ role: "coach", team: "U15A", ...A }, { role: "guardian", subjects: ["p1", "p2"], ...B }]) === "Coach, U15A, Hilton College · Parent of 2");
  ok("the office by its school", w([{ role: "schooladmin", ...A }]) === "School office, Hilton College");
  ok("a pupil's two are one role", rolesHeld([{ role: "player", team: "1XI", ...A }, { role: "selfaccess", subjects: ["p1"], ...A }]).map((r) => `${r.key}:${r.roles}:${r.words}`).join() === "player:player,selfaccess:Pupil");
  ok("the owner", w([{ role: "superadmin", school: null }]) === "Owner");
  ok("a role the shell does not know is not offered", rolesHeld([{ role: "nobody" }]).length === 0);
}

group("Choosing one: kept for him, on this phone, and only while he holds it beside another");
{
  await as("u1", [{ role: "coach", team: "1XI", ...A }, { role: "guardian", liveSubjects: ["p1"], ...A }]);
  ok("everything, until he chooses", shownAs() === null && shownRoles().join() === "coach,guardian" && whatHeIs("coach") === "Coach, 1XI · Parent of 1");
  showAs("guardian");
  ok("his Today is that role's alone", shownAs()?.key === "guardian" && shownAssignments().every((a) => a.role === "guardian") && shownPersonaOf("coach") === "family");
  ok("kept by his account, and by a role's name: no child, no school", kept.get("scrbrd:show-as") === JSON.stringify({ who: "u1", as: "guardian" }));
  await as("u2", [{ role: "coach", ...A }, { role: "guardian", ...A }]);
  ok("anybody else on this phone is shown everything", shownAs() === null);
  await as("u1", [{ role: "coach", team: "1XI", ...A }]);
  ok("the role gone from him, everything", shownAs() === null);
  await as("u1", [{ role: "coach", ...A }, { role: "guardian", ...A }]);
  showAs(null);
  ok("Show everything forgets it", shownAs() === null && !kept.has("scrbrd:show-as"));
  ok("signing out forgets it, and an ending he did not ask for does not", /export function signOut\(\)[^]*?showAs\(null\);[^]*?\n}/.test(src("lib/session.js")) && !/export function forgetPerson\(\)[^]*?showAs[^]*?\n}/.test(src("lib/session.js")));
}

group("Never a permission");
{
  ok("the server is told nothing of it: it sends nothing, and nothing that does reads it", !/from "\.\/api\.js"|fetch\(/.test(src("lib/showAs.js")) && !/showAs|shownAs/.test(src("lib/api.js")));
  ok("the reach that opens an address loses nothing to it", /return \[\.\.\.nav, \.\.\.also\]/.test(src("lib/features.js")));
  ok("the dock and the menu are never wider than it", /return his\.filter\(\(k\) => all\.includes\(k\)\);/.test(src("lib/features.js")));
  ok("a parent who also scores, shown as a parent, has the family's four", navForRoles(["guardian"]).join() === "children,fixtures,notices,family");
}

console.log(`\nSHOW AS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

// An adult's own page (lib/myWork.js): his sides, since when, and his papers in words.
import { hereSince, paperWords, sidesLed, teamOrder } from "../src/lib/myWork.js";
let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`); } };
const A = [{ role: "coach", school: "s1", team: "U15A", from: "2025-01-10" }, { role: "assistantcoach", school: "s1", team: "1XI", from: "2024-02-01T00:00:00Z" },
  { role: "teammanager", school: "s1", team: "U15A", from: null }, { role: "guardian", school: "s1", team: null, from: "2026-01-01" }, { role: "coach", school: "s2", team: null }];
ok("each side he leads, once; a parent leads none, and a coach with no side has none", sidesLed(A).map((x) => x.team).join() === "1XI,U15A");
ok("since the first of them", hereSince(A) === "2024-02-01" && hereSince([]) === null);
const day = (/** @type {string} */ d) => d;
ok("a paper says its date and what is owed", paperWords({ status: "current", expiresOn: "2027-01-01" }, day) === "Good until 2027-01-01"
   && /^Ran out on 2026-01-01/.test(paperWords({ status: "expired", expiresOn: "2026-01-01" }, day)) && /Renew it now/.test(paperWords({ status: "expiring", expiresOn: "2026-12-31" }, day)));
ok("a school's sides, first teams first, then the oldest", teamOrder([{ school: "s", team: "U14A" }, { school: "s", team: "2XI" }, { school: "s", team: "U16A" }, { school: "s", team: "1XI" }, { school: "s", team: "1XI" }, { school: "s", team: null }]).map((x) => x.team).join() === "1XI,2XI,U16A,U14A");
console.log(`\nMY WORK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/**
 * /app/demo (apps/web/src/demo): the match it opens on, its invented names, and
 * the home side's name as the address may give it.
 *
 *   node apps/web/test/demo-match.test.mjs
 */
import { readFileSync } from "node:fs";
import { deriveInnings, scoringReadiness } from "@scrbrd/scoring";
import { HOME_XI, VISITORS_XI, demoMatch } from "../src/demo/match.js";
import { DEFAULT_HOME, homeFor, homeName } from "../src/demo/home.js";
import { padMenuGroups } from "../src/scorer/padMenuModel.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };

const m = demoMatch("Home 1XI");
const inn = deriveInnings(m.events[0], {});
ok("38 for 2 after 6.2 overs", inn.runs === 38 && inn.wickets === 2 && inn.balls === 38, [inn.runs, inn.wickets, inn.balls]);
ok("the next tap is a ball: two batters in, a bowler part-way through his over", scoringReadiness(inn).ready === true, scoringReadiness(inn));
ok("nobody bowls two overs running", (() => { const by = []; for (const b of inn.ballLog) if (by.at(-1) !== b.bowlerId) by.push(b.bowlerId); return by.length === 7; })());
ok("shots on the wagon wheel", inn.ballLog.filter((b) => b.placementSource === "point").length === 8);
ok("every event has an id of its own", new Set(m.events.flat().map((e) => e.id)).size === m.events.flat().length && m.events.flat().every((e) => e.id));
ok("no match id, so nothing is saved, queued or sent", m.cfg.matchId === null && m.cfg.demo === true && m.cfg.live === undefined && m.cfg.practice === undefined);
ok("the other innings knows its squads", deriveInnings(m.events[1], {}).squad.length === 11);
const plain = (x) => JSON.stringify(x.events.flat().map(({ id: _, ...e }) => ({ ...e, clientTs: 0 })));
ok("the same every time", plain(demoMatch("Home 1XI")) === plain(m));

const names = [...HOME_XI, ...VISITORS_XI];
ok("twenty-two players, no two alike", new Set(names).size === 22);
const root = new URL("../../../", import.meta.url);
for (const f of ["db/98_seed_pilot.sql", "tools/demo-cast.mjs"]) {
  const src = readFileSync(new URL(f, root), "utf8");
  const known = names.filter((n) => new RegExp(`\\b${n.split(" ")[1]}\\b`, "i").test(src));
  ok(`none of them is in ${f}`, known.length === 0, known);
}

for (const good of ["Westville 1XI", "St. Mary's 2nd XI", "Hoërskool Noord-Oos", "A".repeat(30)]) ok(`"${good}" may be the home side`, homeName(good) === good);
for (const bad of ["", "   ", "A".repeat(31), "<b>", "a/b", "1XI;", "...", "x\ny", "\u{1F3CF}", "Visitors 1XI", null]) ok(`${JSON.stringify(bad)} may not`, homeName(bad) === null);
const store = () => { const s = new Map(); return { getItem: (k) => s.get(k) ?? null, setItem: (k, v) => s.set(k, v) }; };
const s = store();
ok("no name: the default", homeFor("", s) === DEFAULT_HOME);
ok("a name in the address", homeFor("?home=Westville%201XI", s) === "Westville 1XI");
ok("...is kept", homeFor("", s) === "Westville 1XI");
ok("...and a bad one leaves it", homeFor("?home=%3Cb%3E", s) === "Westville 1XI");
ok("a phone that keeps nothing still shows the address's", homeFor("?home=A%20B", { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } }) === "A B");

const ids = (o) => padMenuGroups({ inn, suspensions: 1, ...o }).flatMap((g) => g.items.map((i) => i.id));
ok("the demo's menu keeps nothing on the phone and files nothing", !ids({ demo: true }).some((i) => i === "pad-display" || i === "pad-suspend-report"));
ok("...and every other pad's has both", ["pad-display", "pad-suspend-report"].every((i) => ids({}).includes(i)));

console.log(`\n${"─".repeat(52)}\nDEMO MATCH: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

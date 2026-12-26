/**
 * Who is over his side's age group, as the Season list and the Squad form say
 * it (lib/seasonMoves.js; AGE_GROUPS_AND_TEAMS §7).
 *
 *   node apps/web/test/season-moves.test.mjs
 */
import { asOverAge, overBySide, tooOldFor } from "../src/lib/seasonMoves.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const NEXT = { season: 2027, ahead: true }, NOW = { season: 2027, ahead: false };
ok("too old for the U14A, and why", tooOldFor("2012-06-14", "U14A", NOW) === "too old: 14 on 1 January, so U15 this year", tooOldFor("2012-06-14", "U14A", NOW));
ok("...in December, of next year", tooOldFor("2012-06-14", "U14A", NEXT) === "too old: 14 on 1 January, so U15 next year");
ok("his own side, an open side, no date: nothing", [tooOldFor("2012-06-14", "U15A", NOW), tooOldFor("2008-06-14", "1XI", NOW), tooOldFor(null, "U14A", NOW)].every((x) => x === null));
const R = (/** @type {string} */ id, /** @type {any} */ o = {}) => asOverAge({ player_id: id, school_id: "s", full_name: `Boy ${id}`, current_team: "U14A", current_band: 14, next_band: 15, season: 2027, ahead: true, trial_for: ["U15A"], ...o });
const s = overBySide([R("b"), R("a"), R("c", { current_team: "U16A", next_band: 17, trial_for: ["1XI", "2XI", "3XI"] })]);
ok("by side, senior first, and how many", s.map((x) => x.said).join("|") === "1 boy in the U16A is U17 next year (2027)|2 boys in the U14A are U15 next year (2027)", s.map((x) => x.said));
ok("boys of two groups in one side: no one group is said for them all", overBySide([R("a"), R("b", { next_band: 16 })])[0].said === "2 boys in the U14A are over it next year (2027)");
ok("by name inside a side", s[1].boys.map((x) => x.name).join() === "Boy a,Boy b");
ok("nobody: no side", overBySide([]).length === 0);
console.log(`\nSEASON MOVES SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

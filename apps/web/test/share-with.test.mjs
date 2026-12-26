/**
 * Whom a concern may be shared with (lib/shareWith.js): no pupil, what each person is, staff before the child's own
 * verified parents, nothing that depends on who raised it, and the sentence read before Share.
 *
 *   node apps/web/test/share-with.test.mjs
 */
import { readFileSync } from "node:fs";
import { shareList, shareWords } from "../src/lib/shareWith.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };

const HIL = "hil";
const u = (/** @type {string} */ id, /** @type {string} */ role, o = {}) => ({ id, name: `N ${id}`, role, school: HIL, status: "active", player: null, teams: [], ...o });
const users = [u("zcoach", "coach", { teams: ["U15A"] }), u("acoach", "coach", { teams: ["1XI", "U14A"] }), u("head", "principal", { teams: ["1XI"] }), u("doc", "medical"), u("me", "dso"), u("dso2", "dso"),
  u("boy", "player"), u("linked", "coach", { player: "p1" }), u("self", "selfaccess"), u("scorer", "scorer"), u("fan", "spectator"),
  u("mum", "guardian"), u("dad", "parent"), u("ops", "platformadmin"), u("key", "superadmin"), u("odd", "nothing-we-know"),
  u("gone", "coach", { status: "inactive" }), u("away", "coach", { school: "kes" })];
const guardians = [{ name: "N mum", personId: "mum", linkId: "l1", relationship: "parent" }, { name: "N aunt", personId: "aunt", linkId: "l2", relationship: "guardian" }, { name: "N boy", personId: "boy", linkId: "l3", relationship: "sibling" }, { name: "N nolink", personId: "x", linkId: null }];
const says = (/** @type {any[]} */ list) => list.map((p) => `${p.name} · ${p.is}`).join(" | ");

const a = shareList({ users, school: HIL, me: "me" });
ok("staff by role and then by name, each with what he is and a coach with his sides",
   says(a.staff) === "N head · Principal | N acoach · Coach, 1st XI, U14A | N zcoach · Coach, U15A | N doc · Medical Staff | N dso2 · Safeguarding Officer", says(a.staff));
ok("no pupil: not by role, not by the player his account is linked to, not by a role a pupil may hold", !/boy|linked|self|scorer|fan/.test(says(a.staff)));
ok("no parent among the staff, and none at all until the child's family is shown", !/mum|dad/.test(says(a.staff)) && a.parents.length === 0);
const b = shareList({ users, school: HIL, me: "me", guardians });
ok("then the child's own verified parents, each with his link; another boy's parent is never one, nor a brother who is a pupil", says(b.parents) === "N aunt · Guardian | N mum · Parent" && b.parents[1].linkId === "l1" && b.parents[1].personId === "mum", b.parents);
const c = shareList({ users, school: HIL, me: "me", named: "zcoach", guardians });
ok("the adult the concern names is left out, on either list", !/zcoach/.test(says(c.staff)) && shareList({ users, school: HIL, named: "mum", guardians }).parents.length === 1);
ok("nothing about the reporter reaches the list: it takes none, and the form passes none",
   JSON.stringify(shareList(/** @type {any} */ ({ users, school: HIL, me: "me", guardians, reporter: { id: "head" } }))) === JSON.stringify(b)
   && !/reporter/i.test(readFileSync(new URL("../src/views/SafeguardingView.jsx", import.meta.url), "utf8").match(/\nfunction Shares[\s\S]*?\n}\n/)?.[0] ?? "reporter"));

const head = a.staff[0];
ok("the sentence before Share says whom, what and until when",
   shareWords({ who: head, what: ["summary"], until: "2026-10-10" }) === "N head (Principal) is told now that you have shared something, and can read what kind of concern it is and when it happened, until the end of Saturday 10 October.", shareWords({ who: head, what: ["summary"], until: "2026-10-10" }));
ok("...all of it, in the form's order", /can read what kind of concern it is and when it happened, the child's name and what has been done, until/.test(shareWords({ who: head, what: ["actions", "child", "summary"], until: "2026-10-10" }) ?? ""));
ok("...and says nothing until all three are chosen", [{ who: null, what: ["summary"], until: "2026-10-10" }, { who: head, what: [], until: "2026-10-10" }, { who: head, what: ["summary"], until: "" }].every((o) => shareWords(o) === null));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/** Two boys of one name (db/223): what the screens and the pad do with the server's mark. */
import { nameApart } from "../src/lib/nameApart.js";
import { potmShortName } from "../src/lib/potm.js";
import { bareName } from "../src/lib/bareName.js";
import { sameNameSaid } from "../src/lib/sameName.js";
import { calledIt, nextCalledIt } from "../src/scorer/calledIt.js";
import { monogramOf } from "../src/lib/playerPage.js";
import { boyNamed } from "../src/lib/pickSide.js";
import { sidesFor } from "../src/scorer/side.js";
import { fielderRefs } from "../src/scorer/wicketAsks.js";
import { matchRoster } from "../../../services/api/ai/scorebook-reader.mjs";
import { forGround } from "../src/display/groundNames.js";

let bad = 0;
const ok = (/** @type {string} */ what, /** @type {unknown} */ yes) => { console.log(`${yes ? "  ok  " : " FAIL "} ${what}`); if (!yes) bad += 1; };

const A = { id: "a", full_name: "Themba Nkosi", team_code: "1XI", squad_no: 7, name_mark: "1XI, no. 7" };
const B = { id: "b", full_name: "Themba Nkosi", team_code: "1XI", squad_no: 9, name_mark: "1XI, no. 9" };
const [an, bn] = [nameApart(A), nameApart(B)];
ok("each carries his own mark", an !== bn && /^Themba Nkosi\s\(1XI,\sno\.\s7\)$/.test(an));
ok("a boy nobody shares a name with reads as he did", nameApart({ full_name: "K Pillay" }) === "K Pillay" && bareName("K Pillay") === "K Pillay");
ok("the name alone comes back", bareName(an) === "Themba Nkosi");
ok("his initials are his, not the mark's", monogramOf({ name: an }).text === "TN");

const sides = sidesFor({ players: [A, B], squad: [], teamCode: "1XI" });
const squad = sides.home.squad ?? [];
ok("the pad has both, by two names and two ids", new Set(squad.map((p) => p.name)).size === 2 && new Set(squad.map((p) => p.id)).size === 2);
ok("a catch goes to the one picked", fielderRefs([bn], squad)[0] === "b" && fielderRefs([an], squad)[0] === "a");
ok("the name alone, typed, is neither boy", fielderRefs(["Themba Nkosi"], squad)[0] === "Themba Nkosi");

const roster = [{ id: "a", name: A.full_name }, { id: "b", name: B.full_name }];
ok("the scorebook asks which of two", matchRoster("Nkosi T", roster) === null && matchRoster("Nkosi T", roster.slice(0, 1)) === "a");

const boys = [{ id: "a", name: an }, { id: "b", name: bn }, { id: "c", name: "K Pillay" }];
ok("pick the side: a refusal naming the shared name points at neither", boyNamed("Themba Nkosi is 16 and cannot play U15A", boys) === null);
ok("...and still finds a boy of his own name", boyNamed("K Pillay is 16", boys) === "c" && boyNamed("Themba Nkosi is 16", boys.slice(1)) === "b");

const log = [{ kind: "innings_start", squad: [], bowlingSquad: roster }, { kind: "ball", dismissal: "caught", fielder: "Themba Nkosi" }];
ok("the ground's board does not guess which of two took a catch",
   !JSON.stringify(forGround(log, new Map([["a", "T Nkosi"], ["b", "T Nkosi"]])).events[1]).match(/"(a|b)"/));

const asked = sameNameSaid({ code: "same_name", data: { others: [{ teamCode: "U15A", squadNo: 4, bornYear: 2011 }, { teamCode: null, squadNo: null, bornYear: null, left: true }] } }, "Themba Nkosi");
ok("the office is asked, and shown who", asked?.ask === true && asked.others[0] === "In U15A, no. 4, born in 2011" && asked.others[1] === "Has left the school");
ok("the same boy is a refusal, not a question", sameNameSaid({ code: "same_boy" }, "T")?.ask === false && sameNameSaid({ code: "not_permitted" }, "T") === null);

const typedAt = [{ id: "A Alike", name: "A Alike" }, { id: "u1", name: "B Alike\u00a0(1XI)" }];
ok("a name typed on the pad finds whoever has it, marked or not", calledIt("a alike ", typedAt).length === 1 && calledIt("B Alike", typedAt)[0]?.id === "u1" && calledIt("C Alike", typedAt).length === 0);
const next = nextCalledIt("A Alike", typedAt);
ok("a different boy of the name is another id, and a third another again", next === "A Alike\u00a0(2)" && nextCalledIt("A Alike", [...typedAt, { id: next, name: next }]) === "A Alike\u00a0(3)");

ok("Player of the Match is told by the short name and the mark", potmShortName("Themba Nkosi\u00a0(no.\u00a091,\u00a01XI)") === "T Nkosi\u00a0(no.\u00a091,\u00a01XI)" && potmShortName("Themba P  Nkosi") === "T Nkosi");

if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log("name-apart: all passed");

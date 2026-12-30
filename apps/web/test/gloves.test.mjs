/**
 * Who has the gloves when the keeper bowls (apps/web/src/scorer/gloves.js;
 * Kameel, 30 Dec 2026): when the pad asks, once, and whom it offers first.
 *
 *   node apps/web/test/gloves.test.mjs
 */
import { ball, batters, bowler, deriveInnings, inningsStart, keeper, voidEvent } from "@scrbrd/scoring";
import { glovesAsk, glovesOpen, keeperRows, spellOver } from "../src/scorer/gloves.js";
import { undoTogether } from "../src/scorer/umpiresOver.js";
import { keepersOf } from "../src/scorer/side.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : JSON.stringify(d)); } };

const FIELD = [["k", "Kudu"], ["l", "Lynx"], ["m", "Mole"], ["w", "Whale"], ["x", "Xerus"]].map(([id, name]) => ({ id, name }));
const start = [inningsStart({ battingTeam: "Bat", bowlingTeam: "Field", squad: [], bowlingSquad: FIELD, overs: 20 }), batters({ striker: "a", nonStriker: "b" })];
const over = (who, n = 6) => [bowler({ bowler: who }), ...Array.from({ length: n }, () => ball({ type: "run", value: 0 }))];
const inn = (...evs) => deriveInnings([...start, ...evs.flat()].map((e, i) => ({ ...e, id: e.id ?? `g${i}`, clientTs: 1e12 + i * 1000 })));
const k = keeper({ keeper: "k" }), l = keeper({ keeper: "l" });

// The keeper picked to bowl.
const first = inn(k, over("w"));
ok("the keeper picked to bowl: who's keeping now?", glovesAsk(first, "k")?.kind === "who" && glovesAsk(first, "k")?.gave.name === "Kudu", glovesAsk(first, "k"));
ok("anybody else picked: nothing is asked", glovesAsk(first, "x") === null && glovesAsk(inn(over("w")), "x") === null);
ok("...to open the bowling too", glovesAsk(inn(k), "k")?.kind === "who");
ok("...and to finish another's over", glovesAsk(inn(k, over("w", 3)), "k", { midOver: true })?.kind === "who");

// Not sure yet: asked with each new bowler, never in an over, until somebody is named.
const unsure = inn(k, over("w"), over("k"));
ok("not sure yet: asked again at the over's end", glovesOpen(unsure)?.id === "k" && glovesAsk(unsure, "w")?.kind === "who");
ok("...and at the next, and with another bowler", glovesAsk(inn(k, over("w"), over("k"), over("w")), "k")?.kind === "who" && glovesAsk(inn(k, over("w"), over("k"), over("w")), "x")?.kind === "who");
ok("...not when a bowler is hurt in the over", glovesAsk(inn(k, over("w"), over("k", 3)), "x", { midOver: true }) === null);
ok("...and no more once somebody is named", glovesAsk(inn(k, over("w"), over("k"), l), "w") === null && glovesOpen(inn(k, over("w"), over("k"), l)) === null);

// Back behind the stumps, once for a spell.
const one = inn(k, over("w"), over("k"), l, over("w"));       // the fourth over is at his end
const back = glovesAsk(one, "x");
ok("his end is another's: is he back behind the stumps?", back?.kind === "back" && back.gave.name === "Kudu" && back.keeper.name === "Lynx", back);
ok("...not while he bowls on", glovesAsk(one, "k") === null);
ok("...nor at the over between", glovesAsk(inn(k, over("w"), over("k"), l), "w") === null);
ok("...nor twice for the spell", glovesAsk(one, "x", { answered: new Set([back?.spell]) }) === null);
ok("...nor at any later over", glovesAsk(inn(k, over("w"), over("k"), l, over("w"), over("x"), over("w")), "x") === null);
const three = inn(k, over("w"), over("k"), l, over("w"), over("k"), over("w"), over("k"), over("w"));
ok("a spell of three overs is one spell", spellOver(three, "x")?.spell === "k@1", spellOver(three, "x"));
ok("another spell, when he had not the gloves to give up: not asked", glovesAsk(inn(k, over("w"), over("k"), l, over("w"), over("x"), over("w"), over("k"), over("w")), "x") === null);
const both = glovesAsk(one, "l");
ok("the one who took over is picked to bowl as the spell ends: who's keeping now?, the first keeper at the top",
   both?.kind === "who" && both.gave.name === "Lynx" && keeperRows({ inn: one, squad: FIELD, bowler: "l" })[0].id === "k");

// Whom it offers.
const rows = keeperRows({ inn: first, squad: FIELD, bowler: "k", sheet: ["m"] });
ok("the bowler is not offered; a keeper on the sheet is first", rows.map((r) => r.id).join("") === "mlwx" && rows[0].note === "Keeps wicket" && rows[1].note === null, rows);
const later = keeperRows({ inn: inn(k, over("w"), l, over("x")), squad: FIELD, bowler: "l", sheet: ["m"] });
ok("whoever kept earlier in the innings comes before him", later.map((r) => r.id).join("") === "kmwx" && later[0].note === "Kept earlier", later);
ok("a keeper still in his spell with the ball comes after those who keep", keeperRows({ inn: unsure, squad: FIELD, bowler: "w", sheet: ["m"] }).map((r) => r.id).join("") === "mklx");
ok("a side nobody has listed: the names the innings knows", keeperRows({ inn: inn(keeper({ keeper: "T Typed" }), over("U Typed")), squad: [], bowler: "T Typed" }).map((r) => r.id).join() === "U Typed");
ok("the day's keeper before a boy whose record says he keeps; a withdrawn one is not down", keepersOf(
  [{ side: "home", player_id: "d", keeper: true }, { side: "home", player_id: "gone", keeper: true, withdrawn: true }, { side: "away", player_id: "far", keeper: true }],
  [{ id: "r", playing_role: "keeper" }, { id: "n", playing_role: "bowler" }], "home").join() === "d,r");

// One tap, one Undo: the bowler and the gloves together.
const at = (t, ...evs) => evs.map((e, i) => ({ ...e, id: `u${t}${i}`, clientTs: t }));
const log = [...at(1000, start[0]), ...at(2000, k), ...at(3000, bowler({ bowler: "k" }), l)];
ok("undo takes the bowler and who took the gloves together, and names the bowler", undoTogether(log).count === 2 && undoTogether(log).shown?.kind === "bowler");
ok("...a keeper named on his own is undone on his own", undoTogether([...log, ...at(9000, keeper({ keeper: "m" }))]).count === 1);
ok("...and the wicket taken back leaves who has the gloves", undoTogether([...log, ...at(9000, keeper({ keeper: "m" }), ball({ type: "W", value: 0, dismissal: "stumped" }))]).count === 1);
const undone = deriveInnings([...log, voidEvent({ target: "u30001" }), voidEvent({ target: "u30000" })]);
ok("...and he has the gloves again", undone.keeper === "k" && glovesOpen(undone) === null, undone.keeper);

console.log(`\nGLOVES: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

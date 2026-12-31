#!/usr/bin/env node
/** How he bats and bowls, said by him (lib/ownHand.js; db/261): what is asked, and the words of who said it. node apps/web/test/own-hand.test.mjs */
import { KEYS, answersOf, keyWords, lastSetWords, notSaid, questionWords, saidWords, setByWords, withHand } from "../src/lib/ownHand.js";
import { toldOfHand } from "../src/lib/held.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const H = (x) => ({ bat: null, arm: null, bowl: null, batBy: null, batOn: null, bowlBy: null, bowlOn: null, may: true, whyNot: null, ...x });

ok("a new boy is asked how he bats, then what he bowls", notSaid(H({})).join() === "bat,bowl");
ok("one who bowls is asked which arm", notSaid(H({ bat: "R", bowl: "S" })).join() === "arm");
ok("one who doesn't is asked nothing more", notSaid(H({ bat: "R", bowl: "none" })).length === 0);
ok("all said, nothing asked", notSaid(H({ bat: "L", bowl: "F", arm: "R" })).length === 0);
ok("an arm the roster has and no style: what he bowls", notSaid(H({ bat: "L", arm: "R" })).join() === "bowl");
ok("not read yet, nothing asked", notSaid(null).length === 0);
ok("the arm is there to change only of one who bowls", answersOf(H({ bowl: "M" })).join() === "bat,bowl,arm" && answersOf(H({ bowl: "none" })).join() === "bat,bowl");

ok("the questions, to him and about him", questionWords("bat", null) === "How do you bat?" && questionWords("bowl", null) === "What do you bowl?" && questionWords("arm", "Sam") === "Which arm does Sam bowl with?");
ok("the keys as he was promised them", KEYS.bat.map((k) => k.words).join() === "Right-hand,Left-hand" && KEYS.bowl.map((k) => k.words).join() === "Fast,Medium,Spin,I don't bowl");
ok("a parent says it of him", keyWords(KEYS.bowl[3], false) === "He doesn't bowl" && saidWords(H({ bowl: "none" }), "bowl", true) === "I don't bowl" && saidWords(H({}), "bat", true) === null);

const on = "2026-12-31";
ok("set by you", setByWords("you", on, { self: true }) === "Set by you, 31 Dec");
ok("his coach, to him and to his mother", setByWords("coach", on, { self: true }) === "Set by your coach, 31 Dec" && setByWords("coach", on, { family: true }) === "Set by his coach, 31 Dec");
ok("the school, him, and each of his parents", setByWords("school", on) === "Set by the school, 31 Dec" && setByWords("him", on) === "Set by him, 31 Dec" && setByWords("parent", on, { self: true }) === "Set by your parent, 31 Dec" && setByWords("parent", on, { family: true }) === "Set by another parent, 31 Dec");
ok("nobody known is not said", setByWords(null, null) === null && setByWords("somebody", on) === null);
ok("beside his facts: only what somebody else set, the last of them", lastSetWords(H({ batBy: "coach", batOn: "2026-12-30", bowlBy: "school", bowlOn: on }), { self: true }) === "Set by the school, 31 Dec"
  && lastSetWords(H({ batBy: "you", batOn: on, bowlBy: "coach", bowlOn: "2026-12-30" }), { self: true }) === "Set by your coach, 30 Dec" && lastSetWords(H({ batBy: "you", batOn: on }), { self: true }) === null && lastSetWords(null, {}) === null);

const boy = { id: "x", name: "Sam", batHand: "R", bowlArm: "R", bowlStyle: "F" };
ok("his page says what he has just said", JSON.stringify(withHand(boy, H({ bat: "L", bowl: "none" }))) === JSON.stringify({ ...boy, batHand: "L", bowlArm: null, bowlStyle: null, noBowl: true }) && withHand(boy, null) === boy);

const p = { id: "x", school: "h", team: "1XI" };
ok("his side's coach and the office are told who set it", toldOfHand(p, [{ role: "coach", school: "h", team: "1XI" }]) && toldOfHand(p, [{ role: "schooladmin", school: "h" }]));
ok("another side's coach, a parent, a player and a scorer are not asked for", !toldOfHand(p, [{ role: "coach", school: "h", team: "U15A" }, { role: "guardian", school: "h", subjects: ["x"] }, { role: "player", school: "h", team: "1XI" }, { role: "scorer", school: "h" }]));

console.log(`OWN HAND (WEB): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

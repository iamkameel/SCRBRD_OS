/**
 * Two records of one boy: the office's words (lib/recordJoin.js), and the file that
 * makes the join (db/236) shutting each function as it is made.
 *
 *   node apps/web/test/record-join.test.mjs
 */
import { readFileSync } from "node:fs";
import { joinSaid, notPutBack, secondWords, UNDO_WORDS, waitsForMe } from "../src/lib/recordJoin.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const sql = readFileSync(new URL("../../../db/236_two_records_one_boy.sql", import.meta.url), "utf8");

// Every reason the database may give has a sentence of its own.
const reasons = new Set([...sql.matchAll(/SELECT (?:false, )?'([a-z_]+)'::text/g)].map((m) => m[1]));
const none = [...reasons].filter((r) => r !== "no_answer" && joinSaid({ code: r }) === "That was not saved. Try again.");
ok("every refusal has its words", reasons.size > 20 && !none.length, [reasons.size, none]);
ok("a number not locked yet, plainly, and who does it", /^SCRBRD has to lock this boy's number first\. .*owner/.test(joinSaid({ code: "number_not_locked" })));
ok("the third wrong number", /third wrong number.*ended/.test(joinSaid({ code: "three_wrong" })));

ok("the principal, refused: when he may, and that it isn't so now", /only while one person holds the office's job.*what that person asked.*the office does this one/.test(joinSaid({ code: "office_decides" })));
ok("who the second person is: the office, the principal, or nobody and who can add one", /second person of the office/.test(secondWords("office")) && /the principal is the second person/.test(secondWords("principal"))
  && /always takes two.*SCRBRD's owner/.test(secondWords("nobody")) && secondWords(undefined) === secondWords("office"));
const W = (/** @type {any} */ o) => waitsForMe({ mayDecide: true, state: "asked", askedByMe: false, undo: null, ...o });
ok("what waits for the reader: another's request, or another's undo, and nothing else", W({}) && !W({ askedByMe: true }) && !W({ mayDecide: false }) && !W({ state: "joined" }) && W({ state: "joined", undo: { mine: false } }) && W({ state: "suspended", undo: { mine: false } }) && !W({ state: "joined", undo: { mine: true } }) && !W({ state: "undone", undo: { mine: false } }));

const left = notPutBack({ kept: { fullName: "Walker Dhlamini" }, joined: { fullName: "W Dlamini" } }).join(" ");
ok("what an undo leaves: the sheets, the name, the matches since, the notice and the document",
  /W Dlamini stays off the coming team sheets/.test(left) && /off match pages on both records until a parent says yes for each/.test(left)
  && /since the join stay on Walker Dhlamini's record/.test(left) && /bowling-limit notice/.test(left) && /document seen/.test(left), left);
ok("and it never says that everything reads as it did", !/as they did before/.test(UNDO_WORDS + left));

// Pasted statement by statement, nothing new is anybody's between being made and the end.
const made = [...sql.matchAll(/^CREATE OR REPLACE FUNCTION ([a-z_]+)\([\s\S]*?\$\$ LANGUAGE [^\n]*;\n([^\n]*)/gm)].map((m) => [m[1], m[2]]);
const open = made.filter(([n, next]) => !["hurt_off_now", "public_name_facts"].includes(n) && !next.startsWith(`REVOKE ALL ON FUNCTION ${n}(`)).map(([n]) => n);
ok("each new function is shut straight after it is made", made.length > 25 && !open.length, [made.length, open]);
const read = [...sql.matchAll(/^CREATE OR REPLACE VIEW ([a-z_]+) [\s\S]*?;\n([^\n]*)/gm)];
ok("and each view", read.length === 8 && read.every((m) => m[2].startsWith(`REVOKE ALL ON ${m[1]} FROM PUBLIC`)), read.map((m) => m[1]));

console.log(`\nrecord join: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

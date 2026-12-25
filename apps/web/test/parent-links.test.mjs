/**
 * Parent links and the office (db/216): the words, what "I have read these"
 * signs, and the principal's Friday row.
 * Falsified by: signing his own link; a row on a Thursday, or for the office;
 * a reason in a note's words.
 */
import { dayPlus, elsewhereWords, linkNoteWords, linkReadWords, linkRowWords, toSign, waitingWords, whichBoy } from "../src/lib/parentLinks.js";
import { officeRows } from "../src/lib/queue.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {unknown} */ cond) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`); } };

const rows = [
  { what: "made", id: "a", door: "list", by: "Ann Office", at: "2026-12-21T08:00:00Z", yours: false, readBy: null },
  { what: "made", id: "b", door: "coach", by: "Cal Coach", at: "2026-12-21T08:00:00Z", yours: true, readBy: null },
  { what: "ended", id: "c", by: null, at: "2026-12-22T08:00:00Z", yours: false, readBy: null },
  { what: "ended", id: "d", by: "Ann Office", at: "2026-12-22T08:00:00Z", yours: false, readBy: "Pat Head", readAt: "2026-12-23T08:00:00Z" },
];
const s = toSign(rows);
ok("he signs what is unread and not his own", s.count === 2 && s.made.join() === "a" && s.ended.join() === "c");
ok("with nothing left there is nothing to sign", toSign([rows[1], rows[3]]).count === 0);
ok("the door and the person are said", /^Linked .*from the family list, Ann Office$/.test(linkRowWords(rows[0])) && /by the system/.test(linkRowWords(rows[2])));
ok("who read it, or who will", /^Read by Pat Head/.test(linkReadWords(rows[3])) && /somebody else reads it/.test(linkReadWords(rows[1])));
const kin = { what: "ended", id: "e", by: null, at: "2026-12-22T08:00:00Z", yours: false, family: true, readBy: null };
ok("a link to his own child is not his to sign, and says when and no more", toSign([kin]).count === 0 && linkRowWords(kin) === "Ended 22 Dec 2026" && /family of this boy/.test(linkReadWords(kin)));
ok("how many wait, and how many are shown", waitingWords(0, 0) === "Nothing to read." && waitingWords(1, 1) === "One link to read." && waitingWords(8, 8) === "8 links to read, oldest first."
  && /^140 links to read\. These are the oldest 25;/.test(waitingWords(140, 25)));
ok("what waits for somebody else", elsewhereWords(0) === null && /^One more waits /.test(elsewhereWords(1) ?? "") && /^3 more wait /.test(elsewhereWords(3) ?? ""));
ok("a boy with nothing to say of him says nothing", linkNoteWords(undefined, undefined) === null && linkNoteWords(false, null) === null);
ok("the mark and the day, and never why", linkNoteWords(true, "2026-09-03") === "Linked by the office only. A parent's link to him ended on 3 Sep 2026.");
ok("which of two boys of a name", whichBoy("Sam Dube", "U13A", 2013) === "Sam Dube, U13A, born 2013" && whichBoy("Sam Dube", "U13A", null) === "Sam Dube, U13A" && whichBoy("Sam Dube", null, null) === "Sam Dube");
ok("a week back", dayPlus("2027-01-03", -7) === "2026-12-27");

const may = { requests: false, claims: false, register: false, pupils: true };
const row = (/** @type {any} */ parentLinks) => officeRows({ school: "s", may, parentLinks, now: Date.parse("2026-12-25T08:00:00Z") });
const friday = { friday: true, unread: true, principal: true, may_sign: true };
ok("the principal is asked on a Friday", row(friday).rows.length === 1 && row(friday).rows[0].action?.kind === "parentlinks" && !/\d/.test(row(friday).rows[0].fact));
for (const k of Object.keys(friday)) ok(`...and not without ${k}`, row({ ...friday, [k]: false }).rows.length === 0);
ok("a read that failed says so", row(null).unread.length === 1 && row(null).rows.length === 0);

console.log(`parent links: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

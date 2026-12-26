// lib/checkBook.js (SECOND_SCORER, db/183; Kameel, 2 Dec 2026, 23:25): the
// words the two pads say about the books, and when a difference waived for the
// umpires comes up again.
//   node apps/web/test/check-book.test.mjs
import { adoptedIds, checkFromOf, checkLine, differences, flaggedWords, joinsLate, triggerBetween, otherDrinks, MOMENT_WORDS } from "../src/lib/checkBook.js";
import { padLogFrom } from "@scrbrd/sync";

let pass = 0, fail = 0;
/** @param {string} n @param {boolean} c @param {any} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, typeof d === "string" ? d : JSON.stringify(d)); } };

const agree = { innings: 0, over: 0, label: "Over 1", state: "agree" };
const differ = (over) => ({ innings: 0, over, label: `Over ${over + 1}`, state: "differ", rows: [{ ball: `${over}.3`, words: `${over}.3 · this book: 4 runs · the other book: 6 runs` }] });

ok("no check book: the pen says so", checkLine({ books: 1, open: false, overs: [] }, { party: "pen" })?.words === "One scorer · no check book");
ok("no answer yet: the pen says nothing", checkLine(null, { party: "pen" }) === null);
ok("an over that agrees", checkLine({ books: 2, open: true, overs: [agree] }, { party: "check" })?.words === "Over 1 · books agree");
const r2 = { books: 2, open: true, overs: [agree, differ(1)], flags: [] };
ok("an over that differs asks them to confer", checkLine(r2, { party: "pen" })?.words === "Over 2 · books differ · Confer"
   && checkLine(r2, { party: "pen" })?.tone === "differ");
ok("...and is open", differences(r2)[0]?.status === "open");
const r3 = { ...r2, flags: [{ innings: 0, over: 1, outcome: "waived", trigger: "over_end" }] };
ok("waived: for the umpires", checkLine(r3, { party: "pen" })?.words === "Over 2 · books differ · for the umpires");
ok("...and flagged on both pads", flaggedWords(r3) === "1 difference for the umpires · over 2");
const r4 = { ...r2, overs: [agree, differ(1), differ(4)], flags: [{ innings: 0, over: 1, outcome: "waived" }, { innings: 0, over: 4, outcome: "waived" }] };
ok("two waived: counted, each over named", flaggedWords(r4) === "2 differences for the umpires · overs 2, 5");
const r5 = { ...r2, flags: [{ innings: 0, over: 1, outcome: "settled", trigger: "over_end" }] };
ok("settled, not yet corrected: waiting for the correction", checkLine(r5, { party: "check" })?.words === "Over 2 · settled · waiting for the correction");
// F6 (db/183): one scorer's settled leaves the over for the umpires until the other says it too.
const r6 = { ...r2, flags: [{ innings: 0, over: 1, outcome: "waived", trigger: "over_end", pen: "settled", check: null }] };
ok("one scorer's settled alone: still for the umpires", differences(r6)[0]?.status === "waived" && flaggedWords(r6) === "1 difference for the umpires · over 2");
ok("...and the other scorer is asked to confer", checkLine(r6, { party: "check" })?.words === "Over 2 · settled on the other book · Confer"
   && checkLine(r6, { party: "check" })?.tone === "differ");
ok("...while the one who said it reads it is for the umpires", checkLine(r6, { party: "pen" })?.words === "Over 2 · books differ · for the umpires");
const r7 = { ...r2, flags: [{ innings: 0, over: 1, outcome: "settled", trigger: "over_end", pen: "settled", check: "settled" }] };
ok("both said settled: settled", differences(r7)[0]?.status === "settled" && flaggedWords(r7) === null);
ok("the check pad on another person's book says whose sign-in sends it", /someone else began it on this phone, and it goes when they sign in · 2 on this phone/.test(checkLine(r2, { party: "check", stopped: "not_yours", pending: 2 })?.words ?? ""));
ok("the check pad stopped when its book is full", /the check book is full/.test(checkLine(r2, { party: "check", stopped: "check_book_full" })?.words ?? ""));
ok("a waived over now agreeing is not flagged", flaggedWords({ overs: [agree], flags: [{ innings: 0, over: 0, outcome: "waived" }] }) === null);
ok("the other book more than an over behind", checkLine({ books: 2, open: true, overs: [], waiting: true, current: { mineDone: 4, otherDone: 2 } }, { party: "pen" })?.words === "Over 4 · waiting for the other book");
ok("the check pad offline with balls to send", checkLine(r2, { party: "check", pending: 7, offline: true })?.words === "Check book saved on this phone · 7 to send");
ok("the check pad stopped says why", /^Check book stopped: the check book has closed/.test(checkLine(r2, { party: "check", stopped: "check_book_closed" })?.words ?? ""));

const before = [{ id: "a", kind: "ball", type: "run", value: 1 }];
ok("a wicket brings them up", triggerBetween(before, [...before, { id: "b", kind: "ball", type: "W", dismissal: "bowled" }]) === "dismissal");
ok("play stopped brings them up", triggerBetween(before, [...before, { id: "c", kind: "play_stopped" }]) === "stoppage");
ok("a run does not", triggerBetween(before, [...before, { id: "d", kind: "ball", type: "run", value: 4 }]) === null);
ok("nothing new, nothing", triggerBetween(before, before) === null);
// Drinks (11 Dec 2026): the pad's own Drinks writes a `drinks` event; the
// other pad's is read as a count from the overs route.
ok("drinks on this pad brings them up", triggerBetween(before, [...before, { id: "e", kind: "drinks" }]) === "drinks");
ok("...and its flag says Drinks", MOMENT_WORDS.drinks === "Drinks" && MOMENT_WORDS.dismissal === "Wicket" && MOMENT_WORDS.stoppage === "Play stopped");
ok("the first answer only sets the mark: opening a pad mid-match raises nothing",
   JSON.stringify(otherDrinks(null, { drinks: { pen: 1, check: 1 } }, "pen")) === JSON.stringify({ now: 1, fresh: false }));
ok("the other book's count grows: a new break, on the pen's pad", otherDrinks(0, { drinks: { pen: 0, check: 1 } }, "pen").fresh === true);
ok("...and on the check pad, from the pen's book", otherDrinks(0, { drinks: { pen: 1, check: 0 } }, "check").fresh === true);
ok("this pad's own count growing is not the other's", otherDrinks(0, { drinks: { pen: 1, check: 0 } }, "pen").fresh === false);
ok("an undone drinks (the count falls) is no break, and lowers the mark", JSON.stringify(otherDrinks(2, { drinks: { pen: 1, check: 1 } }, "check")) === JSON.stringify({ now: 1, fresh: false }));
ok("an answer with no count keeps the mark", JSON.stringify(otherDrinks(3, { overs: [] }, "pen")) === JSON.stringify({ now: 3, fresh: false }));

// SCORER_MISSING D3, the review of 11 Dec (High): a late check pad reloaded.
// He took the log through over 2 (15 events, seq 1-15) and scored over 3 (6
// balls). Saved and reloaded, the outbox is offered his six alone: the log's
// fifteen are the server's, never sent again as check rows (base + held would
// count them twice and read over 3 "differ").
{
  const srv = Array.from({ length: 15 }, (_, i) => ({ id: `log-${i + 1}`, seq: i + 1, innings: 0, kind: "ball" }));
  const log = padLogFrom(srv);
  const checkFrom = checkFromOf(log, 15);
  const his = Array.from({ length: 6 }, (_, i) => ({ id: `his-${i + 1}`, kind: "ball" }));
  const saved = JSON.parse(JSON.stringify({ events: [[...log[0], ...his], []], checkFrom }));   // as stored and read back
  const known = new Set(adoptedIds(saved));
  const offered = saved.events.flat().filter((e) => !known.has(e.id)).map((e) => e.id);
  ok("D3 reload: the saved log keeps where he joined", saved.checkFrom.fromSeq === 15 && saved.checkFrom.has[0] === 15, saved.checkFrom);
  ok("...the log's fifteen are known, never offered", known.size === 15 && [...known].every((k) => k.startsWith("log-")), [...known]);
  ok("...his six alone are offered: the book is counted once (base 15 + held 6 = 21)", offered.length === 6 && offered.every((k) => k.startsWith("his-"))
     && 15 + offered.length === saved.events.flat().length, offered);
  ok("...a book from ball one keeps nothing back", adoptedIds({ events: saved.events }).length === 0 && adoptedIds(null).length === 0);
  ok("...nor a start that is not a whole seq", adoptedIds({ events: saved.events, checkFrom: { fromSeq: "15", has: [15] } }).length === 0);
}
// A keeper from ball one who opens on a fresh phone is not a late joiner.
{
  ok("D3: a keeper whose book the server holds (from ball one) is not late", joinsLate({ party: "check", books: 2, fromSeq: null }) === false);
  ok("...nor a late keeper on another phone (his start is kept, not moved on)", joinsLate({ party: "check", books: 2, fromSeq: 15 }) === false);
  ok("...a keeper with no book yet may be", joinsLate({ party: "check", books: 1 }) === true);
  ok("...and with no answer the log decides, as before", joinsLate(null) === true);
}

console.log(`\n${"─".repeat(52)}\nCHECK BOOK (pad words): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

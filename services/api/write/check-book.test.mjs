// check-book-api.mjs (SECOND_SCORER, db/183): the two books over by over —
// an over answered only once both have completed it, a difference named in
// words that name nobody, a void in either book read as corrected, and the
// batch marker read at the door.
//   node services/api/write/check-book.test.mjs
import { inningsStart, batters, bowler, ball, voidEvent, drinks } from "@scrbrd/scoring";
import { compareOvers, checkBookBatch, drinksCount } from "./check-book-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {boolean} c @param {any} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, typeof d === "string" ? d : JSON.stringify(d)); } };
const A = "p-a", B = "p-b";
let k = 0;
/** @param {any} e @param {string} p */
const id = (e, p) => ({ ...e, innings: 0, id: `${p}${++k}` });
/** A book: the opening, then `runs` balls (each a run value), keys prefixed `p`. @param {string} p @param {number[]} runs */
const book = (p, runs) => [id(inningsStart({ battingTeam: "H", bowlingTeam: "W" }), p), id(batters({ striker: A, nonStriker: B }), p),
  id(bowler({ bowler: "Bw" }), p), ...runs.map((v) => id(ball({ type: "run", value: v }), p))];

{
  const six = [0, 1, 4, 0, 0, 2];
  const pen = book("x", [...six, ...six, 1]), chk = book("y", [...six, ...six, 1]);
  const c = compareOvers({ mine: pen, other: chk });
  ok("two complete overs answered, the third (one ball) not", c.overs.length === 2 && c.overs.every((o) => o.state === "agree"), c.overs);
  ok("labels are Over 1 and Over 2", c.overs.map((o) => o.label).join() === "Over 1,Over 2");
}
{
  const pen = book("x", [0, 1, 4, 0, 0, 2]), chk = book("y", [0, 1, 6, 0, 0, 2]);
  const c = compareOvers({ mine: pen, other: chk });
  ok("a four against a six differs", c.overs[0].state === "differ" && c.overs[0].rows?.length === 1, c.overs);
  ok("...in the comparison's words, naming nobody", c.overs[0].rows?.[0].words === "0.3 · this book: 4 runs · the other book: 6 runs", c.overs[0].rows?.[0]);
  // The check scorer corrects his own book: a void of his 6, and a 4 entered.
  const six = /** @type {any} */ (chk.find((e) => e.value === 6));
  const fixed = [...chk, id(voidEvent({ target: six.id }), "y")];
  const c2 = compareOvers({ mine: pen, other: fixed });
  ok("after a void the other book is one ball short in that over", c2.overs.length === 0 || c2.overs[0].state === "differ");
  // Re-entered: the correction folds as corrected (A1).
  const reentered = [...chk.slice(0, 5), id(ball({ type: "run", value: 4 }), "y"), ...chk.slice(6)];
  ok("a corrected book agrees", compareOvers({ mine: pen, other: reentered }).overs[0].state === "agree");
}
{
  // The other book has not finished the over: nothing answered yet.
  const pen = book("x", [0, 1, 4, 0, 0, 2]), chk = book("y", [0, 1, 4]);
  const c = compareOvers({ mine: pen, other: chk });
  ok("an over the other book has not completed is not answered", c.overs.length === 0 && c.waiting === false, c);
  const pen2 = book("x", [0, 1, 4, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1]);
  ok("more than one over behind: waiting", compareOvers({ mine: pen2, other: chk }).waiting === true);
}
{
  // An extra one book has and the other has not: the drift line.
  const pen = book("x", [0, 1, 4, 0, 0, 2]);
  const chk = [...book("y", [0, 1]), id(ball({ type: "Wd", value: 0 }), "y"), ...book("z", [4, 0, 0, 2]).slice(3)];
  const c = compareOvers({ mine: pen, other: chk });
  ok("a wide only one book has differs", c.overs[0]?.state === "differ", c.overs);
  ok("...and says where the books stop lining up", /stop lining up/.test(c.overs[0]?.drift ?? ""), c.overs[0]);
}
{
  ok("an unmarked batch is the pen's", checkBookBatch([{ idempotencyKey: "a" }]) === false);
  ok("a marked batch is the check book's", checkBookBatch([{ book: "check" }, { book: "check" }]) === true);
  /** @type {any} */
  let threw = null; try { checkBookBatch([{ book: "check" }, {}]); } catch (e) { threw = e; }
  ok("a mixed batch is refused whole", threw?.message === "mixed_books" && threw.status === 400);
  ok("no batch is the pen's (its own door answers)", checkBookBatch(undefined) === false && checkBookBatch([]) === false);
}
{
  // Drinks (11 Dec 2026): a marker, never a delivery. One book with it and
  // the other without still agree; each book's count is what the pads read.
  const six = [0, 1, 4, 0, 0, 2];
  const pen = book("x", six), chk = book("y", six);
  const penD = [...pen, id(drinks({}), "x")];
  ok("drinks in one book only: the over still agrees", compareOvers({ mine: penD, other: chk }).overs[0]?.state === "agree");
  const midD = [...pen.slice(0, 6), id(drinks({}), "x"), ...pen.slice(6)];
  ok("...and taken mid-over, the same", compareOvers({ mine: midD, other: chk }).overs[0]?.state === "agree"
     && compareOvers({ mine: chk, other: midD }).overs[0]?.state === "agree");
  ok("a book's drinks are counted", drinksCount(penD) === 1 && drinksCount(chk) === 0);
  const d = /** @type {any} */ (penD[penD.length - 1]);
  ok("...an undone one is not", drinksCount([...penD, id(voidEvent({ target: d.id }), "x")]) === 0);
  ok("...two breaks, two", drinksCount([...penD, id(ball({ type: "run", value: 1 }), "x"), id(drinks({}), "x")]) === 2);
}
console.log(`\n${"─".repeat(52)}\nCHECK BOOK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

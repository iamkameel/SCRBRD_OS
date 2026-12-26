/**
 * What SCRBRD asks the reader for, on Today, on the to-do list and from its
 * notice (lib/asks.js, lib/todo.js R11; db/238).
 *
 *   node apps/web/test/asks.test.mjs
 */
import { asAsk, askLink, askRows, isFamilys } from "../src/lib/asks.js";
import { subjectLink } from "../src/lib/noticeList.js";
import { todoOf } from "../src/lib/todo.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const A = (/** @type {any} */ o = {}) => asAsk({ kind: "identity", school_id: "s1", school_name: "One College", why: "office", n: 1, due_on: "2027-01-25", overdue: false, asked_at: null,
  children: [{ id: "p1", name: "V Daya", team: "U14A", dueOn: "2027-01-25" }], ...o });

// Today's card.
const [r] = askRows([A()]);
ok("a boy with no number: how many, by when, and the boy it is about", r.fact === "A boy has no identity number" && r.under === "by 25 Jan 2027" && r.boys[0].id === "p1" && r.door === null, r);
ok("overdue is said as overdue, and that he still plays", askRows([A({ overdue: true, n: 12 })])[0].under === "overdue since 25 Jan 2027" && askRows([A({ n: 12 })])[0].fact === "12 boys have no identity number" && /plays either way/.test(r.how));
ok("his family's own is not on it: their list says it", askRows([A({ why: "parent" }), A({ why: "self" })]).length === 0 && isFamilys(A({ why: "parent" })));
ok("why it has come to him, where it isn't plainly his", askRows([A({ why: "owner" })])[0].under.endsWith("nobody at the school can") && askRows([A({ why: "added" })])[0].under.endsWith("you added him"));
ok("two schools: each says which", askRows([A(), A({ school_id: "s2", school_name: "Two High" })]).map((x) => x.under).join("|") === "by 25 Jan 2027 · One College|by 25 Jan 2027 · Two High");
const own = askRows([A({ kind: "clearance_own", why: "own", children: [], due_on: "2026-12-01", overdue: true })])[0];
ok("his own clearance: when, and that he can't record it", own.fact === "Your clearance has run out" && own.under === "1 Dec 2026" && /Nobody records their own/.test(own.how) && !own.door, own);
ok("the office's: one tap to the register", askRows([A({ kind: "clearance_keep", why: "schooladmin", n: 2, children: [] })])[0].door?.fix === "register");
const over = askRows([A({ kind: "over_age", n: 9, due_on: null })])[0];
ok("over his side's age group: the office's one tap to Season", over.fact === "9 boys are over their side's age group" && over.door?.fix === "season" && askLink({ id: "n", type: "system", subjectKind: "system", title: "Boys are over their side's age group" }, { persona: null, nav: ["record"] })?.to === "record", over);
const up = askRows([A({ kind: "moving_up", why: "coach", due_on: null })])[0];
ok("the coach is told who, that the office moves him, and opens no office page", /moves up an age group/.test(up.fact) && /office moves him/.test(up.how) && up.door === null && up.boys.length === 1, up);
const two = askRows([A({ kind: "join_decide", why: "principal", children: [] })])[0], undo = askRows([A({ kind: "join_undo", why: "office", due_on: null, n: 2, children: [] })])[0];
ok("a join of two records: answered on Today, with why the principal", two.here && two.door === null && /you decide/.test(two.fact) && /one person holds the office's job/.test(two.under) && /document in your hand/.test(two.how) && undo.here && !/office's job/.test(undo.under), [two, undo]);
ok("...and its notice opens Today", ["Two records may be one boy", "Records that may be one boy", "A join of two records is to be undone", "Joins of two records are to be undone"].every((title) => askLink({ id: "n", type: "system", subjectKind: "system", title }, { persona: null, nav: ["dashboard"] })?.to === "dashboard"));
ok("nothing else is answered there", askRows([A()])[0].here === false);
ok("a kind this app does not know, and anything medical, draws nothing", askRows([A({ kind: "review" }), A({ kind: "hurt" }), A({ kind: "constructor" }), A({ n: 0 })]).length === 0);
ok("nothing asked, or not read yet, is no row", askRows([]).length === 0 && askRows(/** @type {any} */ (null)).length === 0);

// The notice's door.
const N = (/** @type {string} */ title, /** @type {any} */ o = {}) => ({ id: "n", type: "system", subjectKind: "system", subjectId: "a1", title, ...o });
const staff = { persona: null, nav: ["dashboard", "injuries", "staff", "logistics", "officials"] };
ok("a hurt boy: Injuries", askLink(N("A boy hurt in a match is still open"), staff)?.to === "injuries" && subjectLink(N("An injury is due to be looked at"), staff)?.to === "injuries");
ok("nobody who can close one: People, to give somebody the role", askLink(N("Nobody can close an injury"), staff)?.to === "staff");
ok("a clearance: the register", askLink(N("A clearance runs out soon"), staff)?.fix === "register");
ok("a page his menu has not got is not offered", askLink(N("No bus is booked"), { persona: null, nav: ["dashboard"] }) === null);
ok("another of the system's notices is not an ask", askLink(N("A parent or guardian's link was ended"), staff) === null && askLink(N("A clearance runs out soon", { type: "notice" }), staff) === null);
ok("a parent's: Family, and never a staff page", askLink(N("The school's terms are waiting for you"), { persona: "family", nav: ["family", "injuries"] })?.to === "family" && askLink(N("A boy hurt in a match is still open"), { persona: "family", nav: ["family", "injuries"] }) === null);
ok("a pupil is sent to no staff page", askLink(N("An identity number is needed"), { persona: "pupil", nav: ["dashboard"] }) === null);

// The to-do list's row.
const ROHAN = { id: "p1", name: "Rohan Pillay", knownAs: "Rohan" }, NOW = Date.parse("2027-01-20T08:00:00Z");
const list = (/** @type {any} */ asks, /** @type {any} */ o = {}) => todoOf({ child: ROHAN, matches: [], now: NOW, asks, ...o });
const his = [A({ why: "parent" })];
ok("a mother is asked for her own child's number, by when, and told how", list(his).rows[0]?.rule === "R11" && list(his).rows[0].fact === "The school has no ID or passport number for Rohan" && list(his).rows[0].byWhenText === "by 25 Jan 2027" && /to the school's office/.test(list(his).rows[0].how), list(his).rows[0]);
ok("the last day is not overdue; the day after is", list(his, { now: Date.parse("2027-01-25T21:59:00Z") }).rows[0].byWhenText.startsWith("by") && list(his, { now: Date.parse("2027-01-25T22:00:00Z") }).rows[0].byWhenText === "overdue since 25 Jan 2027");
ok("not for a brother who has one", todoOf({ child: { id: "p2", name: "Sam" }, matches: [], now: NOW, asks: his }).clear);
ok("what she is asked as the office is not on her child's list", list([A()]).clear);
ok("the boy, in his own words", list([A({ why: "self" })], { self: true }).rows[0]?.fact === "The school has no ID or passport number for you" && list(his, { self: true }).clear);
ok("a read that failed is said, and one not made yet is not a zero", list(null).unread === 1 && list(undefined).reading);
ok("a boy who has left is asked for nothing", todoOf({ child: { ...ROHAN, standing: "left" }, matches: [], now: NOW, asks: his }).open === 0);

console.log(fail ? `\n✗ asks: ${fail} failed, ${pass} passed` : `✓ asks: ${pass} checks`);
process.exit(fail ? 1 : 0);

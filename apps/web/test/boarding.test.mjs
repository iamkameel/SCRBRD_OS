/**
 * The boarding house's words and its pasted list (lib/boarding.js, db/233).
 *   node apps/web/test/boarding.test.mjs
 */
import { boardsWords, isWeekend, placeWords, readList } from "../src/lib/boarding.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {boolean} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const P = [{ id: "1", name: "Sipho Invented", team: "1XI" }, { id: "2", name: "Same Name", team: "1XI" }, { id: "3", name: "Same Name", team: "U14A" }];
const FROM = "2027-01-12";

const tabs = readList("Name\tHouse\tBoards\r\nsipho  INVENTED\tNorth House\tWeekly\r\n\r\nSame Name\tNorth House\tfull\tu14a", P, FROM);
ok("a spreadsheet's paste: the heading and blank lines are passed over, and a boy is found by his whole name",
   tabs.length === 2 && tabs[0].playerId === "1" && tabs[0].kind === "weekly" && tabs[0].line === 2 && tabs[0].from === FROM && !tabs[0].problem, JSON.stringify(tabs));
ok("two boys of one name are told apart by the side", tabs[1].playerId === "3" && !tabs[1].problem, JSON.stringify(tabs[1]));
const typed = readList("Same Name, North House\nSipho, North House\nSipho Invented\nSipho Invented, North House, sometimes\nSipho Invented; North House", P, FROM);
ok("two of one name with no side is said, never guessed", typed[0].playerId === "" && /Two boys/.test(typed[0].problem ?? ""));
ok("part of a name is nobody", typed[1].playerId === "" && /No boy of that name/.test(typed[1].problem ?? ""));
ok("no house, or a word that is neither full nor weekly, is said", /which house/.test(typed[2].problem ?? "") && /full or weekly/.test(typed[3].problem ?? ""));
ok("nothing said is a full boarder", typed[4].kind === "full" && !typed[4].problem);

const b = { house: "North House", kind: "full", from: "2026-11-01", until: null };
ok("his family's line", boardsWords(b, "2026-12-25") === "He boards at North House.");
ok("...to come, weekly, ending, and to him", boardsWords({ ...b, kind: "weekly", from: FROM, until: "2027-06-30" }, "2026-12-25", true)
   === "You board at North House, as a weekly boarder from 12 Jan 2027 until 30 Jun 2027.");
ok("the office's line", placeWords({ ...b, until: "2026-12-01", state: "ended" }) === "Full · since 1 Nov 2026 · stopped 1 Dec 2026");
ok("Saturday and Sunday are the weekend, Friday is not", isWeekend("2027-01-16") && isWeekend("2027-01-17") && !isWeekend("2027-01-15"));

console.log(`BOARDING: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

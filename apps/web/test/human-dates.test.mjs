// Dates in words, on South Africa's calendar (redesign slice 16a): lib/format.js humanDay, humanWhen, humanDob.
import { humanDay, humanWhen, humanDob } from "../src/lib/format.js";
import { tossWords } from "../src/lib/queue.js";

let bad = 0, good = 0;
const ok = (name, cond, extra) => { if (!cond) { bad++; console.error(`FAIL ${name}`, extra ?? ""); } else { good++; console.log(`ok   ${name}`); } };
const NOW = Date.parse("2026-12-02T10:00:00Z");

ok("23:30 UTC on 4 Dec is Sat 5 Dec in Johannesburg", humanDay("2026-12-04T23:30:00Z", NOW) === "Sat 5 Dec", humanDay("2026-12-04T23:30:00Z", NOW));
ok("a day alone reads as written", humanDay("2026-12-05", NOW) === "Sat 5 Dec");
ok("a day outside this year carries it", humanDay("2027-12-04", NOW) === "Sat 4 Dec 2027" && humanDay("2025-12-30", NOW) === "Tue 30 Dec 2025");
ok("the year is SA's: 22:30 UTC on 31 Dec is already next year", humanDay("2026-12-31T22:30:00Z", NOW) === "Fri 1 Jan 2027", humanDay("2026-12-31T22:30:00Z", NOW));
ok("nothing is a dash", humanDay(null) === "—" && humanDay("soon") === "—");
ok("a day and time", humanWhen("2026-12-05", "09:30", NOW) === "Sat 5 Dec, 09:30");
ok("today and tomorrow", humanWhen("2026-12-02", "09:30", NOW) === "Today 09:30" && humanWhen("2026-12-03", "09:30", NOW) === "Tomorrow 09:30");
ok("today at 23:30 UTC is already tomorrow's SA day", humanWhen("2026-12-02T23:30:00Z", null, NOW) === "Tomorrow 01:30", humanWhen("2026-12-02T23:30:00Z", null, NOW));
ok("no time: the day only", humanWhen("2026-12-05", null, NOW) === "Sat 5 Dec" && humanWhen("2026-12-02", undefined, NOW) === "Today");
ok("an instant carries its SA clock", humanWhen("2026-12-05T07:30:00Z", null, NOW) === "Sat 5 Dec, 09:30");
ok("a date of birth", humanDob("2012-03-04") === "4 Mar 2012" && humanDob(null) === "—");
ok("a deadline already past says before the toss, never overdue", tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-03T10:00:00Z")) === "before the toss (09:00)"
  && tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z")).startsWith("before the toss (") && !/overdue/.test(tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z"))),
  tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z")));
console.log(`${good} passed, ${bad} failed`);
if (bad) process.exit(1);

// Dates in words, on South Africa's calendar (redesign slice 16a): lib/format.js humanDay, humanWhen, humanDob.
import { ageGroupWords, ageOn, humanDay, humanWhen, humanDob } from "../src/lib/format.js";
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
ok("his age group is said in words, and nothing without one", ageGroupWords(15) === "Under 15" && ageGroupWords("13") === "Under 13" && ageGroupWords(19) === "Under 19" && ageGroupWords(20) === "Over 19"
  && [null, undefined, "", "U15", 0].every((v) => ageGroupWords(v) === null));
ok("his age is whole years on the SA day, and none without a date", ageOn("2011-12-24", Date.parse("2026-12-23T22:30:00Z")) === 15 && ageOn("2011-12-25", Date.parse("2026-12-24T10:00:00Z")) === 14 && ageOn(null) === null);
ok("a date of birth", humanDob("2012-03-04") === "4 Mar 2012" && humanDob(null) === "—");
ok("a deadline already past says before the toss, never overdue", tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-03T10:00:00Z")) === "before the toss (09:00)"
  && tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z")).startsWith("before the toss (") && !/overdue/.test(tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z"))),
  tossWords(Date.parse("2026-12-03T07:00:00Z"), Date.parse("2026-12-04T10:00:00Z")));
// The reader's "now" near midnight: Johannesburg's day and year, not UTC's.
const LATE = Date.parse("2026-12-02T22:30:00Z");   // 00:30 on Thu 3 Dec in Johannesburg
ok("today is SA's day at 00:30 SA (still 2 Dec in UTC)", humanWhen("2026-12-03", "09:30", LATE) === "Today 09:30" && humanWhen("2026-12-04", "09:30", LATE) === "Tomorrow 09:30"
  && humanWhen("2026-12-02", "09:30", LATE) === "Wed 2 Dec, 09:30", humanWhen("2026-12-02", "09:30", LATE));
const NEWYEAR = Date.parse("2026-12-31T22:30:00Z"); // 00:30 on 1 Jan 2027 in Johannesburg
ok("the year rule reads SA's year at New Year", humanDay("2027-01-09", NEWYEAR) === "Sat 9 Jan" && humanDay("2026-12-30", NEWYEAR) === "Wed 30 Dec 2026");
ok("a Date and ms are instants too", humanWhen(new Date("2026-12-05T07:30:00Z"), null, NOW) === "Sat 5 Dec, 09:30" && humanDay(Date.parse("2026-12-04T22:30:00Z"), NOW) === "Sat 5 Dec");
ok("a wall clock with no zone is read as written", humanWhen("2026-12-05T09:30", null, NOW) === "Sat 5 Dec, 09:30");
ok("a DOB read back as SA midnight (a pg date on an SA server) keeps its day", humanDob("2012-03-03T22:00:00.000Z") === "4 Mar 2012" && humanDob("2012-03-04T00:00:00.000Z") === "4 Mar 2012");
console.log(`${good} passed, ${bad} failed`);
if (bad) process.exit(1);

/**
 * The week agenda (redesign slice 24a; lib/agenda.js): a week on South
 * Africa's days, Monday to Sunday; only days with something; their headings;
 * a match in the card's short line and training in one; the empty week and
 * the next thing after it; Earlier and Later; a parent's children apart.
 * Pure: no DOM, no database.
 */
import { agendaItems, agendaWeek, byChild, dayHeading, dayOfItem, matchLine, plusDays, trainingLine, weekOf, weekWords, AGENDA_PX, AGENDA_QUERY } from "../src/lib/agenda.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

// Wed 2 Dec 2026, 10:00 in Johannesburg.
const NOW = Date.parse("2026-12-02T08:00:00Z");
const HIL = "hil", WES = "wes";
const match = (id, startsAt, extra = {}) => ({ id, startsAt, date: startsAt.slice(0, 10), time: null, status: "upcoming", schoolId: HIL, homeTeam: "1XI",
  awaySchoolId: WES, awayTeamCode: "1XI", awayTeam: "Westville 1XI", venue: "Hilton Oval", ...extra });
const session = (id, date, time, extra = {}) => ({ id, date, time, title: "Nets", venue: "The nets", school: HIL, team: "1XI", ...extra });

group("A week runs Monday to Sunday, on South Africa's days");
ok("Wed 2 Dec is in Mon 30 Nov – Sun 6 Dec", JSON.stringify(weekOf("2026-12-02")) === JSON.stringify({ start: "2026-11-30", end: "2026-12-06" }));
ok("a Sunday is the end of its own week", weekOf("2026-12-06").start === "2026-11-30");
ok("a Monday starts its own", weekOf("2026-11-30").start === "2026-11-30");
ok("Later: the next week", weekOf("2026-12-02", 1).start === "2026-12-07");
ok("Earlier: the week before", weekOf("2026-12-02", -1).start === "2026-11-23");
ok("across the year's end", weekOf("2026-12-31").end === "2027-01-03" && plusDays("2026-12-31", 1) === "2027-01-01");
ok("a 00:30 start lands on its own SA day, not the UTC day before", dayOfItem({ startsAt: "2026-12-04T22:30:00Z", date: "2026-12-04" }) === "2026-12-05");
ok("a 23:30 SA start stays on its day", dayOfItem({ startsAt: "2026-12-05T21:30:00Z" }) === "2026-12-05");
ok("a session with a day only", dayOfItem({ date: "2026-12-03" }) === "2026-12-03");

group("Each day under its day in words");
ok("today: 'Today · Wed 2 Dec'", dayHeading("2026-12-02", NOW) === "Today · Wed 2 Dec", dayHeading("2026-12-02", NOW));
ok("tomorrow: 'Tomorrow · Thu 3 Dec'", dayHeading("2026-12-03", NOW) === "Tomorrow · Thu 3 Dec", dayHeading("2026-12-03", NOW));
ok("later: 'Sat 5 Dec'", dayHeading("2026-12-05", NOW) === "Sat 5 Dec");
ok("another year: with its year", dayHeading("2027-01-09", NOW) === "Sat 9 Jan 2027", dayHeading("2027-01-09", NOW));
ok("the week in words", weekWords(weekOf("2026-12-02"), NOW) === "30 Nov – 6 Dec", weekWords(weekOf("2026-12-02"), NOW));

group("Only the days with something, in order, by time within the day");
{
  const ms = [match("m1", "2026-12-05T08:00:00Z", { time: "10:00" }), match("late", "2026-12-04T22:30:00Z", { time: "00:30" }), match("next", "2026-12-12T08:00:00Z", { time: "10:00" })];
  const tr = [session("t1", "2026-12-02", "15:00"), session("t2", "2026-12-05", "08:00")];
  const w = agendaWeek({ matches: ms, training: tr, now: NOW });
  ok("three days: Wed, and Sat with the 00:30 start and the rest", w.days.map((d) => d.day).join() === "2026-12-02,2026-12-05", w.days.map((d) => d.day));
  ok("today is marked", w.days[0].isToday && w.days[0].heading === "Today · Wed 2 Dec");
  ok("Sat: the 00:30 fixture first, then training at 08:00, then the 10:00 match", w.days[1].items.map((x) => x.id).join() === "late,t2,m1", w.days[1].items.map((x) => x.id));
  ok("next week's fixture is not in this week", !w.days.some((d) => d.items.some((x) => x.id === "next")));
  ok("a week with something has no 'next'", w.next === null);
  const later = agendaWeek({ matches: ms, training: tr, now: NOW, offset: 1 });
  ok("Later brings next week's", later.start === "2026-12-07" && later.days.length === 1 && later.days[0].items[0].id === "next" && later.days[0].heading === "Sat 12 Dec");
}

group("It opens on today: this week's earlier days wait for Earlier");
{
  const ms = [match("mon", "2026-11-30T08:00:00Z", { time: "10:00" }), match("sat", "2026-12-05T08:00:00Z", { time: "10:00" })];
  const open = agendaWeek({ matches: ms, training: [], now: NOW, fromToday: true });
  ok("from today: Monday's fixture is not drawn", open.from === "2026-12-02" && open.days.map((d) => d.day).join() === "2026-12-05", open.days.map((d) => d.day));
  const whole = agendaWeek({ matches: ms, training: [], now: NOW });
  ok("the whole week once Earlier is asked", whole.from === "2026-11-30" && whole.days.length === 2);
  ok("another week is always whole", agendaWeek({ matches: ms, training: [], now: NOW, offset: -1, fromToday: true }).from === "2026-11-23");
}

group("An empty week: nothing, then the next thing with its day");
{
  const w = agendaWeek({ matches: [match("far", "2026-12-19T08:00:00Z", { time: "10:00" })], training: [], now: NOW });
  ok("no days", w.days.length === 0);
  ok("the next thing, with its day", w.next?.item.id === "far" && w.next.heading === "Sat 19 Dec", w.next);
  const none = agendaWeek({ matches: [], training: [], now: NOW });
  ok("nothing at all: no next", none.days.length === 0 && none.next === null);
  const past = agendaWeek({ matches: [match("old", "2026-11-14T08:00:00Z")], training: [], now: NOW });
  ok("only something before: no next (Earlier finds it)", past.next === null);
}

group("A match is the card's short line; training is one line");
{
  const m = matchLine(match("m", "2026-12-05T08:00:00Z", { time: "10:00" }), NOW);
  ok("both sides", /v Westville 1XI/.test(m.sides), m.sides);
  ok("to come: its time, and the sentence names the ground", m.state === "10:00" && m.stateKind === "upcoming" && /Hilton Oval/.test(m.sentence), m);
  const live = matchLine(match("l", "2026-12-02T06:00:00Z", { time: "08:00", status: "live" }), NOW);
  ok("live says Live", live.state === "Live" && live.stateKind === "live", live);
  const off = matchLine(match("p", "2026-12-05T08:00:00Z", { status: "postponed" }), NOW);
  ok("postponed says so", off.state === "Postponed", off);
  const t = trainingLine(session("t", "2026-12-03", "15:00"));
  ok("training: its time and place", t.words === "15:00 · The nets" && t.title === "Nets");
  ok("a cancelled session says so", trainingLine(session("c", "2026-12-03", "15:00", { cancelled: true })).cancelled);
  ok("no time, no place: an empty line, never 'null'", trainingLine({ id: "x" }).words === "" && trainingLine({ id: "x" }).title === "Training");
}

group("A parent's children are kept apart, never merged");
{
  const kids = [
    { id: "a", name: "Aiden", school: HIL, team: "1XI", consent: "granted" },
    { id: "b", name: "Ben", knownAs: "Benny", school: WES, team: "U14A", consent: "granted" },
    { id: "c", name: "Carl", school: HIL, team: "U15A", consent: "pending" },
    { id: "d", name: "Dan", school: HIL, team: "U16A", consent: "granted", standing: "left" },
  ];
  const ms = [match("m1", "2026-12-05T08:00:00Z"), match("m2", "2026-12-05T08:00:00Z", { schoolId: WES, homeTeam: "U14A", awaySchoolId: HIL, awayTeamCode: "U14B" }),
    match("m3", "2026-12-05T08:00:00Z", { homeTeam: "U15A" })];
  const tr = [session("t1", "2026-12-03", "15:00"), session("t2", "2026-12-03", "15:00", { school: WES, team: "U14A" })];
  const g = byChild(kids, ms, tr);
  ok("each child at a school, terms agreed, under his own heading, in her order", g.map((x) => x.name).join() === "Aiden,Benny", g.map((x) => x.name));
  ok("Aiden: his side's fixture and session alone", g[0].matches.map((m) => m.id).join() === "m1" && g[0].training.map((s) => s.id).join() === "t1");
  ok("Benny: his school's side alone", g[1].matches.map((m) => m.id).join() === "m2" && g[1].training.map((s) => s.id).join() === "t2");
  ok("a child whose terms are not agreed is not drawn, nor his fixture", !g.some((x) => x.child.id === "c") && !g.some((x) => x.matches.some((m) => m.id === "m3")));
  ok("a child who has left is not drawn", !g.some((x) => x.child.id === "d"));
  ok("no children: nothing", byChild([], ms, tr).length === 0);
}

group("Opened on today, a week whose earlier days had something says 'Nothing more this week'");
{
  const ms = [match("mon", "2026-11-30T08:00:00Z", { time: "10:00" }), match("far", "2026-12-19T08:00:00Z", { time: "10:00" })];
  const open = agendaWeek({ matches: ms, training: [], now: NOW, fromToday: true });
  ok("cut: nothing left from today, and the earlier day had something", open.days.length === 0 && open.cut && open.empty === "Nothing more this week", open);
  ok("...and the next thing after the week", open.next?.item.id === "far");
  const whole = agendaWeek({ matches: ms, training: [], now: NOW });
  ok("the whole week has Monday's: not empty", whole.days.length === 1 && whole.empty === null && !whole.cut);
  const nothing = agendaWeek({ matches: [ms[1]], training: [], now: NOW, fromToday: true });
  ok("nothing earlier either: 'Nothing this week'", nothing.empty === "Nothing this week" && !nothing.cut, nothing.empty);
  ok("a week with something has no words for empty", agendaWeek({ matches: [match("sat", "2026-12-05T08:00:00Z")], training: [], now: NOW, fromToday: true }).empty === null);
}

group("A fixture both her boys play in is under each of them");
{
  const kids = [{ id: "a", name: "Aiden", school: HIL, team: "1XI", consent: "granted" }, { id: "b", name: "Ben", school: WES, team: "1XI", consent: "granted" }];
  const both = match("both", "2026-12-05T08:00:00Z");   // Hilton 1XI v Westville 1XI
  const g = byChild(kids, [both], []);
  ok("under Aiden (home) and under Ben (away)", g.length === 2 && g.every((x) => x.matches.length === 1 && x.matches[0].id === "both"), g.map((x) => x.matches.map((m) => m.id)));
}

group("A withdrawn link keeps reading (decided 20 Nov 2026): his week is drawn");
{
  const kids = [{ id: "w", name: "Will", school: HIL, team: "1XI", consent: "withdrawn" }];
  const g = byChild(kids, [match("m", "2026-12-05T08:00:00Z")], [session("t", "2026-12-03", "15:00")]);
  ok("withdrawn: under his heading, with his fixture and session", g.length === 1 && g[0].matches.length === 1 && g[0].training.length === 1, g);
  ok("pending, or no answer at all: not drawn", byChild([{ id: "p", school: HIL, team: "1XI", consent: "pending" }, { id: "n", school: HIL, team: "1XI" }], [], []).length === 0);
}

group("Items without a day are left out, never put on today");
ok("no day, no line", agendaItems({ matches: [{ id: "x", status: "upcoming" }], training: [{ id: "y" }], now: NOW }).length === 0);

group("Under 600");
ok("the width and the query", AGENDA_PX === 600 && AGENDA_QUERY.startsWith("(max-width: 599"));

console.log(`\n${"─".repeat(40)}\nagenda: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

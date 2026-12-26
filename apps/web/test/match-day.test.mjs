/**
 * Live, upcoming or completed, by South Africa's day (lib/matchDay.js; Kameel,
 * 26 Dec 2026), at every edge, and the words each list and card says.
 *
 *   node apps/web/test/match-day.test.mjs
 */
import { PAST_WORDS, daysOf, kindOf, pastOf } from "../src/lib/matchDay.js";
import { cardModel } from "../src/lib/matchCard.js";
import { listSections, statusSentence, upcomingAndRecent } from "../src/lib/matchCentre.js";
import { fixturesOf } from "../src/lib/family.js";
import { pastRows } from "../src/lib/queue.js";
import { mayEnterScoring } from "../src/lib/enterScoring.js";
import { isTodayOrNext } from "../src/lib/scorerHome.js";
import { inFilter } from "../src/lib/scorerDesk.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const sa = (s) => Date.parse(`${s}:00+02:00`);
const m = (over = {}) => ({ id: "m", schoolId: "S", homeTeam: "1XI", awayTeam: "Ashdown", date: "2026-09-26", time: "10:00",
  startsAt: "2026-09-26T08:00:00.000Z", format: "T20", status: "upcoming", ...over });
const kinds = (f, ...ats) => ats.map((t) => kindOf(f, sa(t))).join();

group("One day");
ok("upcoming before its day, and on it until it starts, however late",
   kinds(m(), "2026-09-25T23:59", "2026-09-26T00:00", "2026-09-26T18:00", "2026-09-26T23:59") === "upcoming,upcoming,upcoming,upcoming");
ok("completed from the SA midnight after, though the record says it is to come", kinds(m(), "2026-09-27T00:00", "2026-12-26T09:00") === "completed,completed");
ok("SA's midnight, not UTC's: 23:30 on the day is 21:30 UTC, 00:30 the next is 22:30 UTC the same day",
   kindOf(m(), Date.parse("2026-09-26T21:30:00Z")) === "upcoming" && kindOf(m(), Date.parse("2026-09-26T22:30:00Z")) === "completed");
ok("a 23:30 start is on its own SA day", kinds(m({ startsAt: "2026-09-26T21:30:00.000Z" }), "2026-09-26T23:45", "2026-09-27T00:05") === "upcoming,completed");
ok("live on its day", kinds(m({ status: "live" }), "2026-09-26T10:30", "2026-09-26T23:59") === "live,live");
ok("scored ahead of its day is live: it is being played", kinds(m({ status: "live" }), "2026-09-25T10:00") === "live");
ok("finished is completed, on its day too", kinds(m({ status: "complete" }), "2026-09-26T13:00") === "completed");
ok("no day yet: upcoming", kindOf(m({ date: null, startsAt: null }), sa("2026-12-26T09:00")) === "upcoming");
ok("a day with no start time goes by its day", kinds(m({ startsAt: null }), "2026-09-26T23:00", "2026-09-27T01:00") === "upcoming,completed");

group("Past midnight");
const late = m({ status: "live", lastBallAt: "2026-09-26T21:50:00.000Z" });   // 23:50 SA
ok("live while balls came in the last six hours", kinds(late, "2026-09-27T00:30", "2026-09-27T05:49") === "live,live");
ok("...and completed once six have passed with none", kinds(late, "2026-09-27T05:51") === "completed");
ok("a ball after midnight carries it on", kinds(m({ status: "live", lastBallAt: "2026-09-26T23:30:00.000Z" }), "2026-09-27T07:00", "2026-09-27T07:31") === "live,completed");
ok("its last ball was at tea: completed at midnight", kinds(m({ status: "live", lastBallAt: "2026-09-26T13:00:00.000Z" }), "2026-09-26T23:59", "2026-09-27T00:01") === "live,completed");
ok("the last ball not known: until six in the morning", kinds(m({ status: "live" }), "2026-09-27T05:59", "2026-09-27T06:00") === "live,completed");
ok("finished past midnight is completed at once", kinds({ ...late, status: "complete" }, "2026-09-27T00:30") === "completed");
ok("an old one somebody scores today is not live again", kindOf({ ...late, lastBallAt: "2026-12-26T08:00:00.000Z" }, sa("2026-12-26T10:05")) === "completed");

group("Several days");
const two = m({ format: "Two-Day", status: "live" });
ok("live on either day, and overnight", kinds(two, "2026-09-26T12:00", "2026-09-27T03:00", "2026-09-27T17:00") === "live,live,live");
ok("...and over after the second", kinds(two, "2026-09-28T07:00") === "completed");
ok("not started on its second day is still to come; on the third it is not", kinds({ ...two, status: "upcoming" }, "2026-09-27T09:00", "2026-09-28T00:00") === "upcoming,completed");
ok("the formats' days", [daysOf("T20"), daysOf("One-Day Declaration"), daysOf("Two-Day"), daysOf("two day"), daysOf("Three Day"), daysOf(null)].join() === "1,1,2,2,3,1");

group("The year's end");
const nye = m({ date: "2026-12-31", startsAt: "2026-12-31T15:00:00.000Z" });
ok("31 December into 1 January", kinds(nye, "2026-12-31T23:59", "2027-01-01T00:00") === "upcoming,completed");
ok("...a two-day match over the year's end is live on both", kinds({ ...nye, format: "Two-Day", status: "live" }, "2026-12-31T18:00", "2027-01-01T12:00", "2027-01-02T07:00") === "live,live,completed");

group("Postponed and called off keep their own words");
ok("postponed is upcoming, whatever its old day", kinds(m({ status: "postponed" }), "2026-12-26T09:00") === "upcoming" && pastOf(m({ status: "postponed" }), sa("2026-12-26T09:00")) === null);
ok("...put back on with a new day, it goes by that", kinds(m({ date: "2027-01-10", startsAt: "2027-01-10T08:00:00.000Z" }), "2026-12-26T09:00") === "upcoming");
ok("called off is completed, before its day too, and is not 'past'",
   kindOf(m({ status: "complete", calledOff: true }), sa("2026-09-01T09:00")) === "completed" && pastOf(m({ status: "complete", calledOff: true }), sa("2026-12-26T09:00")) === null);
ok("the public page's own word for it", kindOf(m({ status: "abandoned" }), sa("2026-12-26T09:00")) === "completed");
const card = (f, now = sa("2026-12-26T09:00")) => cardModel({ match: f, now });
ok("the card says Postponed, and Called off", card(m({ status: "postponed" })).state.words === "Postponed" && card(m({ status: "complete", calledOff: true })).state.words === "Called off");

group("What the card says of one with no result");
ok("no ball: No score was kept, and its day", (() => { const c = card(m()); return c.state.kind === "past" && c.state.words === "No score was kept" && c.day === "Sat 26 Sep" && c.sentence.text === PAST_WORDS.unscored.text; })(), card(m()));
ok("balls and nobody closed it: Not finished", card(m({ status: "live" })).state.words === "Not finished" && card(m({ status: "live" })).sentence.text === PAST_WORDS.unfinished.text);
ok("...never that it was won, or is live", !/won|live|result/i.test(JSON.stringify([card(m()).state, card(m()).sentence, card(m({ status: "live" })).state, card(m({ status: "live" })).sentence])));
ok("a finished one says its result", cardModel({ match: m({ status: "complete" }), resultSaid: "Hilton won by 12 runs", now: sa("2026-12-26T09:00") }).sentence.text === "Hilton won by 12 runs");
ok("a result on the pad waiting for the coach is still Provisional", cardModel({ match: m({ status: "live" }), resultSaid: "Hilton won by 12 runs", now: sa("2026-12-26T09:00") }).state.kind === "provisional");
ok("the header's sentence agrees", statusSentence(m({ status: "live" }), null, { now: sa("2026-12-26T09:00") }).state === "unfinished");
ok("the record's status is never written to", (() => { const f = Object.freeze(m({ status: "live" })); card(f); kindOf(f); return f.status === "live"; })());

group("Every list sorts by the one rule");
const NOW = sa("2026-12-26T09:00");
const on = (id, date, over = {}) => m({ id, date, startsAt: `${date}T08:00:00.000Z`, ...over });
const rows = [on("old", "2026-09-26"), on("half", "2026-10-03", { status: "live" }), on("now", "2026-12-26", { status: "live" }), on("later", "2026-12-26", { startsAt: "2026-12-26T12:00:00.000Z" }),
  on("near", "2027-01-09"), on("far", "2027-02-06"), on("done", "2026-12-19", { status: "complete" }), on("wait", "2026-10-10", { status: "postponed" })];
ok("Matches: Live, Today, Coming up soonest first (one waiting for a date last), Completed newest first",
   listSections(rows, NOW).map((s) => `${s.label}: ${s.rows.map((x) => x.id)}`).join(" | ") === "Live: now | Today: later | Coming up: near,far,wait | Completed: done,half,old",
   listSections(rows, NOW).map((s) => `${s.label}: ${s.rows.map((x) => x.id)}`));
ok("the filters", ["live", "upcoming", "complete"].map((k) => rows.filter((x) => inFilter(k, x, { now: NOW })).map((x) => x.id).join()).join(" | ") === "now | later,near,far | old,half,done");
const ur = upcomingAndRecent(rows, { now: NOW });
ok("next and last", ur.upcoming.map((x) => x.id).join() === "later,near,far" && ur.recent.map((x) => x.id).join() === "done,half,old");
const fam = fixturesOf(rows, { school: "S", schoolId: "S", team: "1XI" }, NOW);
ok("the pupil's and the parent's lists", [fam.live, fam.upcoming, fam.postponed, fam.played].map((l) => l.map((x) => x.id).join()).join(" | ") === "now | later,near,far | wait | done,half,old",
   [fam.live, fam.upcoming, fam.postponed, fam.played].map((l) => l.map((x) => x.id)));
ok("the scorer's Today leaves the old ones out", rows.filter((x) => isTodayOrNext(x, NOW)).map((x) => x.id).join() === "now,later,near,far", rows.filter((x) => isTodayOrNext(x, NOW)).map((x) => x.id));

group("SCRBRD asks whoever may put it right");
const A = (role, over = {}) => ({ role, school: "S", team: null, fixture: null, subjects: [], ...over });
const asks = (assignments, shown) => pastRows({ matches: rows, assignments, now: NOW, shown }).rows;
ok("the director: one row each, the latest first, in words", asks([A("directorofsport")]).map((r) => r.fact).join(" | ") === "Not finished · 1XI v Ashdown · Sat 3 Oct | No score was kept · 1XI v Ashdown · Sat 26 Sep", asks([A("directorofsport")]).map((r) => r.fact));
ok("the side's coach, and the match's scorer", asks([A("coach", { team: "1XI" })]).length === 2 && asks([A("scorer", { fixture: "half" })]).map((r) => r.action.matchId).join() === "half", asks([A("scorer", { fixture: "half" })]));
ok("...not another side's coach, a parent, a pupil or nobody", [[A("coach", { team: "U14A" })], [A("guardian", { subjects: ["p"] })], [A("player", { subjects: ["p"] })], []].every((a) => asks(a).length === 0));
ok("one waiting for its result to be confirmed has its row there", asks([A("directorofsport")], new Set(["half"])).map((r) => r.action.matchId).join() === "old");
ok("the right to score it is not changed by the date", mayEnterScoring([A("directorofsport")], rows[0]) === true);

console.log(`\nMATCH DAY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// Whose Today has a door of its own, and what it says (lib/firstDoors.js).
import { ROLES } from "@scrbrd/policy/roles";
import { boardsOf, doorsOf, finishedToday, leadWords, leagueOf, onlyOrganises, organises, questionsFor } from "../src/lib/firstDoors.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const is = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

const WANT = { media: ["report"], sponsorship: ["boards"], unionselector: ["selection"], enquiry: ["enquiry"], finance: ["finance"], scout: ["scout"] };
for (const r of ROLES) is(`${r}'s own door`, doorsOf([r]), WANT[r] ?? []);
is("the media officer who also coaches keeps the report", doorsOf(["coach", "media"]), ["report"]);
ok("a league's organiser, and nobody else", ROLES.every((r) => organises([r]) === (r === "competitionadmin")), ROLES.filter((r) => organises([r])).join());
ok("an organiser who also coaches keeps his side's day", organises(["coach", "competitionadmin"]) && !onlyOrganises(["coach", "competitionadmin"]) && !onlyOrganises([]));

const m = (id, date, time, status, x = {}) => ({ id, date, time, status, startsAt: `${date}T${time}:00+02:00`, competitionId: "L", homeTeam: "1XI", awayTeam: "Away", ...x });
const D = "2026-12-26", now = Date.parse(`${D}T15:00:00+02:00`);
const ms = [m("old", "2026-12-19", "09:00", "upcoming"), m("won", D, "09:00", "complete"), m("off", D, "09:00", "complete", { calledOff: true }), m("on", D, "10:00", "live"),
  m("late", D, "17:00", "upcoming"), m("n1", "2027-01-02", "09:00", "upcoming"), m("n2", "2027-01-02", "13:00", "upcoming"), m("n3", "2027-01-09", "09:00", "upcoming"), m("else", "2026-12-20", "09:00", "upcoming", { competitionId: "K" })];
is("finished today: over, and not called off", finishedToday(ms, D).map((x) => x.id), ["won"]);
is("...and decided on the pad", finishedToday(ms, D, "on").map((x) => x.id), ["on", "won"]);
const l = leagueOf({ matches: ms, ladder: [{ competition: "L", rank: 2, played: 1, name: "B" }, { competition: "L", rank: 1, played: 1, name: "A", points: 1 }, { competition: "K", rank: 1, played: 1, name: "C" }], id: "L", now });
is("results owed: started and not over, oldest first, this league's alone", l.owed.map((x) => x.id), ["old", "on"]);
is("the next round is the next day", l.round.map((x) => x.id), ["late"]);
is("...the whole of it", leagueOf({ matches: ms.filter((x) => x.id !== "late"), ladder: [], id: "L", now }).round.map((x) => x.id), ["n1", "n2"]);
is("who leads", leadWords(l.table), "A leads on 1 point");
is("...nobody yet", leadWords([]), "No result has counted yet");
is("...level", leadWords([{ rank: 1 }, { rank: 1 }, { rank: 3 }]), "2 sides are level at the top");

const b = boardsOf([{ placement: "ground_board", running: true, endsOn: "2027-02-01" }, { placement: "ground_board", running: true, endsOn: "2027-01-01" }, { placement: "fixture_list", running: false, endsOn: "2026-01-01" }]);
ok("boards: a place sold twice is one, one that ended is open, the next to end first", b.sold === 1 && b.open === 3 && b.next.endsOn === "2027-01-01", JSON.stringify(b));

const bat = { name: "A Batter", sr: 80, wkts: 1 }, bowl = { name: "A Bowler", sr: null, wkts: 2 };
is("search: a boy whose batting is read is named", questionsFor({ players: [bowl, bat], matches: [], ranks: true }), ["What is A Batter's strike rate?", "Who has taken the most wickets?"]);
is("...no ranking for a reader shown none", questionsFor({ players: [bowl, bat], matches: ms, ranks: false }), ["What is A Batter's strike rate?", "Who do we play next?"]);
is("...players with no figures: the fixtures", questionsFor({ players: [{ name: "X" }], matches: ms, ranks: true }), ["Who do we play next?"]);
is("...nothing read, nothing offered", questionsFor({ players: [], matches: [], ranks: true }), []);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/**
 * The adults' and the school's profiles (Profiles, 3 Dec 2026):
 * lib/personProfile.js's shaping, from rows as the existing reads return
 * them, and the views drawn from them. What each read returns is the
 * server's; this proves what the screen makes of it: a boy named only where
 * the roster read holds him, a pupil who only scored never listed, no figure
 * that a read did not give, and a plain sentence where there is nothing.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/person-profile.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  resultsBySeason, resultsTotal, sessionsLedBy, sessionMix, hoursWords, wentOn, honoursOfSide,
  officialKey, officialsDirectory, officialRecord, dutyWord, keepsGrounds, staffDutyWord, groundsOf, conditionLines,
  schoolsOf, sideOrder, schoolHonours, recordHolders,
} from "../src/lib/personProfile.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const group = (t) => console.log("\n" + t);
const small = (html) => (html.match(/font-size:\s*(?:[0-9]|1[01])(?:\.\d+)?px/g) ?? []);

const roster = [{ id: "a", name: "A Boy", team: "U15A", school: "S" }, { id: "b", name: "B Boy", team: "1XI", school: "S" }];

group("A coach: his side's results, season by season");
{
  const rows = [
    { season: "2026", currentSeason: true, result: "won" }, { season: "2026", currentSeason: true, result: "lost" },
    { season: "2026", currentSeason: true, result: "no_result" }, { season: "2025", result: "won" }, { season: "2025", result: null },
  ];
  const s = resultsBySeason(rows);
  ok("newest season first", s.map((x) => x.season).join() === "2026,2025");
  ok("won, lost and the rest counted", s[0].won === 1 && s[0].lost === 1 && s[0].other === 1 && s[0].played === 3 && s[0].current);
  ok("a match with no result word is not counted", s[1].played === 1);
  ok("totals add the seasons", JSON.stringify(resultsTotal(s)) === JSON.stringify({ played: 4, won: 2, lost: 1, other: 1 }));
  ok("no rows: no seasons, and a total of none", resultsBySeason([]).length === 0 && resultsTotal([]).played === 0);
}

group("A coach: the sessions he led");
{
  const t = [
    { id: 1, coach: "Craig Hendricks", type: "batting", duration: 90, date: "2026-11-01", time: "15:00" },
    { id: 2, coach: "craig hendricks ", type: "fielding", duration: 60, date: "2026-11-03", time: "15:00" },
    { id: 3, coach: "Craig Hendricks", type: "batting", duration: 30, date: "2026-11-05", time: "15:00", cancelled: true },
    { id: 4, coach: "P Moodley", type: "batting", duration: 60, date: "2026-11-06", time: "15:00" },
    { id: 5, coach: "c1", type: "fitness", duration: 45, date: "2026-11-07", time: "15:00" },
  ];
  const live = sessionsLedBy(t, { id: "x", name: "Craig Hendricks", live: true });
  ok("live: by the coach's name, cancelled left out, newest first", live.map((s) => s.id).join() === "2,1");
  ok("demo: by the coach's id", sessionsLedBy(t, { id: "c1", name: "Mr C H", live: false }).map((s) => s.id).join() === "5");
  ok("a coach with no name leads nothing", sessionsLedBy(t, { id: "y", name: "", live: true }).length === 0);
  const mix = sessionMix(live);
  ok("by type, with minutes", mix.length === 2 && mix.find((m) => m.type === "batting").minutes === 90);
  ok("hours in words", hoursWords(150) === "2 h 30 min" && hoursWords(45) === "45 min" && hoursWords(120) === "2 h");
}

group("A coach: boys who came through his side, only those the reader can open");
{
  const from = [{ school: "S", playerId: "a", firstOn: "2024-02-01" }, { school: "S", playerId: "z", firstOn: "2024-02-01" },
                { school: "S", playerId: "b", firstOn: "2024-02-01" }, { school: "T", playerId: "a", firstOn: "2024-02-01" }];
  const to = [{ school: "S", playerId: "a", firstOn: "2026-02-14", capNo: 412 }, { school: "S", playerId: "z", firstOn: "2026-01-01" },
              { school: "S", playerId: "b", firstOn: "2023-01-01" }];
  const w = wentOn(from, to, roster, "S");
  ok("a boy capped for both, in that order, whom the reader reads", w.length === 1 && w[0].id === "a" && w[0].name === "A Boy" && w[0].capNo === 412);
  ok("a boy the roster read does not hold is neither named nor counted", !w.some((x) => x.id === "z"));
  ok("a boy who was in the 1XI before the side is not 'went on'", !w.some((x) => x.id === "b"));
  const hs = honoursOfSide([{ playerId: "a", school: "S", team: "U15A", label: "Captain" }, { playerId: "z", school: "S", team: "U15A", label: "Colours" },
                            { playerId: "a", school: "S", team: "U15A", label: "Half colours", withdrawnAt: "2026-01-01" }], roster, "S", "U15A");
  ok("honours of his side: live, and only boys the reader reads", hs.length === 1 && hs[0].label === "Captain");
}

group("A coach: the view, signed out (the demo)");
{
  const { default: CoachProfile } = await import("../src/views/profiles/coach.jsx");
  const demo = { id: "c1", name: "Mr Craig Hendricks", role: "Head Coach", team: "1XI", school: "S", qual: "Level 3 CSA", live: false,
    qualifications: ["Level 3 CSA Coach"], stats: { matchesCoached: 40, wins: 28, losses: 9, winRate: 70 }, phone: "+27 83 1", email: "c@x.invalid",
    coachingCareer: [{ year: "2018–now", role: "Head Coach", team: "Hilton 1st XI" }] };
  const html = renderToStaticMarkup(h(CoachProfile, { c: demo, players: roster, training: [{ id: 1, coach: "c1", type: "batting", duration: 60, date: "2026-11-01", time: "15:00", title: "Nets" }] }));
  ok("the demo's figures are said to be the demo's", /Matches \(demo\)/.test(html) && /Demo figures, not a school/.test(html));
  ok("sessions led, with their mix", /coach-session-mix/.test(html) && /Nets/.test(html));
  ok("qualifications and the career", /Level 3 CSA Coach/.test(html) && /coach-career/.test(html));
  ok("his squad as buttons that open each boy", /profile-open-b/.test(html) && !/profile-open-a"/.test(html));
  ok("contact as links a phone can tap", /href="tel:\+27831"/.test(html) && /href="mailto:c@x.invalid"/.test(html));
  ok("no text under 12px", small(html).length === 0, small(html).join());
  const bare = renderToStaticMarkup(h(CoachProfile, { c: { id: "c9", name: "New Coach", team: "U14B", school: "S", live: false }, players: [], training: [] }));
  ok("a new coach: plain sentences, no chart", /No training sessions led by New Coach/.test(bare) && /No qualifications recorded/.test(bare) && !/role="img"/.test(bare));
}

group("Umpires and scorers: one entry each, and a pupil who only scored never listed");
{
  const rows = [
    { matchId: "m1", duty: "umpire", name: "E Ndlovu", officialId: "o1", panel: "KZN" },
    { matchId: "m2", duty: "umpire", name: "E Ndlovu", officialId: "o1" },
    { matchId: "m2", duty: "scorer", name: "V Pillay", officialId: "o2" },
    { matchId: "m1", duty: "third_umpire", name: "A Willing Parent" },
    { matchId: "m1", duty: "scorer", name: "Pupil Scorer", personId: "u-pupil" },
    { matchId: "m2", duty: "scorer", name: "Adult Scorer", personId: "u-adult" },
    { matchId: "m3", duty: "scorer", name: "Typed Scorer" },
    { matchId: "m3", duty: "scorer", name: "Staff Scorer" },
    { matchId: "m3", duty: "umpire", name: "Paused Ump", suspended: true },
  ];
  const dir = officialsDirectory(rows, { staff: [{ name: "staff scorer" }], users: [{ id: "u-pupil", role: "player" }, { id: "u-adult", role: "scorer" }] });
  const names = dir.map((d) => d.name);
  ok("the register's official is one entry across his appointments", dir.find((d) => d.name === "E Ndlovu").appointments === 2 && dir[0].name === "E Ndlovu");
  ok("an umpire with only a typed name is listed (an adult doing a public job)", names.includes("A Willing Parent"));
  ok("a register scorer, an adult account and a staff scorer are listed", ["V Pillay", "Adult Scorer", "Staff Scorer"].every((n) => names.includes(n)));
  ok("a pupil's account that only scored is never listed", !names.includes("Pupil Scorer"));
  ok("a typed name that only scored, not on staff or the register, is not listed", !names.includes("Typed Scorer"));
  ok("a suspended appointment is not a duty done", !names.includes("Paused Ump"));
  ok("keys: register, then account, then the typed name", officialKey({ officialId: "o", personId: "p", name: "x" }) === "o:o" && officialKey({ personId: "p", name: "x" }) === "p:p" && officialKey({ name: " X Y " }) === "n:x y");
  ok("duties in words", dutyWord("third_umpire") === "Third umpire" && dutyWord("referee") === "Match referee");
  const matches = [
    { id: "m1", date: "2026-11-19", startsAt: "2026-11-19T08:00:00Z", season: "2026", venue: "Oval", competitionId: "c1", homeLabel: "Hilton 1XI", awayLabel: "Westville 1XI", status: "complete" },
    { id: "m2", date: "2025-02-01", startsAt: "2025-02-01T08:00:00Z", season: "2025", venue: "Oval", competitionId: null, homeTeam: "U16A", awayTeam: "DHS", status: "complete" },
  ];
  const rec = officialRecord("o:o1", rows, matches, [{ id: "c1", name: "KZN T20" }]);
  ok("his appointments, newest first, each with its fixture", rec.appointments.length === 2 && rec.appointments[0].matchId === "m1" && rec.appointments[0].sides === "Hilton 1XI v Westville 1XI");
  ok("by season, by ground, by competition", rec.bySeason.map((x) => x.season).join() === "2026,2025" && rec.grounds[0].label === "Oval" && rec.grounds[0].n === 2
     && rec.competitions.map((c) => c.label).sort().join() === "Friendlies,KZN T20");
  ok("completed counted", rec.done === 2);
  const lost = officialRecord("n:a willing parent", [{ matchId: "gone", duty: "umpire", name: "A Willing Parent" }], matches);
  ok("a fixture the matches read does not hold is kept, undated, and counted as such", lost.appointments.length === 1 && lost.unknown === 1 && lost.bySeason.length === 0);
}

group("A groundsperson: his school's grounds, latest report, matches hosted");
{
  ok("the duties that keep grounds", keepsGrounds("groundskeeper") && keepsGrounds("facilities") && !keepsGrounds("medical") && !keepsGrounds(null));
  ok("duties in words", staffDutyWord("groundskeeper") === "Groundsperson" && staffDutyWord("medical") === "Medical" && staffDutyWord("bursar") === "Bursar" && staffDutyWord(null) === "Staff");
  const g = groundsOf(
    [{ id: "g1", name: "Oval", school: "S" }, { id: "g2", name: "Back field", school: "S" }, { id: "g3", name: "Strip 1", school: "S", parentId: "g1" }, { id: "g9", name: "Theirs", school: "T" }],
    [{ groundId: "g1", moisturePct: 18, grassMm: 6, roller: "heavy", outfield: "fast", drainageMin: 45 }],
    [{ venue: "Oval", schoolId: "S", status: "complete", season: "2026" }, { venue: "Oval", schoolId: "S", status: "complete", season: "2025" },
     { venue: "Oval", schoolId: "S", status: "upcoming", startsAt: new Date(Date.now() + 864e5).toISOString() }, { venue: "Oval", schoolId: "T", status: "complete", season: "2026" }],
    "S");
  ok("his school's grounds only, a pitch on a field not listed as a ground", g.map((x) => x.ground.id).join() === "g1,g2");
  ok("matches hosted by season, another school's fixture at a same-named ground not counted", g[0].hosted === 2 && g[0].bySeason.map((b) => b.season).join() === "2026,2025");
  ok("the next fixture there", g[0].next?.status === "upcoming");
  ok("no report: none claimed", g[1].condition === null && conditionLines(null).length === 0);
  ok("a report as lines of what was measured", conditionLines(g[0].condition).map((l) => `${l.label} ${l.value}`).join("|") === "Moisture 18%|Grass 6 mm|Roller Heavy|Outfield Fast|Drains in 45 min");
  ok("an unmeasured figure is left out, never nought", conditionLines({ grassMm: 0, moisturePct: null }).map((l) => l.label).join() === "Grass");
}

group("A school: sides without names, honours and records held to the roster");
{
  const players = [{ id: "a", school: "S", schoolName: "Hilton", team: "U15A" }, { id: "b", school: "S", schoolName: "Hilton", team: "1XI" },
                   { id: "c", school: "S", schoolName: "Hilton", team: "1XI" }, { id: "d", school: "T", schoolName: "Westville", team: "1XI" }];
  const sc = schoolsOf(players, [{ schoolId: "S", homeTeam: "U14A" }, { schoolId: "Z", homeTeam: "1XI" }]);
  ok("each school the roster names, most sides first", sc.map((x) => x.name).join() === "Hilton,Westville");
  ok("sides 1XI first, then the oldest age group, with the count of boys the reader reads", sc[0].sides.map((x) => `${x.side}:${x.boys}`).join() === "1XI:2,U15A:1,U14A:0");
  ok("a fixture's school the roster does not name adds no school", !sc.some((x) => x.id === "Z"));
  ok("side order", sideOrder("1XI") < sideOrder("2XI") && sideOrder("2XI") < sideOrder("U16A") && sideOrder("U16A") < sideOrder("U13B") && sideOrder("U13B") < sideOrder("Firsts"));
  const hs = schoolHonours([{ id: 1, playerId: "b", school: "S" }, { id: 2, playerId: "x", school: "S" }, { id: 3, playerId: "d", school: "T" }], players, "S");
  ok("the honours board: this school's, boys the reader reads", hs.map((h) => h.id).join() === "1");
  const rh = recordHolders([{ line: "board", metric: "highest_innings" }, { line: "holder", playerId: "b", name: "B Boy", runs: 104 },
                            { line: "holder", playerId: "x", name: "Hidden Boy", runs: 90 }, { line: "former", playerId: "c", name: "C", runs: 80 }], players);
  ok("record holders only, a holder the reader cannot open unnamed", rh.length === 2 && rh[0].name === "B Boy" && rh[1].name === null);
}

group("The officials, staff and school views, drawn from rows");
{
  const { OfficialProfile } = await import("../src/views/profiles/official.jsx");
  const person = { key: "o:o1", name: "E Ndlovu", duties: ["umpire"], panel: "KZN", appointments: 1 };
  const html = renderToStaticMarkup(h(OfficialProfile, { person, rows: [{ matchId: "m1", duty: "umpire", name: "E Ndlovu", officialId: "o1" }],
    matches: [{ id: "m1", date: "2026-11-19", startsAt: "2026-11-19T08:00:00Z", season: "2026", venue: "Oval", homeLabel: "Hilton 1XI", awayLabel: "Westville 1XI", status: "complete" }] }));
  ok("the official's record: seasons, grounds, matches", /official-seasons/.test(html) && /Oval/.test(html) && /Hilton 1XI v Westville 1XI/.test(html));
  ok("...no text under 12px", small(html).length === 0, small(html).join());
  const { default: StaffProfile } = await import("../src/views/profiles/staff.jsx");
  const med = renderToStaticMarkup(h(StaffProfile, { s: { id: "s1", name: "L van Wyk", role: "medical", phone: null, email: "l@x.invalid" }, role: "coach" }));
  ok("a member of staff who is not a groundsperson: duty and contact, no grounds", /staff-profile/.test(med) && !/ground-list/.test(med) && /Not shown to you/.test(med));
  const gp = renderToStaticMarkup(h(StaffProfile, { s: { id: "s2", name: "S Zondi", role: "groundskeeper", school: "S" }, role: "coach" }));
  ok("a groundsperson's page carries his grounds", /ground-profile/.test(gp) && /ground-/.test(gp));
  const { SchoolProfile } = await import("../src/views/profiles/school.jsx");
  const sh = renderToStaticMarkup(h(SchoolProfile, { school: { id: "S", name: "Hilton", sides: [{ side: "1XI", boys: 2 }] }, role: "coach", players: [], matches: [] }));
  ok("the school's page says it is not the public page", /public page is separate and unchanged/.test(sh));
  ok("...and names no boy in its sides", /Players you can open/.test(sh) && !/B Boy/.test(sh));
  ok("...no text under 12px", small(sh).length === 0, small(sh).join());
}

group("Worst cases (break-ui): long, short, emoji, one of everything");
{
  const { initialsFrom } = await import("../src/views/profiles/parts.jsx");
  ok("initials: first and last word", initialsFrom("Aleksandra Wiśniewska-Kowalczyk") === "AW" && initialsFrom("Mr Craig van der Merwe") === "CM");
  ok("initials: one short name, an emoji-first name, nothing", initialsFrom("Jo") === "J" && initialsFrom("🏏 Sipho Dlamini") === "🏏D" && initialsFrom("") === "?" && initialsFrom("Mr") === "?");
  const { OfficialProfile } = await import("../src/views/profiles/official.jsx");
  const long = "Bartholomew Fitzgerald-Montgomery-Wiśniewska III";
  const html = renderToStaticMarkup(h(OfficialProfile, { person: { key: `n:${long.toLowerCase()}`, name: long, duties: ["umpire", "scorer"], panel: "KwaZulu-Natal Inland Cricket Umpires and Scorers Association", appointments: 1 },
    rows: [{ matchId: "m1", duty: "umpire", name: long }], matches: [] }));
  ok("a long name and panel wrap rather than run off", html.includes(long) && /overflow-wrap:anywhere/.test(html));
  ok("one appointment, a fixture outside the list: said, undated, singular", /1 not in your fixture list/.test(html) && /Undated/.test(html) && /No season on record/.test(html));
  const { default: CoachProfile } = await import("../src/views/profiles/coach.jsx");
  const one = renderToStaticMarkup(h(CoachProfile, { c: { id: "c", name: "Jo", team: "U9C", school: "S", live: false }, players: [], training: [{ id: 1, coach: "c", type: "match-prep", duration: 600, date: "2026-01-01", time: "06:00", title: long }] }));
  ok("one session: singular, ten hours said as hours", /1 session · 10 h, by type/.test(one));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

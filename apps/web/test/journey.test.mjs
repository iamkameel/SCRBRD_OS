/**
 * A boy's Journey (Profiles, 3 Dec 2026): lib/journey.js's shaping, from rows
 * as `career_by_season` (asSeasonCareer) and `recognition` (asRecognition)
 * return them, and the tab drawn from them. What the reads return is the
 * server's; this proves only what the screen makes of it: no season worked
 * out from a date, no zero that is not one, a withdrawn honour never a
 * trophy, and nothing drawn but what the two reads hold.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/journey.test.mjs
 */
import {
  journeySeasons, sidePath, appearancesOf, journeyMoments, bestFigures, cabinet, seasonHonours,
  journeyHeadline, sparkGeometry, spokenSeries,
} from "../src/lib/journey.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const group = (t) => console.log("\n" + t);

const ME = "p1";
const season = (o) => ({ id: ME, name: "R Pillay", team: "1XI", school: "s", innings: 6, runs: 200, ballsFaced: 240, dismissals: 5,
  avg: 40, sr: 83.3, wkts: 4, ballsBowled: 120, runsConceded: 110, econ: 5.5, catches: 2, keepingCatches: 0, stumpings: 0,
  season: "2025", currentSeason: false, live: true, ...o });
const rows = [
  season({ season: "2026", currentSeason: true, runs: 118, innings: 3, wkts: 0, ballsBowled: 0 }),
  season({ season: "2024", runs: 0, innings: 0, ballsFaced: 0, wkts: 7, ballsBowled: 180 }),
  season({ season: "2025" }),
  season({ id: "other", season: "2025", runs: 999 }),
  season({ season: null }),
];

group("Seasons: his, oldest first, the server's labels, a gap where he did not take part");
{
  const s = journeySeasons(rows, ME);
  ok("only his rows, and only rows with a season", s.length === 3 && s.every((r) => r.id === ME));
  ok("oldest first, by the server's label", s.map((r) => r.season).join() === "2024,2025,2026");
  ok("a season he did not bat in has no runs figure (null, never 0)", s[0].batted === false && s[0].runsShown === null);
  ok("a season he did not bowl in has no wickets figure", s[2].bowled === false && s[2].wktsShown === null);
  ok("a season he batted in keeps its runs", s[1].runsShown === 200 && s[2].runsShown === 118);
  ok("catches are his fielding and keeping catches", s[1].catchesShown === 2);
  ok("nothing at all is an empty list", journeySeasons(null, ME).length === 0 && journeySeasons([], ME).length === 0);
}

const rec = [
  { family: "milestone", kind: "hundred", label: "Hundred (118)", value: 118, on: "2026-03-01", opponent: "DHS", sideCode: "1XI", matchId: "m3", innings: 1, sealedOn: null, source: "ball log" },
  { family: "milestone", kind: "fifty", label: "Fifty (63)", value: 63, on: "2025-02-10", opponent: "Kearsney", sideCode: "U16A", matchId: "m2", innings: 1, sealedOn: "2025-02-11", source: "ball log" },
  { family: "milestone", kind: "fifty", label: "Fifty (51)", value: 51, on: "2024-11-02", opponent: "Hilton", sideCode: "U15A", matchId: "m1", innings: 1, sealedOn: "2024-11-03", source: "scorebook" },
  { family: "milestone", kind: "five_for", label: "Five-for (6 wickets)", value: 6, on: "2025-03-03", opponent: "Maritzburg", sideCode: "U16A", matchId: "m4", innings: 2, sealedOn: "2025-03-04" },
  { family: "milestone", kind: "career_runs", label: "500 career runs", value: 500, on: "2025-12-01", sideCode: "1XI", matchId: "m5" },
  { family: "cap", kind: "cap", label: "U16A cap #40 · 9 appearances", value: 40, on: "2025-01-20", sideCode: "U16A", source: "team sheet" },
  { family: "cap", kind: "cap", label: "1XI cap #412 · 1 appearance", value: 412, on: "2025-11-15", sideCode: "1XI", source: "team sheet" },
  { family: "cap", kind: "cap", label: "U15A cap #12 · 14 appearances", value: 12, on: "2024-01-25", sideCode: "U15A", source: "team sheet" },
  { family: "honour", kind: "full_colours", label: "Full colours", season: "2025", on: "2025-12-01", id: "h1", sideCode: "1XI", isPublic: true },
  { family: "honour", kind: "captain", label: "Captain", season: "2026", on: "2026-01-20", id: "h2", sideCode: "1XI" },
  { family: "honour", kind: "half_colours", label: "Half colours", season: "2026", on: "2026-02-01", id: "h3", withdrawnOn: "2026-03-01", withdrawnKind: "correction" },
];

group("The path: one stop per cap, in the order he joined each side");
{
  const p = sidePath(rec, "1XI");
  ok("three sides, oldest first", p.map((s) => s.side).join(" → ") === "U15A → U16A → 1XI", p.map((s) => s.side).join());
  ok("each with the day of his first game", p[0].debut === "2024-01-25" && p[2].debut === "2025-11-15");
  ok("appearances are the cap's own count, read from its words", p[0].appearances === 14 && p[2].appearances === 1);
  ok("his side now is marked, and only it", p.filter((s) => s.current).map((s) => s.side).join() === "1XI");
  const none = sidePath([], "U14A");
  ok("no cap on record: one stop, his side now, with no date claimed", none.length === 1 && none[0].side === "U14A" && none[0].debut === null && none[0].current);
  ok("no cap and no side: no stops", sidePath([], null).length === 0);
  const now = sidePath(rec, "U13B");
  ok("a current side with no cap is added after the capped ones, undated", now[now.length - 1].side === "U13B" && now[now.length - 1].debut === null);
  ok("appearancesOf reads 'N appearance(s)' and nothing else", appearancesOf("1XI cap #1 · 7 appearances") === 7 && appearancesOf("1XI cap #1 · 1 appearance") === 1 && appearancesOf("1XI cap #1") === null && appearancesOf(null) === null);
}

group("Milestones: the story in the order it happened, firsts flagged");
{
  const m = journeyMoments(rec);
  ok("oldest first", m.map((x) => x.on).every((d, i, a) => i === 0 || a[i - 1] <= d));
  const fifties = m.filter((x) => x.kind === "fifty");
  ok("his first fifty is the earliest, and only it is 'first'", fifties[0].first && fifties[0].row.value === 51 && !fifties[1].first);
  ok("...said in words", /^First fifty: Fifty \(51\)$/.test(fifties[0].title));
  ok("a career mark is never a 'first'", m.filter((x) => x.kind === "career_runs").every((x) => !x.first));
  ok("each side's first game is a moment", m.filter((x) => x.kind === "debut").map((x) => x.row.sideCode).join() === "U15A,U16A,1XI");
  ok("an honour is not a moment (the cabinet holds it)", !m.some((x) => x.row.family === "honour"));
  ok("detail says the opponent and the side", m.find((x) => x.kind === "hundred").detail === "v DHS · 1XI");
}

group("Best figures: only what the reads hold");
{
  const s = journeySeasons(rows, ME);
  const b = bestFigures(s, rec, { live: true });
  ok("highest score from his fifties and hundreds", b.topScore?.value === 118 && b.topScore.opponent === "DHS");
  ok("most wickets in an innings from his five-fors", b.inningsWickets?.value === 6);
  ok("best season for runs and for wickets, by the server's label", b.seasonRuns?.season === "2025" && b.seasonRuns.value === 200 && b.seasonWickets?.season === "2024" && b.seasonWickets.value === 7);
  ok("no hat-trick: nought, so the tile is not drawn", b.hatTricks === 0);
  const bare = bestFigures([], [], { live: true });
  ok("nothing read: nothing claimed", bare.topScore === null && bare.inningsWickets === null && bare.seasonRuns === null && bare.seasonWickets === null);
  ok("a live career's missing high score is not filled from anywhere", bestFigures([], [], { live: true, careerTotals: { hs: 80 } }).topScore === null);
  ok("the demo's sample player keeps his own high score", bestFigures([], [], { live: false, careerTotals: { hs: 80 } }).topScore?.value === 80);
}

group("The cabinet: trophies, caps, and a withdrawn honour apart");
{
  const c = cabinet(rec);
  ok("live honours only among the trophies", c.honours.map((h) => h.id).join() === "h1,h2");
  ok("a withdrawn honour is kept apart, never a trophy", c.withdrawn.length === 1 && c.withdrawn[0].id === "h3");
  ok("every cap", c.caps.length === 3);
  ok("a season's honours by its label, the withdrawn left out", seasonHonours(rec, "2026").map((h) => h.id).join() === "h2");
}

group("The headline: what is on the page, no part said as nought");
{
  const s = journeySeasons(rows, ME);
  const line = journeyHeadline(s, sidePath(rec, "1XI"), cabinet(rec));
  ok("seasons, sides, runs, wickets and honours", line === "3 seasons · 3 sides · 318 runs · 11 wickets · 2 honours", line);
  ok("one side is not worth saying", !/side/.test(journeyHeadline(s, sidePath([], "1XI"), cabinet([])) ?? ""));
  ok("nothing at all: no line", journeyHeadline([], [], cabinet([])) === null);
}

group("The season line: a gap where he did not take part, never a point at nought");
{
  const g = sparkGeometry([10, null, 30], { w: 100, h: 50, pad: 0 });
  ok("two segments either side of the gap", g.segments.length === 2 && g.segments[0].length === 1 && g.segments[1].length === 1);
  ok("the missing season has no point", g.points[1] === null);
  ok("the largest value sits at the top", g.points[2].y === 0 && g.points[0].y > 30);
  ok("x runs edge to edge", g.points[0].x === 0 && g.points[2].x === 100);
  ok("one season is centred", sparkGeometry([5], { w: 100, h: 20, pad: 0 }).points[0].x === 50);
  ok("said in words", spokenSeries("Runs by season", [{ season: "2024" }, { season: "2025" }], [null, 200], "did not bat") === "Runs by season: 2024 did not bat, 2025 200.");
}

group("The tab: drawn from rows, each part saying its own state");
{
  // The view needs a browser-free render: the reads are stubbed by being
  // signed out (the demo), which is the path a walk cannot reach live.
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: PlayerJourney } = await import("../src/views/profiles/journey.jsx");
  const demo = { id: "d1", name: "Sample Boy", team: "1XI", live: false, careerTotals: { runs: 300, innings: 10, hs: 77 }, wkts: 12 };
  const html = renderToStaticMarkup(h(PlayerJourney, { player: demo, role: "coach" }));
  ok("the demo says it is the demo", /Demo: sample seasons/.test(html));
  ok("the demo draws its sample seasons", /journey-season-2026/.test(html) && /journey-spark-runs/.test(html));
  ok("the demo claims no milestone and no honour", /journey-moments-empty/.test(html) && /journey-cabinet-empty/.test(html));
  ok("no text under 12px", !/font-size:\s*(?:[0-9]|1[01])(?:\.\d+)?px/.test(html), (html.match(/font-size:\s*(?:[0-9]|1[01])px/g) ?? []).join());
  const none = renderToStaticMarkup(h(PlayerJourney, { player: { id: "d2", name: "New Boy", team: "U13A", live: false }, role: "coach" }));
  ok("a boy with nothing yet: a plain sentence, no chart", /journey-seasons-empty/.test(none) && !/journey-spark/.test(none));
  ok("...and his side now on the path, with no date claimed", /journey-side-U13A/.test(none) && /No first game on record/.test(none));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

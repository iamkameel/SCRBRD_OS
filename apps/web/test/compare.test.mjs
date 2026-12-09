/**
 * Compare (GA-I24-I25 S1, D10): two players side by side, read and not scored.
 *
 * Held here, against lib/compare.js and the screen's own source:
 *
 *   - THE FLOOR (D4, Q8): a rate is withheld at 29 legal balls and drawn at
 *     30; the count is always drawn, with evidence_label()'s word, and the
 *     thresholds are db/08's, read from the SQL itself
 *   - THE COLUMNS (D5, §4, S5): the fields a component holds are pinned, and
 *     none is a restricted field of any read (skills.score, ratings.*,
 *     notes.body, players.fitness, born, age_band) or on the never-list
 *   - WHO MAY BE PICKED (D2, D10, D11, D13, Q6): a coach's own sides, an
 *     analyst's school, never a boy with no side, never a child readable only
 *     as somebody's child; a pupil's own side, never himself
 *   - NO ABSENCE (D8): a season is offered only where both have figures
 *   - TYPES ONLY (D7): the match-up rows carry no bowler
 *   - NOTHING KEPT (D9), NO VERDICT (D3): the screen writes to no store, has
 *     no share, download or export, reads only the four reads, and draws no
 *     colour of judgement
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/compare.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import {
  COMPARE_FIELDS, COMPARE_FLOOR, NEVER_COMPARED, battingRows, belowFloor, bowlingRows, bySide, compareScopes,
  childRate, childAverage, careerAverage, rowRate, rankable, heldOutLine, evidenceWord, floorRate, pickable, project, sharedSeasons, teamMates, typeRows,
} from "../src/lib/compare.js";
import { asCareer, asSeasonCareer } from "../src/lib/live.js";
import { RESTRICTED_FIELDS } from "../../../services/api/read/read-api.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${typeof d === "string" ? d : JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

group("The floor (D4): a rate on thirty legal balls, the count always");
{
  ok("the floor is thirty", COMPARE_FLOOR === 30);
  const at29 = floorRate(41.5, 29), at30 = floorRate(41.5, 30);
  ok("at 29 balls the rate is withheld: an em dash", at29.text === "—" && at29.held === true, at29);
  ok("...with the word insufficient beside it", at29.word === "insufficient", at29);
  ok("at 30 it is drawn", at30.text === "41.50" && at30.held === false && at30.word === null, at30);
  ok("at none the word is none", floorRate(10, 0).word === "none" && floorRate(10, 0).text === "—");
  ok("a scorebook innings with no balls column says so, not none", floorRate(12, null).word === "balls not recorded");
  ok("a rate the adapter could not compute above the floor is a dash with no floor word", floorRate(null, 40).text === "—" && floorRate(null, 40).held === false);
  // db/08's evidence_label(), read from the file: the client's words are the SQL's.
  const sql = read("../../../db/08_schema_programme.sql");
  const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION evidence_label"), sql.indexOf("$$ LANGUAGE sql IMMUTABLE", sql.indexOf("CREATE OR REPLACE FUNCTION evidence_label")));
  const cuts = [...fn.matchAll(/WHEN p_n < (\d+)\s+THEN '(\w+)'/g)].map((m) => [Number(m[1]), m[2]]);
  ok("db/08's thresholds are read", cuts.length === 3, cuts);
  for (const [n, w] of cuts) {
    ok(`...one under ${n} is ${w} on both sides`, evidenceWord(n - 1) === w, evidenceWord(n - 1));
  }
  ok("...and 250 and over is high", evidenceWord(250) === "high" && /ELSE 'high'/.test(fn));
  ok("...the floor is the first of them", cuts[0][0] === COMPARE_FLOOR && cuts[0][1] === "insufficient");

  const thin = project(asCareer({ player_id: "a", full_name: "S Naidoo", team_code: "1XI", school_id: "s", bat_matches: 3, runs: 15, balls_faced: 21, dismissals: 2,
    bowl_matches: 2, runs_conceded: 70, balls_bowled: 90, wickets: 4, fours: 1, sixes: 0 }));
  const set = project(asCareer({ player_id: "b", full_name: "N Mthembu", team_code: "1XI", school_id: "s", bat_matches: 6, runs: 160, balls_faced: 138, dismissals: 4,
    bowl_matches: 0, runs_conceded: 0, balls_bowled: 0, wickets: 0, fours: 12, sixes: 2 }));
  const bat = Object.fromEntries(battingRows(thin, set).map((r) => [r.key, r]));
  ok("his balls faced are drawn, 21, with their word", bat.balls.a.text === "21" && bat.balls.a.word === "insufficient", bat.balls.a);
  ok("...his average and strike rate are not", bat.avg.a.held && bat.sr.a.held && bat.avg.a.text === "—" && bat.sr.a.text === "—");
  ok("...the other's are, on 138 balls", bat.avg.b.text === "40.00" && bat.sr.b.text === "115.9" && bat.balls.b.word === "moderate", [bat.avg.b, bat.sr.b]);
  ok("...and the runs are counts for both", bat.runs.a.text === "15" && bat.runs.b.text === "160");
  const bowl = Object.fromEntries(bowlingRows(thin, set).map((r) => [r.key, r]));
  ok("bowling floors on balls bowled: 90 is drawn", bowl.econ.a.text === "4.67" && bowl.balls.a.word === "low", bowl.econ.a);
  ok("...nought is none, and no economy", bowl.econ.b.held && bowl.balls.b.word === "none" && bowl.balls.b.text === "0");
  ok("the floor line names who is under it", belowFloor([{ name: "S Naidoo", n: 21 }, { name: "N Mthembu", n: 138 }]).map((s) => s.name).join() === "S Naidoo");
  ok("...and nobody when both clear it", belowFloor([{ name: "a", n: 30 }, { name: "b", n: 31 }]).length === 0);
}

group("The columns (D5, §4, S5): a pinned list, none of them restricted");
{
  ok("the list is the career columns and nothing more", COMPARE_FIELDS.join() ===
    "id,name,team,school,innings,runs,ballsFaced,dismissals,avg,sr,fours,sixes,wkts,ballsBowled,runsConceded,econ,season,currentSeason", COMPARE_FIELDS.join());
  ok("none is on the never-list", COMPARE_FIELDS.every((f) => !NEVER_COMPARED.includes(f)));
  const camel = (s) => s.replace(/[._](\w)/g, (_, c) => c.toUpperCase());
  const restricted = Object.values(RESTRICTED_FIELDS).flat();
  ok("the restricted fields are read", restricted.includes("score") && restricted.includes("body") && restricted.includes("fitness"));
  ok("none is a restricted field of any read, as written or as an adapter names it",
     COMPARE_FIELDS.every((f) => !restricted.includes(f) && !restricted.map(camel).includes(f)), COMPARE_FIELDS.filter((f) => restricted.includes(f)));
  for (const f of ["score", "ratings", "body", "fitness", "born", "age_band", "ageBand", "availability", "workload", "discipline"]) {
    ok(`${f} is on the never-list`, NEVER_COMPARED.includes(f));
  }
  const row = { ...asCareer({ player_id: "a", full_name: "x", team_code: "1XI", school_id: "s", bat_matches: 1, runs: 1, balls_faced: 1, dismissals: 0,
    bowl_matches: 0, runs_conceded: 0, balls_bowled: 0, wickets: 0, form: [4, 1] }), fitness: "rehab", born: "2011-04-07", score: 14, age_band: "U15" };
  const p = project(row);
  ok("a row is cut to the list: no form guide, fitness, birthday, score or band survives",
     !("form" in p) && !("fitness" in p) && !("born" in p) && !("score" in p) && !("age_band" in p) && Object.keys(p).every((k) => COMPARE_FIELDS.includes(k)), Object.keys(p));
  ok("a season row keeps its season", project(asSeasonCareer({ player_id: "a", full_name: "x", season: "2026", current_season: true })).season === "2026");
}

group("Who may be picked (D2, D10, D11, D13, Q6)");
{
  const HIL = "h", WES = "w";
  const rows = [
    { id: "p1", name: "J Whitfield", team: "1XI", school: HIL }, { id: "p2", name: "R Pillay", team: "1XI", school: HIL },
    { id: "p3", name: "S Naidoo", team: "1XI", school: HIL }, { id: "p4", name: "K Dlamini", team: "U14A", school: HIL },
    { id: "p5", name: "T Left", team: null, school: HIL }, { id: "p6", name: "Her Son", team: "1XI", school: WES },
  ].map((r) => ({ ...r, runs: 1, form: [] }));
  const coach = compareScopes([{ role: "coach", school: HIL, team: "1XI" }]);
  ok("a coach's scope is his side", coach.length === 1 && coach[0].team === "1XI");
  ok("...his picker offers his side's boys and no other side's, though the read returns them",
     pickable(rows, coach).map((p) => p.id).join() === "p1,p2,p3", pickable(rows, coach).map((p) => p.id));
  const analyst = compareScopes([{ role: "analyst", school: HIL, team: null }]);
  ok("an analyst's scope is the school: every side", pickable(rows, analyst).map((p) => p.id).sort().join() === "p1,p2,p3,p4");
  ok("A BOY WITH NO SIDE (HE HAS LEFT) IS IN NO PICKER (Q6)", !pickable(rows, analyst).some((p) => p.id === "p5"));
  const sarah = compareScopes([{ role: "directorofsport", school: HIL, team: null }, { role: "guardian", school: WES, team: null }]);
  ok("a director who is a parent at another school picks her school's boys, never her own child there (D11)",
     !pickable(rows, sarah).some((p) => p.id === "p6") && pickable(rows, sarah).length === 4, pickable(rows, sarah).map((p) => p.id));
  for (const role of ["guardian", "player", "selfaccess", "assistantcoach", "teammanager", "scout", "spectator"]) {
    ok(`${role} holds no Compare scope on Analytics (D11, D13, Q3, Q7)`, compareScopes([{ role, school: HIL, team: "1XI" }]).length === 0);
  }
  const me = { id: "p2", team: "1XI", school: HIL };
  const mates = teamMates(rows, me).map((p) => p.id);
  ok("a pupil's one picker offers his own side", mates.join() === "p1,p3", mates);
  ok("...never himself", !mates.includes("p2"));
  ok("...never another side, a boy who has left, or another school", !mates.some((id) => ["p4", "p5", "p6"].includes(id)));
  ok("a pupil with no side has nobody", teamMates(rows, { id: "p5", team: null }).length === 0);
  ok("the picker groups by side", bySide(pickable(rows, analyst)).map(([t, ps]) => `${t}:${ps.length}`).join() === "1XI:3,U14A:1");
}

group("No absence (D8): a season only where both have figures");
{
  const seasons = [{ id: "a", season: "2026" }, { id: "a", season: "2025" }, { id: "b", season: "2026" }, { id: "b", season: "2024" }];
  ok("only the season both played is offered", sharedSeasons(seasons, "a", "b").join() === "2026");
  ok("...none when they share none", sharedSeasons([{ id: "a", season: "2025" }, { id: "b", season: "2026" }], "a", "b").length === 0);
}

group("Types only (D7): no bowler is named");
{
  const m = (bowlerName, bowlingStyle, balls, runs, dismissals) => ({ batterId: "a", batterName: "A", bowlerId: bowlerName, bowlerName, bowlingStyle, balls, runs, dismissals, dots: 0 });
  const rows = typeRows([m("B Khumalo", "M", 20, 18, 1), m("J Steyn", "F", 12, 6, 0), m("K Naidoo", "S", 8, 4, 1)], [m("B Khumalo", "M", 40, 52, 0)]);
  ok("pace and spin, pace first", rows.map((r) => r.type).join() === "pace,spin");
  ok("...his 32 balls of pace are summed and his rate drawn", rows[0].a.balls.text === "32" && rows[0].a.sr.text === "75.0", rows[0].a);
  ok("...eight of spin is a count with no rate", rows[1].a.balls.text === "8" && rows[1].a.sr.held && rows[1].a.sr.word === "insufficient");
  ok("...the other batter faced no spin: nought, none", rows[1].b.balls.text === "0" && rows[1].b.balls.word === "none");
  ok("no bowler's name or id is in what is drawn", !/Khumalo|Steyn|Naidoo/.test(JSON.stringify(rows)), JSON.stringify(rows));
}

group("Nothing kept (D9), no verdict (D3), and only the four reads (D1)");
{
  const src = read("../src/views/compare.jsx");
  const lib = read("../src/lib/compare.js");
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const both = code(src) + code(lib);
  ok("no store is written or read", !/localStorage|sessionStorage|indexedDB|IndexedDB|caches\.|persist\.js|setPref|getPref/.test(both));
  ok("no download, share, export, print or pin", !/download|navigator\.share|\/api\/export|window\.print|clipboard|\bpin\b/i.test(both));
  const reads = new Set([...code(src).matchAll(/use(?:Live|ReadFor)\("(\w+)"/g)].map((m) => m[1]));
  ok("it reads career, career_by_season, matchups and matchup_coverage, and players for a pupil's picker, and nothing else",
     [...reads].sort().join() === "career,career_by_season,matchup_coverage,matchups,players", [...reads].join());
  // REACH-D2 and Kameel's 12 Nov call: the card as before, the team-mate read by name.
  ok("a pupil's team-mate is read naming him: his career and his seasons by playerId, his match-ups by batterId",
     /useReadFor\("career", pupil && ready \? \{ playerId: bId \} : null, nonce\)/.test(code(src))
     && /useReadFor\("career_by_season", pupil && ready \? \{ playerId: bId \} : null, nonce\)/.test(code(src))
     && /useReadFor\("matchups", ready \? \{ batterId: bId \} : null, nonce\)/.test(code(src)));
  ok("...his picker is the roster, never career rows", /teamMates\(rosterRead\.rows, self\)/.test(code(src)));
  ok("no colour of judgement: no green, red, amber or a status tone", !/emerald|rose|amber|T\.status|D\.(sky|indigo)|brand\.(green|lime)/.test(code(src)));
  ok("no verdict words", !/better|worse|winner|\brank(ing|s)?\b|ahead of|behind\b|\bbest\b|outperform/i.test(code(src)));
  ok("no absence words", !/missed|absent|did not play|unavailable|appearances/i.test(code(src)));
  ok("nothing under 12px", ![...src.matchAll(/fontSize:\s*"(\d+)px"/g)].some((m) => Number(m[1]) < 12));
  ok("every control is 44 tall", [...src.matchAll(/<(?:button|select)\b/g)].length > 0 && (src.match(/minHeight: "44px"/g) ?? []).length >= 3);
  ok("each panel carries a source line", ["source-line-compare-batting", "source-line-compare-bowling", "source-line-compare-matchups"].every((t) => src.includes(`testid="${t}"`)));
  ok("it says when it read", /compare-as-at/.test(src) && /asAtWords/.test(src));
  const an = read("../src/views/AnalyticsView.jsx");
  ok("Analytics offers it as a sub-view", /"compare"/.test(an) && /<Compare role=\{role\}\/>/.test(an));
  const pupil = read("../src/views/family/pupil.jsx");
  ok("the pupil's passport draws it with himself as the left column", /<Compare role=\{role\} self=\{\{ id: me\.id/.test(pupil));
  // The family app's files, the pupil's own aside: a parent's screens are these.
  const famFiles = readdirSync(new URL("../src/views/family/", import.meta.url)).filter((f) => /\.jsx?$/.test(f) && f !== "pupil.jsx");
  ok("the parent's app draws none (D11)", famFiles.length > 5 && famFiles.every((f) => !/<Compare\b|compare\.jsx/.test(read(`../src/views/family/${f}`))), famFiles.join());
}

group("Q12: the floor on every child's rate, the count always (EXPERIENCE_PASS, decided 13 Nov)");
{
  const three = childRate(12, 3), eight = childRate(64, 8), at30 = childRate(41.5, 30), none = childRate(null, null), zero = childRate(null, 0);
  ok("three balls: no figure, '3 balls: a guide, not a figure'", three.held && three.text === "3 balls: a guide, not a figure" && three.count === "3 balls", three);
  ok("eight balls: the decided words, word for word", eight.text === "8 balls: a guide, not a figure", eight);
  ok("one ball: singular", childRate(5, 1).text === "1 ball: a guide, not a figure");
  ok("at the floor the figure is drawn as the adapter made it, with its count", !at30.held && at30.text === "41.5" && at30.count === "30 balls", at30);
  ok("over the floor with no rate (never out): a dash, the count still said", childRate(null, 40).text === "—" && childRate(null, 40).count === "40 balls");
  ok("a count the scorebook did not record is said so, never 0", none.held && none.text === "balls not recorded", none);
  ok("no balls at all: the count, and no guide about nothing", zero.held && zero.text === "0 balls", zero);
  ok("the floor is Compare's own, not a copy", /childRate\(value, balls\)[\s\S]*n < COMPARE_FLOOR/.test(read("../src/lib/compare.js")));
  const fam = ["views/family/pupil.jsx", "views/family/cards.jsx", "views/family/captain.jsx", "views/seasontrend.jsx", "lib/seasonTrend.js"];
  // Slice 18: or through lib/figureWords.js rateWords(), the reader's-voice sentences, which stand on the same two.
  ok("every family screen that draws a child's rate draws it through childRate, its average, rateWords or seasonLine", fam.every((f) => /childRate\(|childAverage\(|careerAverage\(|rateWords\(|seasonLine\(/.test(read(`../src/${f}`))), fam.join());
  ok("...and rateWords is the floor's, not a copy", /careerAverage\(row\)[\s\S]*childRate\(row\?\.\[kind\]/.test(read("../src/lib/figureWords.js")));
  // The staff player page (Q12 everywhere): a live row through the floor, on the balls each rate rests on.
  const live = { live: true, avg: 64, sr: 120, econ: 5.5, bowlAvg: 22, ballsFaced: 8, ballsBowled: 60 };
  ok("the staff page: 8 balls faced, the average and strike rate are a guide", rowRate(live, "avg").text === "8 balls: a guide, not a figure"
     && rowRate(live, "sr").held && rowRate(live, "sr").count === "8 balls");
  ok("...his economy rests on 60 balls bowled, drawn with its count", rowRate(live, "econ").text === "5.5" && rowRate(live, "econ").count === "60 balls"
     && rowRate(live, "bowlAvg").text === "22");
  ok("...a scorebook that recorded no balls: the average with its innings and dismissals (Kameel, 16 Nov)",
     rowRate({ live: true, avg: 30, innings: 2, dismissals: 2, ballsFaced: null, inningsWithoutBalls: 2 }, "avg").text === "30.00 · 2 inns, 2 out · balls not recorded");
  ok("...and its strike rate is still held: no denominator", rowRate({ live: true, sr: 90, ballsFaced: null }, "sr").text === "balls not recorded" && rowRate({ live: true, sr: 90, ballsFaced: null }, "sr").held);
  ok("...the demonstration's rows, with no ball count, as they are", rowRate({ avg: 41.2 }, "avg").text === "41.2" && rowRate({}, "econ").text === "—");
  // Rankings (review S5): a held rate ranks nobody, and the screen says how many it left out.
  const boys = [{ live: true, avg: 64, ballsFaced: 1 }, { live: true, avg: 30, ballsFaced: 200 }, { live: true, avg: 22, ballsFaced: 31 }];
  ok("a boy on one ball is not rankable; on thirty-one he is", !rankable(boys[0], "avg") && rankable(boys[2], "avg"));
  ok("...so he cannot top an average chart", boys.filter((p) => rankable(p, "avg")).sort((a, b) => b.avg - a.avg)[0].avg === 30);
  ok("...and the line says so, in the decided words", heldOutLine(boys, "avg") === "1 left out: under 30 balls a rate is a guide, not a figure." && heldOutLine(boys.slice(1), "avg") === null);
  const staff = ["SquadView", "AnalyticsView", "LeagueView", "CompetitionsView", "shared"];
  ok("Squad, Analytics, League, Competitions and the player card draw rates through rowRate", staff.every((f) => /rowRate\(/.test(read(`../src/views/${f}.jsx`))), staff.join());
  ok("...and their average rankings ask rankable first", ["AnalyticsView", "LeagueView", "CompetitionsView"].every((f) => /rankable\(p,"avg"\)/.test(read(`../src/views/${f}.jsx`))));
  ok("ProfilesView draws its rates through rowRate", (read("../src/views/ProfilesView.jsx").match(/rowRate\(p,"(avg|sr|econ)"\)/g) ?? []).length >= 5
     && !/stat\(p\.(avg|sr|econ)\)/.test(read("../src/views/ProfilesView.jsx")));
  ok("...and none draws an average with stat() any more", ["views/family/pupil.jsx", "views/family/captain.jsx"].every((f) => !/avg \{?stat\(|stat\([a-z]+\.(avg|sr|econ|bowlAvg)\)/.test(read(`../src/${f}`))));
}

group("Kameel, 16 Nov: the average where balls are not recorded");
{
  // Balls known: the 30-ball floor stands.
  const known = careerAverage({ avg: 64, innings: 1, dismissals: 1, ballsFaced: 8, inningsWithoutBalls: 0 });
  ok("balls known, under thirty: held, \"8 balls: a guide, not a figure\"", known.held && known.text === "8 balls: a guide, not a figure", known);
  ok("balls known, thirty and over: the figure, with its count", careerAverage({ avg: 41.5, innings: 4, dismissals: 2, ballsFaced: 30 }).text === "41.5"
     && careerAverage({ avg: 41.5, innings: 4, dismissals: 2, ballsFaced: 30 }).count === "30 balls");
  // Balls unknown: the average with its innings and dismissals, and the note.
  const none = careerAverage({ avg: 34, innings: 1, dismissals: 1, ballsFaced: null, inningsWithoutBalls: 1 });
  ok("balls unknown: \"34.00 · 1 inns, 1 out · balls not recorded\", never held", !none.held && none.text === "34.00 · 1 inns, 1 out · balls not recorded", none);
  ok("...with no dismissal, no figure but still its counts", childAverage(null, { innings: 2, dismissals: 0 }).text === "— · 2 inns, 0 out · balls not recorded");
  // Partial: some innings with balls, some without. Under thirty recorded, but not every innings has balls: drawn, not held.
  const part = careerAverage({ avg: 22.5, innings: 3, dismissals: 2, ballsFaced: 12, inningsWithoutBalls: 1 });
  ok("partial (12 balls recorded, 1 innings without): drawn with its counts, not over-held", !part.held && part.text === "22.50 · 3 inns, 2 out · balls not recorded", part);
  ok("...and every innings with balls, 12 of them: held", careerAverage({ avg: 22.5, innings: 3, dismissals: 2, ballsFaced: 12, inningsWithoutBalls: 0 }).held);
  ok("...the strike rate is held when no ball is recorded; where some are, it rests on those balls, under the floor",
     childRate(150, null).held && rowRate({ live: true, sr: 150, ballsFaced: null }, "sr").text === "balls not recorded"
     && rowRate({ live: true, sr: 150, ballsFaced: 12, inningsWithoutBalls: 1 }, "sr").text === "12 balls: a guide, not a figure");
}

console.log(`\n${"─".repeat(52)}\nCOMPARE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

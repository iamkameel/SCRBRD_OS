/**
 * THE MATCH TOLD IN PICTURES (Kameel, 28 Dec 2026): the sums behind the
 * stands, the fall of wickets and a boy's five highest scores, and the words
 * the cards say where a figure is not known.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/stands.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deriveInnings, deriveMatch } from "@scrbrd/scoring";
import { fallOf, nthOf, outsideStands, standsOf, topScores } from "../src/lib/stands.js";
import { extrasOf } from "../src/lib/matchCentre.js";
import { FallStrip, StandsCard, StandsTab } from "../src/views/matchcentre/stands.jsx";
import { TopScoresList, titleFor } from "../src/views/topscores.jsx";
import { buildMatch } from "../src/views/pitchdeck/demo.js";
import { seedInningsCore, seedRng } from "../src/scorer/seed.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d)}` : ""); } };
const html = (/** @type {any} */ el) => renderToStaticMarkup(el);
const words = (/** @type {any} */ el) => html(el).replace(/<style>.*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// ── A log, by hand ──
const squad = (/** @type {string} */ k, n = 11) => Array.from({ length: n }, (_, i) => ({ id: `${k}${i + 1}`, name: `${k.toUpperCase()} Boy ${i + 1}` }));
let id = 0;
const ev = (/** @type {any} */ o) => ({ id: `e${++id}`, innings: 0, ...o });
const start = (more = {}) => ev({ kind: "innings_start", battingTeam: "A", bowlingTeam: "B", squad: squad("a"), bowlingSquad: squad("b"), overs: 20, ...more });
const pair = (/** @type {any} */ o) => ev({ kind: "batters", ...o });
const bowl = (who = "b11") => ev({ kind: "bowler", bowler: who });
const b = (/** @type {number} */ value = 0, more = {}) => ev({ kind: "ball", type: "run", value, ...more });
const W = (more = {}) => b(0, { type: "W", dismissal: "bowled", ...more });

/** The two sums that must hold for any innings scored ball by ball. */
const adds = (/** @type {any} */ inn) => {
  const rows = standsOf(inn);
  return rows.every((r) => r.one.runs + r.two.runs + r.extras === r.runs && r.extras >= 0)
    && rows.reduce((n, r) => n + r.runs, 0) + outsideStands(inn) === inn.runs
    && rows.reduce((n, r) => n + r.one.runs + r.two.runs, 0) + (extrasOf(inn).total ?? 0) === inn.runs
    && outsideStands(inn) >= 0;
};

{ // extras, a swap of ends, a run out, a no-ball, overs changing the strike
  const inn = deriveInnings([start(), pair({ striker: "a1", nonStriker: "a2" }), bowl(),
    b(1), b(4), b(2, { type: "Wd" }), b(4, { type: "Nb" }), b(1, { type: "B" }), b(3, { type: "LB" }), b(1), b(0),
    bowl("b10"), b(1), b(1, { type: "W", dismissal: "run_out", dismissed: "a1" }), pair({ striker: "a3" }), b(6), W()]);
  const [one, two] = standsOf(inn);
  ok("two stands, for the first and second wickets", one.wicket === 1 && two.wicket === 2 && standsOf(inn).length === 2, standsOf(inn));
  ok("each batter's share, wides and byes in neither", one.one.runs === 2 && one.two.runs === 10 && one.runs === 20 && two.one.runs === 0 && two.two.runs === 6, [one, two]);
  ok("the stand's extras are the innings' (3 + 1 + 1 + 3)", one.extras === 8, one);
  ok("the shares and the extras add to the stand, and the stands to the total", adds(inn), { rows: standsOf(inn), runs: inn.runs });
  ok("the senior man is on the left, whoever was facing", one.one.name === "A Boy 1" && one.two.name === "A Boy 2" && two.one.name === "A Boy 2", [one, two]);
}
{ // retired hurt and back
  const log = [start(), pair({ striker: "a1", nonStriker: "a2" }), bowl(), b(4), b(1), b(2),
    ev({ kind: "retire", batter: "a1", reason: "hurt" }), pair(({ striker: null, nonStriker: null }))];
  const gone = deriveInnings(log.slice(0, -1));
  ok("he retires: the stand is for the first wicket still, and says who left it", standsOf(gone).length === 1 && standsOf(gone)[0].wicket === 1 && standsOf(gone)[0].retired === "A Boy 1", standsOf(gone));
  const end = gone.striker == null ? "striker" : "nonStriker";
  const more = [pair({ [end]: "a3" }), b(1), b(6), W({ dismissed: "a2" })];
  const mid = deriveInnings([...log.slice(0, -1), ...more]);
  const back = mid.striker == null ? "striker" : "nonStriker";
  const inn = deriveInnings([...log.slice(0, -1), ...more, pair({ [back]: "a1" }), b(4), bowl("b9"), b(4), b(1)]);
  const rows = standsOf(inn);
  ok("three stands: 1st, 1st, 2nd", rows.map((r) => r.wicket).join() === "1,1,2", rows);
  ok("back in, only the runs of this stand are his share", rows[2].one.name === "A Boy 1" && rows[0].one.runs + rows[2].one.runs === inn.batsmen[0].runs && rows[2].one.runs + rows[2].two.runs === rows[2].runs, rows);
  ok("the last is still together", rows[2].open && rows[2].unbroken && rows[2].retired === null);
  ok("the sums hold", adds(inn));
  ok("the card says who retired, and never why", /ended when A Boy 1 retired/.test(words(h(StandsCard, { inn }))) && !/hurt/i.test(words(h(StandsCard, { inn }))));
}
{ // retired out, then back with the captain's consent: his wicket is taken back
  const base = [start(), pair({ striker: "a1", nonStriker: "a2" }), bowl(), b(4), ev({ kind: "retire", type: "W", batter: "a1", reason: "out" }),
    pair({ striker: "a3" }), b(2), W()];
  const inn = deriveInnings([...base, pair({ striker: "a1", captainConsent: true }), b(3)]);
  ok("with his wicket taken back, the stands count the wickets that stand", standsOf(inn).map((r) => r.wicket).join() === "1,1,2" && inn.wickets === 1, standsOf(inn));
  ok("...and his is one he retired from", standsOf(inn)[0].retired === "A Boy 1" && adds(inn));
}
{ // one ball, nought for nought, penalty runs, an innings over
  const none = deriveInnings([start(), pair({ striker: "a1", nonStriker: "a2" })]);
  ok("0 for 0, no ball: no stand, and a sentence", standsOf(none).length === 0 && /No partnership yet/.test(words(h(StandsCard, { inn: none }))));
  ok("...and no wicket", /No wicket has fallen/.test(words(h(FallStrip, { inn: none }))));
  const duck = deriveInnings([start(), pair({ striker: "a1", nonStriker: "a2" }), bowl(), W()]);
  const said = words(h(StandsCard, { inn: duck }));
  ok("out first ball: a stand of 0 off 1 ball, and nothing called the most", /No stand has added a run yet/.test(said) && /1 ball /.test(said) && !/1 balls/.test(said), said);
  const pen = deriveInnings([start(), pair({ striker: "a1", nonStriker: "a2" }), bowl(), b(1), b(0), W(), ev({ kind: "penalty", side: "batting", runs: 5, reason: "other" }), pair({ striker: "a3" }), b(2)]);
  ok("penalty runs between two pairs are in the total and in no stand", pen.extras.penalty !== 5 || (outsideStands(pen) === 5 && adds(pen) && /5 penalty runs are in the total and in no stand/.test(words(h(StandsCard, { inn: pen })))), [pen.runs, outsideStands(pen)]);
  ok("...and the log did award them", pen.extras.penalty === 5, pen.extras);
}
{ // hard ones, invented: four hundred random innings
  const r = seedRng("stands");
  let bad = 0, balls = 0;
  for (let k = 0; k < 400; k++) {
    const log = [start({ overs: 5 })]; let next = 3;
    log.push(pair({ striker: "a1", nonStriker: "a2" }));
    const hurt = [];
    for (let i = 0; i < 60; i++) {
      const inn = deriveInnings(log);
      if (inn.complete) break;
      if (inn.striker == null || inn.nonStriker == null) {
        const who = hurt.length && r() < .4 ? hurt.pop() : next <= 11 ? `a${next++}` : hurt.pop();
        if (!who) break;
        log.push(pair(inn.striker == null ? { striker: who } : { nonStriker: who })); continue;
      }
      if (inn.bowler == null) log.push(bowl(`b${11 - (Math.floor(inn.balls / 6) % 4)}`));
      const x = r(), v = Math.floor(r() * 7);
      balls++;
      if (x < .06) { hurt.push(inn.striker); log.push(ev({ kind: "retire", batter: inn.striker, reason: "hurt" })); }
      else if (x < .1) log.push(ev({ kind: "penalty", side: "batting", runs: 5, reason: "other" }));
      else log.push(x < .2 ? W() : x < .25 ? b(v % 3, { type: "W", dismissal: "run_out", dismissed: r() < .5 ? inn.striker : inn.nonStriker })
        : x < .33 ? b(v % 3, { type: "Wd" }) : x < .41 ? b(v, { type: "Nb" }) : x < .47 ? b(v % 5, { type: "B" }) : x < .53 ? b(v % 5, { type: "LB" }) : b(v));
    }
    if (!adds(deriveInnings(log))) bad++;
  }
  ok(`400 invented innings (${balls} events): the shares, the extras, the stands and the total always add`, bad === 0 && balls > 5000, { bad, balls });
}
{ // the sample matches people see signed out
  const demo = buildMatch();
  const innings = demo.innings ?? deriveMatch(demo.events ?? demo).innings;
  ok("the pitch's match adds up, both innings", innings.filter(Boolean).length === 2 && innings.filter(Boolean).every(adds));
  const names = (/** @type {string} */ k) => squad(k).map((p) => p.name);
  const seeded = ["m1", "m2", "m3"].map((k) => seedInningsCore(seedRng(k), { team1: "A", team2: "B", runs: 154, wickets: 6, balls: 118, squad1: names("a"), squad2: names("b"), complete: true }));
  ok("the demonstration's innings add up, and end with an unbroken stand", seeded.every((i) => adds(i) && standsOf(i).length === 7 && standsOf(i).at(-1)?.unbroken && !standsOf(i).at(-1)?.open), seeded.map((i) => [standsOf(i).length, outsideStands(i)]));
}

// ── The fall of wickets ──
{
  const inn = { wickets: 2, sideSize: 11, runs: 50, fow: [{ runs: 7, wickets: 1, batsman: "A Boy 1", overs: "1.2" }, { runs: 43, wickets: 2, batsman: "A Boy 3", overs: "5.5" }] };
  ok("ten places, two of them filled", fallOf(inn).length === 10 && fallOf(inn).filter(Boolean).length === 2);
  ok("nine boys have eight wickets to lose; a super over two", fallOf({ ...inn, sideSize: 9 }).length === 8 && fallOf({ fow: [], superOver: 1 }).length === 2);
  const out = html(h(FallStrip, { inn }));
  ok("each place is named by its score and over; who is out waits for a tap", out.includes('aria-label="2nd wicket: 43 for 2, 5.5 overs"') && !out.includes("A Boy 3"), out.slice(0, 200));
  const book = { summarised: {}, wickets: 3, runs: 90, balls: 60, sideSize: 11, batsmen: [], partnerships: [], curPartner: { runs: 0, balls: 0, bat1: null, bat2: null }, extras: {}, fow: [] };
  ok("a scorebook with no fall of wickets says so", /The scorebook says 3 wickets fell, but not when/.test(words(h(FallStrip, { inn: book }))));
  ok("...and its stands are not known, never drawn", /came from the scorebook/.test(words(h(StandsCard, { inn: book }))) && !/<ol/.test(html(h(StandsCard, { inn: book }))));
  const half = { ...book, fow: [{ runs: null, wickets: 1, batsman: "A Boy 1", overs: null }] };
  ok("a score or an over it left out reads as not recorded", html(h(FallStrip, { inn: half })).includes("1st wicket: score not recorded, over not recorded"));
}
ok("1st, 2nd, 3rd, 4th, 10th, 11th", [1, 2, 3, 4, 10, 11].map(nthOf).join() === "1st,2nd,3rd,4th,10th,11th");
{ // a super over has its own card, apart
  const mk = (/** @type {number} */ i, more = {}) => [start({ innings: i, ...more }), pair({ innings: i, striker: "a1", nonStriker: "a2" }), ev({ innings: i, kind: "bowler", bowler: "b1" }), b(4, { innings: i })];
  const innings = deriveMatch([...mk(0), ...mk(1), ...mk(2, { superOver: 1 }), ...mk(3, { superOver: 1 })]).innings;
  const match = { homeTeam: "A", awayTeam: "B", homeLabel: "A", awayLabel: "B" };
  const out = html(h(StandsTab, { match, innings, inningsSel: 0, setInningsSel: () => {} }));
  ok("the match's innings, then the super over's two by name", (out.match(/data-testid="mc-stands"/g) ?? []).length === 1 && (out.match(/data-testid="mc-stands-super"/g) ?? []).length === 2 && /Super over 1/.test(out));
}

// ── A boy's five highest ──
{
  const row = (/** @type {string} */ m, /** @type {number} */ runs, out = true, startsAt = "2026-10-01T08:00:00Z", more = {}) => ({ matchId: m, innings: 0, runs, out, startsAt, ballsFaced: 30, schoolId: "s1", team: "1XI", ...more });
  const rows = [row("a", 12), row("b", 50), row("c", 50, false), row("d", 7), row("e", 31), row("f", 88), row("g", 3, false)];
  const five = (/** @type {string[]} */ live = [], extra = rows) => topScores(extra, new Set(live));
  ok("runs first, 50* before 50, five of them", five().five.map((r) => `${r.runs}${r.out ? "" : "*"}`).join() === "88,50*,50,31,12" && five().under === null, five());
  ok("he is batting on 3: under the five until it earns a place", five(["g"]).under?.matchId === "g" && five(["g"]).five.length === 5);
  const passed = rows.map((r) => (r.matchId === "g" ? { ...r, runs: 32 } : r));
  ok("he passes 31: This match is fourth, and nothing is under", five(["g"], passed).five.map((r) => r.matchId).join() === "f,c,b,g,e" && five(["g"], passed).under === null);
  ok("out in a match still on: an innings like any other", five(["f"]).five[0].now === false);
  ok("fewer than five: what there is, and no word of a top", titleFor(3) === "Scores so far" && titleFor(5) === "Top five scores" && topScores(rows.slice(0, 3), new Set()).five.length === 3);
  const fixture = () => ({ id: "x", schoolId: "s1", homeTeam: "1XI", awayTeam: "Michaelhouse 1st XI", awayLabel: null, venue: "The Oval" });
  const out = words(h(TopScoresList, { five: topScores([row("g", 41, false, undefined, { ballsFaced: 1 }), row("k", 9, true, undefined, { ballsFaced: null })], new Set(["g"])).five, fixture }));
  ok("the row: score, not out said, This match, against, balls, ground, day", /41 \* not out This match, v Michaelhouse 1st XI 1 ball · The Oval · 1 Oct 2026/.test(out), out);
  ok("balls the scorebook left out are not nought", /balls not recorded/.test(out) && !/\b(best|highest|lowest|rank|worst|first|last)\b/i.test(out), out);
}

console.log(`STANDS SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

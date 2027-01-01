// The ground display's rotation and panels (SCRBRD-133 G1, §2.2–2.4, D9):
// apps/web/src/display/rotation.js with a hand-held clock, and
// apps/web/src/display/data.js over logs built with @scrbrd/scoring's own
// constructors. tools/smoke-browser-display.mjs walks the same rules on a
// real display at three sizes.
import { deriveMatch, inningsStart, batters, bowler, ball, penalty, playStopped, sealInnings, deriveInnings, BALL_TYPE } from "@scrbrd/scoring";
import { CYCLE, DWELL_MS, FOW_MS, interruptRotation, nextAvailable, pageAt, startRotation, stepRotation } from "../src/display/rotation.js";
import {
  availablePanels, displayState, partnershipPanel, overRows, bowlingPanel, fallOfWicket, breakPanel, resultPanel, stoppedPanel,
  pretossPanel, displaySettings, displayUrl, DAYLIGHT_DIM, areasPanel, builtRows, fellRows, holdPages, sideSectors, summaryPanel,
} from "../src/display/data.js";
import { T, contrast } from "../src/design/tokens.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c || !d ? "" : `\n    ${typeof d === "string" ? d : JSON.stringify(d)}`}`); if (c) pass++; else fail++; };

/** Step a rotation through `ticks` of `ms` each; the panels it showed, in order, without repeats. */
function run(state, { from, ms = 250, ticks, available, hold = null, dwellMs = DWELL_MS.normal, paused = false }) {
  let s = state, now = from;
  const seen = [];
  for (let i = 0; i < ticks; i++) {
    now += ms;
    const r = stepRotation(s, { now, available, hold, dwellMs, paused });
    s = r.state;
    if (seen[seen.length - 1] !== r.panel) seen.push(r.panel);
  }
  return { state: s, now, seen };
}
// G1's three panels, the worm (G2) not yet drawable: before an over is
// complete it has nothing, and is skipped like any empty panel. Section A2
// below runs the whole cycle with the worm in it.
const ALL = new Set(["partnership", "overs", "bowling"]);

console.log("A. The cycle and its dwell");
ok("the cycle is the worm (G2), the partnership, the over story and bowling, in §2.2's order", CYCLE.join() === "worm,partnership,overs,bowling");
ok("Normal is 12 s a panel, Long 24 s", DWELL_MS.normal === 12_000 && DWELL_MS.long === 24_000);
{
  let s = startRotation(0);
  let r = stepRotation(s, { now: 0, available: ALL });
  ok("the first step shows the first panel", r.panel === "partnership");
  s = r.state;
  r = stepRotation(s, { now: 11_999, available: ALL });
  ok("...still at 11.999 s", r.panel === "partnership");
  r = stepRotation(r.state, { now: 12_000, available: ALL });
  ok("...and the over story at 12 s", r.panel === "overs");
  const long = run(startRotation(0), { from: 0, ms: 1000, ticks: 60, available: ALL, dwellMs: DWELL_MS.long });
  ok("Long: three panels in a minute, not five", long.seen.join() === "partnership,overs,bowling", long.seen.join());
  const normal = run(startRotation(0), { from: 0, ms: 1000, ticks: 60, available: ALL });
  ok("Normal: five turns in a minute, wrapping round", normal.seen.join() === "partnership,overs,bowling,partnership,overs", normal.seen.join());
}

console.log("\nA2. With the worm (G2): it heads the cycle once an over is complete");
{
  const all = new Set(CYCLE);
  const r = run(startRotation(0), { from: 0, ms: 1000, ticks: 60, available: all });
  ok("Normal, the worm in: five turns in a minute, the worm first and again after bowling", r.seen.join() === "worm,partnership,overs,bowling,worm", r.seen.join());
}

console.log("\nB. A panel with nothing to show is skipped");
{
  const noPair = new Set(["overs", "bowling"]);
  const r = run(startRotation(0), { from: 0, ms: 1000, ticks: 72, available: noPair });
  ok("no pair in: the partnership never shows", !r.seen.includes("partnership") && r.seen.join() === "overs,bowling,overs,bowling,overs,bowling", r.seen.join());
  ok("nextAvailable wraps and skips", nextAvailable(3, noPair) === 2 && nextAvailable(1, new Set(["partnership"])) === 1 && nextAvailable(0, new Set()) === -1);
  // A panel that empties while it is up gives way at once.
  let s = stepRotation(startRotation(0), { now: 0, available: ALL }).state;
  const gone = stepRotation(s, { now: 3_000, available: noPair });
  ok("the partnership empties mid-turn (a wicket): the over story at once, not at 12 s", gone.panel === "overs" && gone.state.elapsed === 0);
  const none = stepRotation(startRotation(0), { now: 0, available: new Set() });
  ok("nothing to show: no panel, never an empty one", none.panel === null);
  s = none.state;
  const later = stepRotation(s, { now: 500, available: new Set(["bowling"]) });
  ok("...and the first panel that has something, as soon as it has", later.panel === "bowling");
}

console.log("\nC. A wicket interrupts, and the cycle resumes where it was");
{
  // Bowling is up, 5 s into its 12.
  let s = stepRotation(startRotation(0), { now: 0, available: ALL }).state;
  s = run(s, { from: 0, ms: 1000, ticks: 24, available: ALL }).state;     // partnership 0–12 s, overs 12–24 s → bowling at 24 s
  let r = stepRotation(s, { now: 29_000, available: ALL });
  ok("bowling is up, 5 s in", r.panel === "bowling" && r.state.elapsed === 5_000, JSON.stringify(r.state));
  s = interruptRotation(r.state, "fow", 29_000);
  r = stepRotation(s, { now: 29_250, available: new Set(["overs", "bowling"]) });
  ok("the wicket: the fall of the wicket at once", r.panel === "fow");
  const during = run(r.state, { from: 29_250, ms: 250, ticks: 30, available: new Set(["overs", "bowling"]) });
  ok(`...for ${FOW_MS / 1000} s, and nothing else under it`, during.seen.join() === "fow" && FOW_MS === 8_000, during.seen.join());
  r = stepRotation(during.state, { now: 37_000, available: new Set(["overs", "bowling"]) });
  ok("then BOWLING again — where it was, not the start of the cycle", r.panel === "bowling", r.panel);
  ok("...with the 7 s it had left (its clock stood still under the card)", r.state.elapsed === 5_000, String(r.state.elapsed));
  r = stepRotation(r.state, { now: 43_999, available: new Set(["overs", "bowling"]) });
  ok("...so it goes at 44 s, not 49 or 37", r.panel === "bowling");
  r = stepRotation(r.state, { now: 44_000, available: new Set(["overs", "bowling"]) });
  ok("...to the over story, skipping the partnership (no pair since the wicket)", r.panel === "overs");
}

console.log("\nD. The break, the result, a stop and the pre-toss facts hold");
{
  let s = stepRotation(startRotation(0), { now: 0, available: ALL }).state;
  s = stepRotation(s, { now: 6_000, available: ALL }).state;                // partnership, 6 s in
  const held = run(s, { from: 6_000, ms: 1000, ticks: 120, available: ALL, hold: "break" });
  ok("a hold shows itself for two minutes, through ten dwells", held.seen.join() === "break", held.seen.join());
  const after = stepRotation(held.state, { now: 126_250, available: ALL });
  ok("...and when it lifts the cycle goes on where it was: the partnership, 6 s in (and the quarter second since)",
     after.panel === "partnership" && after.state.elapsed === 6_250, JSON.stringify(after.state));
  for (const h of ["result", "stopped", "pretoss"]) {
    const x = run(s, { from: 6_000, ms: 1000, ticks: 60, available: ALL, hold: h });
    ok(`"${h}" holds`, x.seen.join() === h);
  }
  const both = stepRotation(interruptRotation(s, "fow", 6_000), { now: 6_100, available: ALL, hold: "result" });
  ok("a hold outranks an interrupt", both.panel === "result");
}

console.log("\nE. Paused (the signed-in big screen's Space)");
{
  let s = stepRotation(startRotation(0), { now: 0, available: ALL }).state;
  const p = run(s, { from: 0, ms: 1000, ticks: 60, available: ALL, paused: true });
  ok("paused: one panel for a minute", p.seen.join() === "partnership");
  const go = run(p.state, { from: 60_000, ms: 1000, ticks: 12, available: ALL });
  ok("...and its full dwell when it resumes", go.seen.join() === "partnership,overs", go.seen.join());
}

// ── The panels, over built logs ──

const HOME = { id: "m1", homeTeam: "1XI", homeLabel: "Hilton College 1XI", awayTeam: "Kearsney College 1XI", awayLabel: null,
  venue: "Gordon Sherwood Oval", startsAt: "2026-10-03T08:00:00Z", status: "live", overs: 5, format: "T5" };
const squad = (p, n = 11) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i + 1}`, name: `${p.toUpperCase()} Player${i + 1}` }));
const H = squad("h"), K = squad("k");
let seq = 0;
const at = (inn) => (ev) => ({ ...ev, innings: inn, id: `ev${++seq}`, clientTs: Date.parse("2026-10-03T08:00:00Z") + seq * 30_000 });
const A = at(0), B = at(1);
const head0 = [A(inningsStart({ battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI",
  squad: H, bowlingSquad: K, overs: 5 })), A(batters({ striker: "h1", nonStriker: "h2" })), A(bowler({ bowler: "k1" }))];
// Over 1: 1 4 · W(h1) — then h3 in — 2 wd — six balls with the wide: 1,4,0,W,2,wd,(6th legal) 1
const over1 = [A(ball({ value: 1 })), A(ball({ value: 4 })), A(ball({ value: 0 })), A(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }))];
const newBat = [A(batters({ striker: "h3" }))];
const over1b = [A(ball({ value: 2 })), A(ball({ type: BALL_TYPE.WIDE, value: 0 })), A(ball({ value: 1 }))];
const over2 = [A(bowler({ bowler: "k2" })), A(penalty({ runs: 5, toBattingTeam: true, reason: "helmet_struck" })),
  ...Array.from({ length: 6 }, () => A(ball({ value: 0 })))];

console.log("\nF. What the display draws");
{
  const log = [...head0, ...over1];
  const m = deriveMatch(log, {});
  const st = displayState({ match: HOME, innings: m.innings });
  ok("before the next batter: no pair, so no partnership panel", !st.available.has("partnership") && st.available.has("bowling") && !st.available.has("overs"),
     [...st.available].join());
  const fow = fallOfWicket(st.inn);
  ok("the fall of the wicket: his label, his score, how, the score at the fall, the stand",
     fow.batter.name === "H Player2" && fow.batter.runs === 4 && fow.batter.balls === 3 && fow.batter.how === "b K Player1" && fow.score === "5/1"
       && fow.stand?.runs === 5 && fow.stand.names === "H Player1 and H Player2",
     JSON.stringify(fow));
  ok("...and no new batter named before he is in", fow.next === null);
  const in3 = deriveMatch([...log, ...newBat], {}).innings[0];
  ok("...then the new batter's label once he is", fallOfWicket(in3).next === "H Player3", JSON.stringify(fallOfWicket(in3)));

  const full = deriveMatch([...log, ...newBat, ...over1b, ...over2], {});
  const inn = full.innings[0];
  const st2 = displayState({ match: HOME, innings: full.innings });
  ok("two overs bowled, a pair in: every panel of the cycle has something", ["partnership", "overs", "bowling"].every((p) => st2.available.has(p)));
  const rows = overRows(inn, { events: [...log, ...newBat, ...over1b, ...over2], fold: {}, n: 0 });
  ok("the over story: newest first, two rows", rows.length === 2 && rows[0].over === 2 && rows[1].over === 1, JSON.stringify(rows));
  ok("over 1: its bowler, its chips as the Board draws them, 9 · 1W, and 9/1 after it",
     rows[1].bowler === "K Player1" && rows[1].chips.join(" ") === "1 4 · W 2 wd 1" && rows[1].figure === "9 · 1W" && rows[1].score === "9/1",
     JSON.stringify(rows[1]));
  ok("over 2: a maiden says M — and the score after it carries the five penalty runs the balls never did (14/1)",
     rows[0].figure === "M" && rows[0].score === "14/1" && inn.runs === 14, JSON.stringify(rows[0]));
  const p = partnershipPanel(inn);
  ok("the partnership: the pair by label, the stand's runs, each one's share off the bat",
     p.batters.map((b) => `${b.name} ${b.runs} (${b.balls})`).join() === "H Player1 0 (0),H Player3 3 (8)" && p.wicket === 2 && p.runs === 9,
     JSON.stringify(p));
  ok("...the stand's extras are the rest (the wide and the five penalty runs)", p.extras === 6, String(p.extras));
  ok("...and the first stand, ended at the first wicket", p.earlier.length === 1 && p.earlier[0].runs === 5 && p.earlier[0].wicket === 1);
  const b = bowlingPanel(inn);
  ok("bowling: one table, in the order they came on, each with his figures and economy",
     b.bowlers.map((x) => `${x.name} ${x.overs}-${x.maidens}-${x.runs}-${x.wickets} ${x.economy}`).join() === "K Player1 1.0-0-9-1 9.00,K Player2 1.0-1-0-0 0.00", JSON.stringify(b));
  ok("...between overs nobody is bowling, and nobody is lit", inn.bowler == null && !b.bowlers.some((x) => x.now));
  const on = bowlingPanel({ ...inn, bowler: "k1" }).bowlers;
  ok("...the one bowling now is lit, and only he; not once the innings is over", on.map((x) => x.now).join() === "true,false" && !bowlingPanel({ ...inn, bowler: "k1", complete: true }).bowlers.some((x) => x.now));
  ok("...a bowler just named, before his first ball, is in the table, last", bowlingPanel({ ...inn, bowler: "k9", bowlers: [...inn.bowlers, { id: "k9", name: "K Player9", balls: 0, runs: 0, wickets: 0 }] })
     .bowlers.map((x) => `${x.name}${x.now ? " now" : ""}`).join() === "K Player1,K Player2,K Player9 now");
  ok("...and before a ball is bowled there is no table", bowlingPanel({ bowler: "k1", bowlers: [{ id: "k1", name: "K Player1", balls: 0, runs: 0, wickets: 0 }] }) === null);
}

console.log("\nG. What holds");
{
  const pre = displayState({ match: { ...HOME, status: "upcoming" }, innings: [] });
  ok("nothing played: the pre-toss facts hold", pre.hold === "pretoss" && pre.available.size === 0);
  const pt = pretossPanel({ ...HOME, status: "upcoming" });
  ok("...the sides, the ground, the start and the format", pt.sides === "Hilton College 1XI v Kearsney College 1XI"
     && pt.rows.map(([k]) => k).join() === "Ground,Start,Format" && /10:00/.test(pt.rows[1][1]), JSON.stringify(pt));

  const first = [...head0, ...Array.from({ length: 30 }, () => A(ball({ value: 1 })))];
  const sealed = deriveInnings(first);
  const brk = deriveMatch([...first, A(sealInnings(sealed, "overs"))], {});
  const sb = displayState({ match: HOME, innings: brk.innings });
  ok("the first innings over, the second not begun: the break holds", sb.hold === "break", sb.hold);
  const bp = breakPanel(HOME, sb.played);
  ok("...the chase's target in words, and the first innings' four facts",
     bp.words === "Kearsney College 1XI need 31 to win from 5 overs" && bp.facts.topScorers.length > 0, JSON.stringify(bp).slice(0, 300));

  // TV_GRAPHICS §10 (27 Dec 2026): the break says how the innings was built and how its wickets fell.
  // Five overs: the opening overs 1-2, the middle 3-4, the last over 5 (phases.mjs). Thirty singles: 12, 12 and 6.
  ok("...how it was built: opening, middle and last overs, each with its overs, runs, wickets and rate",
     bp.built.map((x) => `${x.label} ${x.overs}: ${x.runs}/${x.wickets} at ${x.rate}`).join(" | ") === "Opening overs 1-2: 12/0 at 6.00 | Middle overs 3-4: 12/0 at 6.00 | Last overs 5: 6/0 at 6.00",
     bp.built);
  ok("...a declaration match has no such parts, nor an innings known only by its figures", builtRows({ ...HOME, format: "Two-Day" }, sb.played[0]).length === 0
     && builtRows(HOME, { ...sb.played[0], ballLog: [] }).length === 0);
  ok("...no wicket fell: ten places, every one empty; and no page for them", bp.fell.length === 10 && bp.fell.every((f) => f === null)
     && holdPages("break", { match: HOME, played: sb.played }).join() === "break,summary,logo");
  {
    // Two wickets: bowled at 0.2 on 1, run out at 1.1 on 5; a side of eleven has ten places.
    const w = [...head0, A(ball({ value: 1 })), A(ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" })), A(batters({ striker: "h3" })), ...[4, 0, 0, 0].map((v) => A(ball({ value: v }))),
      A(bowler({ bowler: "k2" })), A(ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
    const wi = deriveInnings(w), fell = fellRows(wi);
    ok("how the wickets fell: all of them, by over, with the score and the batter's own runs; the rest still standing",
       fell.length === 10 && fell.slice(0, 2).map((f) => `${f.wicket} ${f.score} ${f.overs} ${f.name} ${f.runs}`).join(" | ") === "1 1/1 0.2 H Player2 0 | 2 5/2 1.1 H Player1 1"
       && fell.slice(2).every((f) => f === null), fell.slice(0, 3));
    ok("...two batters shown by position (a public page): no runs are guessed for either", fellRows({ ...wi, fow: wi.fow.map((f) => ({ ...f, batsman: "Batter" })),
      batsmen: wi.batsmen.map((b) => ({ ...b, name: "Batter" })) }).slice(0, 2).every((f) => f.name === "Batter" && f.runs === null));
    ok("...and the break has a page for them", holdPages("break", { match: HOME, played: [{ ...wi, complete: true }] }).join() === "break,fell,summary,logo");
  }
  ok("a hold's pages take a dwell each, in order, and come round again", [0, 11_999, 12_000, 24_000, 36_000].map((t) => pageAt(t, 3)).join() === "0,0,1,2,0"
     && pageAt(50_000, 1) === 0 && pageAt(3000, 2, 1000) === 1);

  const chase = [B(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
    squad: K, bowlingSquad: H, overs: 5, target: 31 })), B(batters({ striker: "k1", nonStriker: "k2" })), B(bowler({ bowler: "h1" })),
  ...Array.from({ length: 6 }, () => B(ball({ value: 6 })))];
  const won = deriveMatch([...first, A(sealInnings(sealed, "overs")), ...chase], {});
  const sr = displayState({ match: HOME, innings: won.innings, settled: !!won.result });
  ok("the chase reaches 36: the result holds", !!won.result && sr.hold === "result");
  const rp = resultPanel(HOME, sr.played, "Kearsney College 1XI won by 10 wickets");
  ok("...its words and both innings' lines", rp.words === "Kearsney College 1XI won by 10 wickets"
     && rp.lines.join(" | ") === "Hilton College 1XI 30/0 (5) | Kearsney College 1XI 36/0 (1)", rp.lines.join(" | "));
  // THE MATCH SUMMARY (TV_GRAPHICS §10): both innings, four best batters beside four best bowlers, one line.
  const sm = summaryPanel(HOME, sr.played, { words: rp.words });
  ok("the match summary: both innings, each side and its total", sm.innings.map((x) => `${x.side} ${x.total} (${x.overs})`).join(" | ") === "Hilton College 1XI 30/0 (5) | Kearsney College 1XI 36/0 (1)", sm.innings);
  ok("...batters by runs, not out starred; bowlers by wickets then fewest runs; four and four at most",
     sm.innings[0].batters.map((b) => `${b.name} ${b.runs}${b.notOut ? "*" : ""} (${b.balls})`).join() === "H Player1 15* (15),H Player2 15* (15)"
     && sm.innings[0].bowlers.map((b) => `${b.name} ${b.wickets}/${b.runs} (${b.overs})`).join() === "K Player1 0/6 (1.0)"
     && sm.innings.every((x) => x.batters.length <= 4 && x.bowlers.length <= 4), sm.innings[0]);
  ok("...and one line on the state of the match: the result's words", sm.line === "Kearsney College 1XI won by 10 wickets");
  ok("...at the break, with one innings: the target in the break's words", summaryPanel(HOME, sb.played).line === "Kearsney College 1XI need 31 to win from 5 overs" && summaryPanel(HOME, sb.played).innings.length === 1);
  ok("...in play: how the match stands on the Board", summaryPanel(HOME, sr.played, { state: "Need 4 off 12" }).line === "Need 4 off 12" && summaryPanel(HOME, []) === null);
  {
    const many = { ...sr.played[0], batsmen: [10, 40, 40, 7, 0, 22].map((runs, i) => ({ id: `h${i}`, name: `H Player${i}`, runs, balls: i === 2 ? 30 : 20, status: i === 1 ? "out" : "not out" })),
      bowlers: [[1, 30], [3, 20], [3, 12], [0, 5], [2, 40]].map(([wickets, runs], i) => ({ id: `k${i}`, name: `K Player${i}`, wickets, runs, balls: 12 })) };
    const top = summaryPanel(HOME, [many]).innings[0];
    ok("...six batters and five bowlers: the four best of each, a tie on runs to the fewer balls",
       top.batters.map((b) => `${b.name} ${b.runs}${b.notOut ? "*" : ""}`).join() === "H Player1 40,H Player2 40*,H Player5 22*,H Player0 10*"
       && top.bowlers.map((b) => `${b.name} ${b.wickets}/${b.runs}`).join() === "K Player2 3/12,K Player1 3/20,K Player4 2/40,K Player0 1/30", top);
  }
  // THE WHOLE SIDE'S RUNS BY AREA (L7): the side's sum, never one pupil's.
  {
    const placed = deriveMatch([...head0, A(ball({ value: 4, seg: 8 })), A(ball({ value: 1, seg: 8 })), A(ball({ value: 2, seg: 3 })), A(ball({ value: 0, seg: 5 })),
      A(ball({ type: BALL_TYPE.WIDE, value: 1, seg: 2 })), A(ball({ value: 3 }))], {}).innings;
    const sec = sideSectors(placed);
    ok("the side's runs by area, as public_shot_sectors() sums them: scoring shots off the bat with a place, by sector",
       JSON.stringify(sec) === JSON.stringify([{ innings: 0, sector: 3, shots: 1, runs: 2 }, { innings: 0, sector: 8, shots: 2, runs: 5 }]), sec);
    const ap = areasPanel(HOME, placed, sec);
    ok("...one wheel a side: each sector's share of the most, and the count in words", ap.sides.length === 1 && ap.sides[0].side === "Hilton College 1XI"
       && ap.sides[0].share[8] === 1 && ap.sides[0].share[3] === 0.4 && ap.sides[0].share.filter((v) => v > 0).length === 2
       && ap.sides[0].words === "7 runs from 3 scoring shots with a place", ap.sides[0]);
    ok("...keyed to no batter and no bowler", !/"(id|name|strikerId|bowlerId|batter)"/.test(JSON.stringify([sec, ap])));
    const over = areasPanel(HOME, placed, sec.map((s) => ({ ...s, runs: null })));
    ok("...once it is over, shaded and said by how many shots, and no runs (db/262)", Math.max(...over.sides[0].share) === 1 && /^\d+ scoring shots? with a place$/.test(over.sides[0].words), over.sides[0].words);
    ok("...a side's chart that is held is no page", areasPanel(HOME, placed, [{ innings: 0, sector: null, shots: null, runs: null }]) === null);
    ok("...no place recorded: no page", areasPanel(HOME, sr.played, []) === null && areasPanel(HOME, sr.played, null) === null
       && holdPages("result", { match: HOME, played: sr.played, sectors: [] }).join() === "result,summary"
       && holdPages("result", { match: HOME, played: placed, sectors: sec }).join() === "result,summary,areas");
    ok("...the pre-toss facts take turns with the logo", holdPages("pretoss", { match: HOME, played: [] }).join() === "pretoss,logo");
    ok("...a stop has the one page, no hold none: the logo never stands where play may go on", holdPages("stopped", { match: HOME, played: [] }).join() === "stopped" && holdPages(null, { match: HOME, played: [] }).length === 0);
  }
  const live = displayState({ match: HOME, innings: deriveMatch([...first, A(sealInnings(sealed, "overs")), ...chase.slice(0, 5)], {}).innings });
  ok("the chase under way: no hold, the Board on the chase", live.hold === null && live.index === 1 && live.target === 31);

  const rain = deriveMatch([...head0, A(ball({ value: 1 })), A(ball({ value: 2 })), A(playStopped({ reason: "rain", at: Date.parse("2026-10-03T12:32:00Z") }))], {});
  const ss = displayState({ match: HOME, innings: rain.innings });
  ok("play stopped: the stop holds", ss.hold === "stopped");
  ok("...in words: \"Play stopped (rain) at 0.2 ov, 3/0, 14:32\" (Johannesburg)", stoppedPanel(ss.inn).words === "Play stopped (rain) at 0.2 ov, 3/0, 14:32",
     stoppedPanel(ss.inn).words);
  ok("a stop's words say rain or light and nothing about a boy", !/hurt|injur|ill/i.test(stoppedPanel(ss.inn).words));
}

console.log("\nH. The settings in the URL (D14)");
{
  ok("nothing asked: Floodlit, Normal, motion on", JSON.stringify(displaySettings("")) === JSON.stringify({ theme: "floodlit", dwell: "normal", reduceMotion: false }));
  ok("all three asked", JSON.stringify(displaySettings("?theme=daylight&dwell=long&motion=reduce")) === JSON.stringify({ theme: "daylight", dwell: "long", reduceMotion: true }));
  ok("anything else is the default", JSON.stringify(displaySettings("?theme=pink&dwell=5&motion=yes")) === JSON.stringify({ theme: "floodlit", dwell: "normal", reduceMotion: false }));
  ok("the link leaves the defaults out", displayUrl("https://x.example", "abc", {}) === "https://x.example/display/abc");
  ok("...and carries what was chosen", displayUrl("https://x.example", "abc", { theme: "daylight", dwell: "long", reduceMotion: true })
     === "https://x.example/display/abc?theme=daylight&dwell=long&motion=reduce");
  const dim = contrast(T.board.dim, T.board.face), day = contrast(DAYLIGHT_DIM, T.board.face);
  ok(`Daylight lifts board.dim one step: ${dim.toFixed(2)}:1 → ${day.toFixed(2)}:1, about 10:1 (§2.6)`, day > dim && day >= 9.5 && day < 12);
  ok("...still under the figures' white, so dim still reads as dim", day < contrast(T.board.figure, T.board.face));
}

console.log("\nI. Nothing here names a boy on its own");
{
  ok("availablePanels over nothing is empty", availablePanels(null).size === 0);
  ok("the partnership with no pair is nothing, not a placeholder", partnershipPanel({ striker: "a", nonStriker: null, curPartner: { runs: 0, balls: 0 } }) === null);
  ok("no wicket yet: no fall of wicket", fallOfWicket({ fow: [] }) === null);
}

console.log(`\nROTATION: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

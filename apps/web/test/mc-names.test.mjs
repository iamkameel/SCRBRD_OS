/**
 * The Match Centre's tabs name every boy and every side, drawn (Kameel's
 * screenshot, 8 Dec: "The match in figures" headed both innings "Hilton
 * College 1XI innings", and named the other school's boys by their ids).
 *
 * A finished 1XI v 1XI between two schools, as the pad writes it: "1XI" for
 * both sides, and the other school's boys on the log by id with no name this
 * reader holds. Folded as MatchView folds it (withSides(), namedInnings()),
 * then each tab is server-rendered and held to two rules:
 *
 *   - no rendered name is an id: no uuid anywhere in a tab's text (the
 *     Summary's result view with "The match in figures", the Scorecard of
 *     each innings, the Partnerships of each, the Commentary);
 *   - "The match in figures" heads each innings by the side that batted it,
 *     Hilton then Westville, never Hilton twice.
 *
 * And the control: the raw fold drawn on the Scorecard does show the id,
 * so the guard would catch a tab that skipped the names.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/mc-names.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inningsStart, batters, bowler, ball, deriveMatch, deriveCommentary, BALL_TYPE } from "@scrbrd/scoring";
import { nameBook, namedInnings, teamNamer, withSides, resultText } from "../src/lib/matchCentre.js";
import { SummaryTab, PartnershipsTab, CommentaryTab } from "../src/views/matchcentre/tabs-core.jsx";
import { ScorecardTab } from "../src/views/matchcentre/scorecard.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 400)}`); } };
const group = (t) => console.log("\n" + t);
const text = (html) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ── The match: Hilton College 1XI v Westville Boys' High 1XI, invented boys ──
const TS = Date.parse("2026-12-05T08:00:00Z");
const uid = (n) => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HIL = Array.from({ length: 11 }, (_, i) => ({ id: uid(100 + i), name: ["A Mokoena", "B Pillay", "C Naidu", "D Cele", "E Bekker", "F Mthembu",
  "G van Wyk", "H Dlamini", "I Zungu", "J Govender", "K Khoza"][i] }));
const WES = Array.from({ length: 11 }, (_, i) => ({ id: uid(160 + i) }));   // the other school's: no name this reader holds
const match = { id: "m-figures", homeTeam: "1XI", homeLabel: "Hilton College 1XI", homeCode: "HIL", awayTeam: "1XI",
  awayLabel: "Westville Boys' High 1XI", awayCode: null, awayTeamCode: "1XI", status: "complete", overs: 2, live: true };

let n = 0;
const ev = (e) => ({ ...e, id: `e${++n}`, clientTs: TS + n * 30000 });
/** Two overs an innings, a wicket in each, the next boy in. */
const innings = (k, bat, bowl, runs, target) => [
  ev(inningsStart({ innings: k, battingTeam: "1XI", bowlingTeam: "1XI", teamKey: "1XI", bowlingTeamKey: "1XI", squad: bat, bowlingSquad: bowl, overs: 2, ...(target ? { target } : {}) })),
  ev(batters({ innings: k, striker: bat[0].id, nonStriker: bat[1].id })),
  ev(bowler({ innings: k, bowler: bowl[10].id })),
  ...runs.slice(0, 3).map((v) => ev(ball({ innings: k, type: BALL_TYPE.RUN, value: v }))),
  ev(ball({ innings: k, type: BALL_TYPE.WICKET, value: 0, dismissal: "caught", fielder: bowl[4].id })),
  ev(batters({ innings: k, striker: bat[2].id })),
  ...runs.slice(3, 5).map((v) => ev(ball({ innings: k, type: BALL_TYPE.RUN, value: v }))),
  ev(bowler({ innings: k, bowler: bowl[9].id })),
  ...runs.slice(5).map((v) => ev(ball({ innings: k, type: BALL_TYPE.RUN, value: v }))),
].map((e) => ({ ...e, innings: k }));
// Hilton 21/1 from two overs; Westville chase 22 and reach it with a ball to spare.
const events = [...innings(0, HIL, WES, [1, 4, 0, 2, 1, 4, 6, 0, 1, 2, 0, 0]), ...innings(1, WES, HIL, [4, 4, 1, 1, 0, 6, 1, 4, 1], 22)];

/** As MatchView's useMatchLog folds it: the sides stamped, every boy named for this reader (no roster of theirs). */
const fold = () => {
  const f = deriveMatch(events, {});
  withSides(match, f.innings);
  namedInnings(f.innings, HIL);
  return f;
};
const f = fold();
const played = f.innings.filter(Boolean);
const book = nameBook(played, HIL);
const commentary = deriveCommentary(events, { nameOf: (r) => book(r), teamName: teamNamer(match, f.innings, f.result) });
const result = resultText(match, f.result, { innings: f.innings });
const noop = () => {};

group("The match in figures, after full time");
{
  const html = renderToStaticMarkup(h(SummaryTab, { match, innings: played, result, commentary, overs: 2, phone: false, setTab: noop,
    moment: null, overSummary: null, settled: true, events, fold: {}, lowData: true }));
  const card = /data-testid="mc-result-facts"[\s\S]*?<\/section>|data-testid="mc-result-facts"[\s\S]*$/.exec(html)?.[0] ?? "";
  ok("the result view draws the card", /data-view="result"/.test(html) && card.length > 0, text(html));
  const heads = [...card.matchAll(/data-testid="mc-result-innings"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>\s*<div/g)].map((m) => text(m[1]));
  ok("each innings headed by the side that batted it: Hilton, then Westville",
     // SideName draws the full name and the short one (the screen width picks which shows).
     heads.length === 2 && /^Hilton College 1XI HIL 1XI innings$/.test(heads[0]) && /^Westville Boys' High 1XI WBH 1XI innings$/.test(heads[1]), heads);
  ok("never Hilton twice", (text(card).match(/Hilton College 1XI/g) ?? []).length === 1, text(card));
  ok("no name on the Summary is an id", !UUID_ANY.test(text(html)), text(html).match(UUID_ANY)?.[0]);
  ok("the other school's boys by their place", /Batter 1/.test(text(card)) && /Bowler 1/.test(text(card)), text(card));
  ok("the result names Westville", /Westville Boys' High 1XI won by 9 wickets/.test(result ?? ""), result);
}

group("No name on any tab is an id");
for (const k of [0, 1]) {
  const base = { match, innings: played, inningsSel: k, setInningsSel: noop, commentary, events, overs: 2 };
  const card = text(renderToStaticMarkup(h(ScorecardTab, base)));
  ok(`the Scorecard of innings ${k + 1}`, !UUID_ANY.test(card), card.match(UUID_ANY)?.[0]);
  // The total bar under the toggle names the side whose card it is.
  ok(`...its total named for the side that batted it`, (k === 0 ? /Hilton College 1XI HIL 1XI 21\/1/ : /Westville Boys' High 1XI WBH 1XI 22\/1/).test(card), card.slice(0, 300));
  const pships = text(renderToStaticMarkup(h(PartnershipsTab, base)));
  ok(`the Partnerships of innings ${k + 1}`, !UUID_ANY.test(pships) && / and /.test(pships), pships);
}
{
  const lines = text(renderToStaticMarkup(h(CommentaryTab, { match, commentary, demo: false, innings: played })));
  ok("the Commentary", !UUID_ANY.test(lines) && lines.length > 100, lines.match(UUID_ANY)?.[0]);
  ok("...whose innings break and result name Westville", /Westville Boys' High 1XI need 22 to win/.test(lines) && /Westville Boys' High 1XI win by 9 wickets/.test(lines), lines.slice(0, 600));
}

group("The control: a tab drawn from the raw fold would show the id");
{
  const raw = deriveMatch(events, {}).innings;
  const card = text(renderToStaticMarkup(h(ScorecardTab, { match, innings: raw, inningsSel: 0, setInningsSel: noop, commentary: [], events, overs: 2 })));
  ok("the raw fold names the other school's bowler by his id (the screenshot's cause)", UUID_ANY.test(card), card.slice(0, 300));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

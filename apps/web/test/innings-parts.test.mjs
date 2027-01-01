/**
 * An innings in its parts (views/matchcentre/inningsParts.jsx): which parts a
 * match has, and the words where there are none. The sums are the engine's own
 * tests (packages/scoring/test/phases, sessions).
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/innings-parts.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deriveInnings } from "@scrbrd/scoring";
import InningsParts, { byOvers, oversWords, partsOf } from "../src/views/matchcentre/inningsParts.jsx";
import { ChartTablesOpen } from "../src/ui/ChartTable.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d)}` : ""); } };
const T20 = { format: "T20", overs: 20, home: "A", away: "B" }, DAY = { ...T20, format: "One-Day Declaration", overs: null };
const words = (match, inn) => renderToStaticMarkup(h(ChartTablesOpen.Provider, { value: true }, h(InningsParts, { match, inn }))).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const TEN = Date.parse("2026-10-03T10:00:00+02:00");
const side = (k) => Array.from({ length: 11 }, (_, i) => ({ id: `${k}${i}`, name: `${k.toUpperCase()} Boy ${i}` }));
/** `n` balls of `value` each, 40 seconds apart, an hour's break before each ball in `breaks`. */
function innings(n, { value = 1, overs = 20, breaks = [], time = true, more = [] } = {}) {
  const ev = [{ kind: "innings_start", innings: 0, battingTeam: "A", bowlingTeam: "B", squad: side("a"), bowlingSquad: side("b"), overs },
    { kind: "batters", innings: 0, striker: "a0", nonStriker: "a1" }, { kind: "bowler", innings: 0, bowler: "b0" }];
  for (let i = 0; i < n; i++) {
    ev.push({ kind: "ball", innings: 0, type: "run", value, clientTs: time ? TEN + i * 40e3 + breaks.filter((b) => b <= i).length * 3600e3 : 0 });
    if (i % 6 === 5) ev.push({ kind: "bowler", innings: 0, bowler: `b${(i + 1) / 6 % 2}` });
  }
  return deriveInnings([...ev, ...more]);
}

ok("a T20, and a match whose format nobody gave, go by overs", byOvers(T20, {}) && byOvers({}, {}));
ok("a declaration match, and a two-day one, by session", !byOvers(DAY, {}) && !byOvers({ format: "Two-Day" }, {}));
ok("the match's own conditions come first", !byOvers(T20, { conditions: { "format.kind": "timed" } }) && byOvers(DAY, { conditions: { "format.kind": "limited" } })
  && !byOvers(T20, { conditions: { "format.kind": "limited", "format.innings_per_side": 2 } }));
ok("overs in words", [0, 1, 3, 6, 7, 12].map(oversWords).join("|") === "0 balls|1 ball|3 balls|1 over|1.1 overs|2 overs");

{
  const w = words(T20, innings(120));
  ok("a full T20: three parts, the last one lit", /^How the innings was built 24\/0 Last overs: 4 overs, 6\.00 an over\./.test(w), w);
  ok("...each with its runs and wickets, overs and rate", /36\/0 Opening overs 1–6 6\.00 an over 60\/0 Middle overs 7–16 6\.00 an over 24\/0 Last overs 17–20 6\.00 an over/.test(w), w);
  ok("...and a table of the same", /Part Overs Runs Wickets Runs an over Opening overs, overs 1–6 6\.0 36 0 6\.00 Middle overs, overs 7–16 10\.0 60 0 6\.00 Last overs, overs 17–20 4\.0 24 0 6\.00/.test(w), w);
  ok("nobody is named", !/Boy/.test(w), w);
}
{
  const w = words(T20, innings(3));
  ok("three balls: the opening lit, the rest not yet", /3\/0 Opening overs: 3 balls, 6\.00 an over\./.test(w) && (w.match(/not yet/g) ?? []).length === 2, w);
}
ok("400 runs", /120\/0 Opening/.test(words(T20, innings(100, { value: 4, overs: 16 }))) || partsOf(T20, innings(100, { value: 4 })).reduce((n, p) => n + p.runs, 0) === 400);
ok("one over a side: the card above has said it", words(T20, innings(6, { overs: 1 })) === "");
ok("no ball yet: nothing", words(T20, innings(0)) === "" && words(DAY, innings(0)) === "");
ok("a limited innings from a scorebook: nothing", words(T20, { summarised: {}, runs: 90, wickets: 4, balls: 120, ballLog: [], extras: {} }) === "");

{
  const inn = innings(240, { overs: 90, breaks: [90, 180], more: [{ kind: "penalty", innings: 0, runs: 5, toBattingTeam: true, reason: "other" }] }), w = words(DAY, inn);
  ok("a day's three sessions", /^Session by session 60\/0 Session 3: 10 overs, 6\.00 an over\. 90\/0 Session 1 15 overs 6\.00 an over 90\/0 Session 2 15 overs/.test(w), w);
  ok("...penalty runs said, not hidden", /5 penalty runs are in the total and in no session\./.test(w), w);
  ok("...how they were found, and no time of day", /found from the time on each ball/.test(w) && !/\d\d:\d\d/.test(w), w);
}
ok("one session is said, not drawn", words(DAY, innings(60, { overs: 90 })) === "Session by session All in one session: 60 for 0 in 10 overs.");
ok("no times: said, and the innings whole", words(DAY, innings(60, { overs: 90, time: false })) === "Session by session The times were not recorded, so this is the whole innings: 60 for 0 in 10 overs.");
ok("...from a scorebook that gave no overs too", words(DAY, { summarised: {}, runs: 90, wickets: 4, balls: null, ballLog: [], extras: {} }) === "Session by session The times were not recorded, so this is the whole innings: 90 for 4.");

console.log(`\n${"─".repeat(52)}\nINNINGS PARTS SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

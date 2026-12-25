/**
 * Every sheet takes one shape (redesign slice 22, PR b; DESIGN_DIRECTION_SLICES §7): the penalty family
 * (penalty runs, short run, a delivery not counted, runs not a boundary), retired hurt, and the suspension's
 * reason. Each is drawn as the pad draws it, and held to the shape:
 *
 *   - a title that says what happened;
 *   - choices 56 tall;
 *   - one button that records, LAST, in the pinned foot, named for the act, disabled with the line above it
 *     saying what is missing, and the read-back in its place once the answers are complete;
 *   - no second Cancel: the ✕ and Escape leave;
 *   - inside a sheet with more than one view, Back names the view ("‹ Penalty runs") and keeps its test id.
 *
 * What each records is not asked here: the golden log walk (tools/smoke-browser-sheets-golden.mjs) holds the
 * server's log, tapped through these sheets, to the one main's sheets wrote.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-sheets-shape.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inningsStart, batters, bowler, ball, BALL_TYPE } from "@scrbrd/scoring";
import { foldPad } from "../src/scorer/penalty.js";
import { PenaltySheet } from "../src/scorer/penaltySheet.jsx";
import { RetireSheet } from "../src/scorer/retireSheet.jsx";
import { SuspendSheet } from "../src/scorer/suspendSheet.jsx";
import { NotBoundarySheet } from "../src/scorer/sheets.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const SQ_A = ["a1", "a2", "a3"].map((id) => ({ id, name: `Hilton ${id}` }));
const SQ_B = ["b1", "b2", "b3"].map((id) => ({ id, name: `Mhouse ${id}` }));
const SEP15 = Date.parse("2026-09-15T08:00:00Z");
const log = [[
  inningsStart({ innings: 0, battingTeam: "Hilton", bowlingTeam: "Michaelhouse", teamKey: "HIL", bowlingTeamKey: "MIC",
    squad: SQ_A, bowlingSquad: SQ_B, overs: 2, clientTs: SEP15 }),
  batters({ innings: 0, striker: "a1", nonStriker: "a2" }), bowler({ innings: 0, bowler: "b1" }),
  ball({ innings: 0, type: BALL_TYPE.RUN, value: 1 }),
], []];
const innings = foldPad(log);
const base = { innings, events: log, curIn: 0, onClose() {} };

/** The foot: from data-testid="sheet-foot" to the end. */
const footOf = (html) => { const i = html.indexOf('data-testid="sheet-foot"'); return i < 0 ? "" : html.slice(i); };
const buttonsIn = (html) => [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
const testidOf = (b) => b.match(/data-testid="([^"]+)"/)?.[1] ?? null;

/** The shape, asked of one drawn sheet. */
function shape(name, html, { primary, title, missing = null }) {
  const foot = footOf(html);
  const footButtons = buttonsIn(foot);
  ok(`${name}: titled "${title}"`, html.includes(`>${title}</h2>`));
  ok(`${name}: the foot is pinned, and holds one button, ${primary}`, foot !== "" && footButtons.length === 1 && testidOf(footButtons[0]) === primary,
     footButtons.map(testidOf).join());
  ok(`${name}: ...and it is the last button on the sheet`, testidOf(buttonsIn(html).at(-1) ?? "") === primary);
  ok(`${name}: no Cancel`, !/>\s*Cancel\s*</.test(html));
  if (missing) {
    ok(`${name}: disabled, with what is missing said above it`, /disabled=""/.test(footButtons[0] ?? "")
       && foot.indexOf(missing) > -1 && foot.indexOf(missing) < foot.indexOf(`data-testid="${primary}"`), foot.slice(0, 400));
    ok(`${name}: no read-back while the answers are incomplete`, !/data-testid="sheet-readback"/.test(html));
  }
}

group("Penalty runs");
{
  const props = { ...base, crease: { striker: "a1", nonStriker: "a2", bowler: "b1" },
    names: { striker: "Hilton a1", nonStriker: "Hilton a2", bowler: "Mhouse b1" }, onAward() {}, onShortRun() {}, onNotInOver() {} };
  const award = renderToStaticMarkup(h(PenaltySheet, props));
  shape("the award", award, { primary: "penalty-award", title: "Penalty runs", missing: "Choose who gets the five runs." });
  ok("...its sides are choices 64 tall", /penalty-side-batting[^>]*min-height:64px/.test(award));
  const short = renderToStaticMarkup(h(PenaltySheet, { ...props, mode: "shortRun" }));
  shape("a short run, from the menu", short, { primary: "short-run-confirm", title: "Deliberate short running" });
  ok("...ready on a ready pad: the read-back says what is recorded, above the button",
     /data-testid="sheet-readback"[^>]*>A fair ball with no runs off the bat, then 5 to Michaelhouse\. Michaelhouse start their innings on 5\.</.test(footOf(short)), footOf(short).slice(0, 400));
  ok("...the choices are 56 tall", /short-run-type-run[^>]*min-height:56px/.test(short));
  ok("...opened from the menu, it has no Back", !/data-testid="penalty-back"/.test(short));
  const notIn = renderToStaticMarkup(h(PenaltySheet, { ...props, mode: "notInOver" }));
  shape("a delivery not counted", notIn, { primary: "not-in-over-confirm", title: "Delivery not counted", missing: "Choose what the fielder did." });
  ok("...its runs that stand are 56 square at least", /not-in-over-runs-0[^>]*min-width:56px/.test(notIn) && /not-in-over-runs-0[^>]*min-height:56px/.test(notIn));
}

group("Runs, not a boundary");
{
  const html = renderToStaticMarkup(h(NotBoundarySheet, { onRuns() {}, onClose() {} }));
  shape("runs, not a boundary", html, { primary: "not-boundary-confirm", title: "Runs, not a boundary", missing: "Choose the runs." });
  ok("...nothing chosen in advance: no run is checked", !/aria-checked="true"/.test(html) && (html.match(/role="radio"/g) ?? []).length === 4);
  ok("...the four choices keep their ids and their names", [4, 5, 6, 7].every((n) => html.includes(`data-testid="not-boundary-${n}"`) && html.includes(`aria-label="${n} runs, not a boundary"`)));
}

group("Retired hurt");
{
  const html = renderToStaticMarkup(h(RetireSheet, { ...base, onRetire() {} }));
  shape("retired hurt", html, { primary: "retire-confirm", title: "Batter retired hurt", missing: "Choose the batter who is going off." });
  ok("...the batters are choices 56 tall, nothing chosen", /retire-pick-striker[^>]*min-height:56px/.test(html) && !/aria-checked="true"/.test(html));
}

group("The suspension's reason");
{
  const html = renderToStaticMarkup(h(SuspendSheet, { ...base, view: "reason", role: "scorer", matchId: null, onSuspend() {}, onReplace() {} }));
  shape("the suspension", html, { primary: "suspend-confirm", title: "Umpire suspended the bowler", missing: "Choose the reason the umpire gave." });
  ok("...the reasons are choices 56 tall, nothing chosen", /suspend-reason-[^>]*min-height:56px/.test(html) && !/aria-checked="true"/.test(html));
}

console.log(`\n${"─".repeat(52)}\nPAD SHEETS SHAPE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
